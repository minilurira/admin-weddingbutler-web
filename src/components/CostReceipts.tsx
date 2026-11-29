"use client";

// 손익관리 비용 증빙(사진·PDF): 고르기, 올리기, 보기·추가·삭제.
import { useEffect, useMemo, useRef, useState } from "react";
import { addCostReceipts, prepareReceiptUploads, receiptViewUrls, removeCostReceipt } from "@/lib/financeActions";
import { RECEIPT_MAX_BYTES, RECEIPT_MAX_FILES, receiptExt, type Receipt } from "@/lib/receipts";

const ACCEPT = "image/*,application/pdf,.pdf,.heic,.heif";
const MAX_SIDE = 1600;

const isPdf = (name: string, type: string) => type === "application/pdf" || /\.pdf$/i.test(name);
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const typeOf = (f: File) => f.type || (receiptExt(f.name, "") === "pdf" ? "application/pdf" : receiptExt(f.name, "") ? `image/${receiptExt(f.name, "")}` : "");

/** 큰 사진은 긴 변 1600px JPEG로 줄인다. 읽을 수 없는 형식(예: PC 크롬의 HEIC)이나 PDF는 그대로 둔다. */
async function shrink(file: File): Promise<File> {
  const type = typeOf(file);
  if (!type.startsWith("image/") || type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size <= 400 * 1024) { bmp.close(); return file; }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) { bmp.close(); return file; }
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.8));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

/** 고른 파일을 확인하고(형식·용량·개수) 문제가 있으면 오류 문구를 돌려준다. */
export function checkFiles(files: File[]): string {
  if (files.length > RECEIPT_MAX_FILES) return `증빙은 한 번에 ${RECEIPT_MAX_FILES}개까지 올릴 수 있습니다.`;
  for (const f of files) if (!receiptExt(f.name, f.type)) return `사진이나 PDF만 올릴 수 있습니다: ${f.name}`;
  return "";
}

/** 파일을 Supabase에 올리고 저장할 증빙 목록을 돌려준다. */
export async function uploadReceipts(files: File[]): Promise<Receipt[]> {
  const err = checkFiles(files);
  if (err) throw new Error(err);
  const ready = await Promise.all(files.map(shrink));
  for (const f of ready) if (f.size > RECEIPT_MAX_BYTES) throw new Error(`파일은 5MB까지 올릴 수 있습니다: ${f.name}`);
  const slots = await prepareReceiptUploads(ready.map((f) => ({ name: f.name, type: typeOf(f), size: f.size })));
  await Promise.all(ready.map(async (f, i) => {
    const res = await fetch(slots[i].uploadUrl, { method: "PUT", headers: { "Content-Type": typeOf(f) || "application/octet-stream", "x-upsert": "false" }, body: f });
    if (!res.ok) throw new Error(`업로드하지 못했습니다: ${f.name} (${res.status})`);
  }));
  return ready.map((f, i) => ({ path: slots[i].path, name: f.name, type: typeOf(f), size: f.size }));
}

/** 증빙 고르기: 카메라(휴대폰)·사진·파일. 고른 파일 미리보기와 빼기. */
export function ReceiptPicker({ files, onChange, id }: { files: File[]; onChange: (f: File[]) => void; id: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState("");
  const [menu, setMenu] = useState(false); // 휴대폰·폴드: [첨부하기]를 누르면 카메라/사진·파일 중에 고른다
  const previews = useMemo(() => files.map((f) => (typeOf(f).startsWith("image/") ? URL.createObjectURL(f) : "")), [files]);
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews]);

  function add(list: FileList | null) {
    if (!list?.length) return;
    const next = [...files, ...Array.from(list)];
    const e = checkFiles(next);
    setErr(e);
    if (!e) onChange(next);
  }

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | TouchEvent) => { if (!(e.target as Element).closest?.(".rcp-attach")) setMenu(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("touchstart", close); };
  }, [menu]);

  // PC(마우스)는 카메라가 없으니 바로 파일 선택창, 터치 기기는 고르는 메뉴를 연다
  const attach = () => (window.matchMedia("(pointer:coarse)").matches ? setMenu((m) => !m) : fileRef.current?.click());
  const pick = (ref: typeof fileRef) => { setMenu(false); ref.current?.click(); };

  return (
    <div className="rcp">
      <div className="rcp-attach">
        <button type="button" className="btn ghost" id={id} aria-haspopup="menu" aria-expanded={menu} onClick={attach}>📎 첨부하기</button>
        {menu && (
          <div className="rcp-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => pick(camRef)}>📷 카메라로 찍기</button>
            <button type="button" role="menuitem" onClick={() => pick(fileRef)}>🖼️ 사진·파일 선택</button>
          </div>
        )}
      </div>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      {files.length > 0 ? (
        <ul className="rcp-list">
          {files.map((f, i) => (
            <li key={`${f.name}:${f.size}:${i}`}>
              {previews[i] ? <img src={previews[i]} alt="" /> : <span className="rcp-doc">{isPdf(f.name, f.type) ? "PDF" : "파일"}</span>}
              <span className="rcp-name">{f.name}<br /><small className="sub">{kb(f.size)}</small></span>
              <button type="button" className="del" aria-label={`${f.name} 빼기`} onClick={() => onChange(files.filter((_, j) => j !== i))}>빼기</button>
            </li>
          ))}
        </ul>
      ) : <small className="sub">영수증·세금계산서·이체확인증 등 사진이나 PDF (최대 {RECEIPT_MAX_FILES}개, 파일당 5MB)</small>}
      {err && <small style={{ color: "var(--bad)", fontWeight: 600 }}>{err}</small>}
    </div>
  );
}

/** 목록의 증빙 칸: 개수 버튼(없으면 "증빙 없음") → 보기·추가·삭제 창 */
export function ReceiptCell({ cost, onDone, toast }: { cost: { id: string; name: string; receipts: Receipt[] }; onDone: () => void; toast: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const n = cost.receipts.length;
  return (
    <>
      {n
        ? <button type="button" className="rcp-count" onClick={() => setOpen(true)}>📎 증빙 {n}</button>
        : <button type="button" className="rcp-count none" onClick={() => setOpen(true)}>증빙 없음 · 추가</button>}
      {open && <ReceiptDialog cost={cost} onClose={() => setOpen(false)} onDone={onDone} toast={toast} />}
    </>
  );
}

function ReceiptDialog({ cost, onClose, onDone, toast }: { cost: { id: string; name: string; receipts: Receipt[] }; onClose: () => void; onDone: () => void; toast: (m: string) => void }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const paths = cost.receipts.map((r) => r.path).join("|");

  useEffect(() => {
    let alive = true;
    if (!paths) return;
    receiptViewUrls(paths.split("|")).then((u) => { if (alive) setUrls(u); }).catch((e) => toast(e instanceof Error ? e.message : "증빙을 불러오지 못했습니다."));
    return () => { alive = false; };
  }, [paths, toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); toast(ok); onDone(); } catch (e) { toast(e instanceof Error ? e.message : "저장하지 못했습니다."); } finally { setBusy(false); }
  }

  return (
    <div className="rcp-overlay" role="dialog" aria-modal="true" aria-label={`${cost.name} 증빙`} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="rcp-sheet">
        <div className="rcp-head"><h2>증빙 <small className="sub">{cost.name}</small></h2><button type="button" className="del" onClick={onClose} disabled={busy}>닫기</button></div>
        {cost.receipts.length === 0 && <p className="sub" style={{ margin: "4px 0 12px" }}>이 비용은 증빙 없이 등록됐어요. 아래에서 사진이나 파일을 추가해 주세요.</p>}
        <ul className="rcp-files">
          {cost.receipts.map((r) => {
            const u = urls[r.path];
            const img = !isPdf(r.name, r.type) && !/\.(heic|heif)$/i.test(r.path);
            return (
              <li key={r.path}>
                <a href={u || undefined} target="_blank" rel="noopener noreferrer" className="rcp-thumb" aria-label={`${r.name} 열기`}>
                  {img && u ? <img src={u} alt={r.name} /> : <span className="rcp-doc">{isPdf(r.name, r.type) ? "PDF" : u ? "열기" : "…"}</span>}
                </a>
                <span className="rcp-name"><a href={u || undefined} target="_blank" rel="noopener noreferrer">{r.name}</a><br /><small className="sub">{kb(r.size)}</small></span>
                <button type="button" className="del" disabled={busy || cost.receipts.length === 1} title={cost.receipts.length === 1 ? "증빙이 1개뿐이라 지울 수 없어요. 먼저 다른 파일을 추가해 주세요." : undefined}
                  onClick={() => { if (window.confirm(`${r.name} 증빙을 지울까요?`)) act(() => removeCostReceipt(cost.id, r.path), "증빙을 지웠습니다."); }}>삭제</button>
              </li>
            );
          })}
        </ul>
        <div className="rcp-add">
          <b style={{ fontSize: 13.5 }}>증빙 추가</b>
          <ReceiptPicker id={`rcpAdd-${cost.id}`} files={files} onChange={setFiles} />
          <button type="button" className="btn rcp-go" disabled={busy || !files.length}
            onClick={() => act(async () => { const list = await uploadReceipts(files); await addCostReceipts(cost.id, list); setFiles([]); }, "증빙을 추가했습니다.")}>
            {busy ? "올리는 중…" : `${files.length ? `${files.length}개 ` : ""}올리기`}
          </button>
        </div>
      </div>
    </div>
  );
}
