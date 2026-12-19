"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "./ToastContext";
import { shrinkToJpeg } from "@/lib/imageShrink";
import {
  createGuestbookPhotoUploads, deleteGuestEntry, deleteGuestPhoto, resendSetupNotice, revokeMarketing, saveThanksPage, sendThanksNow,
} from "@/lib/guestbookActions";

export interface GuestbookManagerProps {
  reservation: { id: string; customer: string; couple: string; confirmed: boolean; dateLabel: string; venue: string };
  urls: { guest: string; tablet: string; tabletLandscape: string; tabletPortrait: string; setup: string; setupPreview: string | null; thanksPreview: string };
  /** 하객 방명록 주소 QR (data URL) */
  qr: string;
  writeState: "open" | "before" | "closed";
  setupNoticeLabel: string;
  thanksSentLabel: string;
  page: { groomName: string; brideName: string; message: string; photos: { path: string; url: string }[] };
  entries: {
    id: string; time: string; side: string; name: string; phone: string; message: string;
    privacy: boolean; marketing: boolean; thanks: string; phoneDeleted: boolean;
    /** 하객이 올린 예식 사진 */
    photos: { path: string; url: string }[];
  }[];
  guestPhotoRetentionDays: number;
  /** 감사 인사를 받을 번호 수 (동의 + 아직 못 받음, 같은 번호는 1명) */
  targetCount: number;
  /** 신랑신부 직접 결제·발송 내역 (최근 순) */
  orders: { paymentId: string; paidLabel: string; count: number; amount: number; status: string; ok: number; failed: number }[];
}

const MAX_PHOTOS = 5;
const card: React.CSSProperties = { background: "#FFFFFF", border: "1px solid #EFEBED", borderRadius: 18, padding: "clamp(16px, 4.5vw, 24px)", boxSizing: "border-box", marginBottom: 16 };
const h2: React.CSSProperties = { margin: "0 0 4px", fontSize: 16, fontWeight: 800, color: "#413A3E" };
const sub: React.CSSProperties = { margin: "0 0 14px", fontSize: 12.5, color: "#8C8188", lineHeight: 1.6 };
const primaryBtn: React.CSSProperties = { height: 44, padding: "0 20px", border: 0, borderRadius: 12, background: "#B0567E", color: "#FFFFFF", fontSize: 14, fontWeight: 700, cursor: "pointer" };
const outlineBtn: React.CSSProperties = { height: 38, padding: "0 14px", border: "1px solid #D9A3BC", borderRadius: 12, background: "#FFFFFF", color: "#8A3F61", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", textDecoration: "none" };
const inputStyle: React.CSSProperties = { border: 0, background: "#F6F3F5", borderRadius: 12, padding: "12px 14px", fontSize: 13.5, color: "#1E1A1C", width: "100%", boxSizing: "border-box", fontFamily: "inherit" };
const labelStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5, fontWeight: 600, color: "#6E646A" };
const stat: React.CSSProperties = { flex: "1 1 120px", background: "#FAF7F8", borderRadius: 12, padding: "10px 12px", fontSize: 12, color: "#8C8188" };
const tag = (bg: string, color: string): React.CSSProperties => ({ display: "inline-block", padding: "2px 7px", borderRadius: 6, fontSize: 11, fontWeight: 700, background: bg, color, whiteSpace: "nowrap" });

const WRITE_STATE_TEXT = {
  open: "지금 하객이 방명록을 남길 수 있어요.",
  before: "예식 전날 0시부터 하객이 방명록을 남길 수 있어요.",
  closed: "방명록 작성이 닫혀 있어요 (예식 다음 날까지만 열려요).",
};

export default function GuestbookManager(p: GuestbookManagerProps) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [groomName, setGroomName] = useState(p.page.groomName);
  const [brideName, setBrideName] = useState(p.page.brideName);
  const [message, setMessage] = useState(p.page.message);
  const [photos, setPhotos] = useState(p.page.photos);
  const [uploading, setUploading] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const bySide = (s: string) => p.entries.filter((e) => e.side === s).length;
  const marketingCount = p.entries.filter((e) => e.marketing && e.phone).length;
  const list = showAll ? p.entries : p.entries.slice(0, 20);

  function run(fn: () => Promise<{ message: string }>) {
    start(async () => {
      try {
        const r = await fn();
        toast(r.message);
        router.refresh();
      } catch (e) {
        toast(e instanceof Error ? e.message : "처리하지 못했습니다.");
      }
    });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast("주소를 복사했습니다.");
    } catch {
      window.prompt("주소를 복사해 주세요", text);
    }
  }

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) return toast(`사진은 ${MAX_PHOTOS}장까지 올릴 수 있어요.`);
    setUploading(true);
    try {
      const ready = (await Promise.all(Array.from(files).slice(0, room).map((f) => shrinkToJpeg(f)))).filter((f): f is File => Boolean(f));
      if (!ready.length) throw new Error("사진을 읽지 못했어요. JPG·PNG 사진으로 올려 주세요.");
      const uploads = await createGuestbookPhotoUploads(p.reservation.id, ready.map((f) => ({ type: f.type, size: f.size })));
      const done: { path: string; url: string }[] = [];
      for (let i = 0; i < uploads.length; i++) {
        const res = await fetch(uploads[i].uploadUrl, { method: "PUT", headers: { "Content-Type": ready[i].type, "x-upsert": "false" }, body: ready[i] });
        if (!res.ok) throw new Error(`사진을 올리지 못했어요. (${res.status})`);
        done.push({ path: uploads[i].path, url: uploads[i].publicUrl });
      }
      setPhotos((prev) => [...prev, ...done].slice(0, MAX_PHOTOS));
      toast("사진을 올렸어요. [저장]을 눌러야 반영돼요.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "사진을 올리지 못했어요.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function move(i: number, d: -1 | 1) {
    setPhotos((prev) => {
      const next = prev.slice();
      const j = i + d;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  function save() {
    run(() => saveThanksPage(p.reservation.id, { groomName, brideName, message, photos: photos.map((x) => x.path) }));
  }

  function sendThanks() {
    if (!p.targetCount) return toast("감사 인사를 받을 하객이 없습니다.");
    const cost = Math.ceil(p.targetCount * 13);
    if (!window.confirm(`직원이 무료로 대신 보내요.\n감사 인사 동의를 한 ${p.targetCount}명에게 감사 알림톡을 보낼까요?\n고객 결제 없이 회사 비용 약 ${cost.toLocaleString()}원 (알림톡 1건 약 13원 기준)\n\n보통은 신랑신부가 방명록 메뉴에서 직접 결제하고 보내요.\n보낸 뒤에는 신랑신부가 사진·문구를 고칠 수 없어요.`)) return;
    start(async () => {
      try {
        const r = await sendThanksNow(p.reservation.id);
        toast(r.message);
        router.refresh();
      } catch (e) {
        toast(e instanceof Error ? e.message : "보내지 못했습니다.");
      }
    });
  }

  return (
    <main style={{ flex: 1, minWidth: 0, boxSizing: "border-box", padding: "6px clamp(16px, 4vw, 28px) 60px", maxWidth: 1080 }}>
      <div style={{ marginBottom: 6 }}>
        <Link href={`/reservations?id=${p.reservation.id}`} style={{ fontSize: 13, fontWeight: 600, color: "#8C8188" }}>← 예약 상세로</Link>
      </div>
      <h1 style={{ margin: "0 0 6px", fontSize: 22, fontWeight: 800, letterSpacing: "-0.6px", wordBreak: "keep-all" }}>{p.reservation.customer} 님 · QR 방명록</h1>
      <div style={{ fontSize: 13, color: "#8C8188", marginBottom: 20 }}>
        {p.reservation.id} · {p.reservation.couple} · {p.reservation.dateLabel} · {p.reservation.venue}
      </div>
      {!p.reservation.confirmed && (
        <div style={{ ...card, background: "#FBF0DC", borderColor: "#F0DDB4", color: "#8A5A00", fontSize: 13 }}>확정된 예약만 하객이 방명록을 남길 수 있어요. 지금은 미리 준비만 할 수 있어요.</div>
      )}

      {/* 1. QR · 태블릿 */}
      <section style={card}>
        <h2 style={h2}>QR · 태블릿 화면</h2>
        <p style={sub}>{WRITE_STATE_TEXT[p.writeState]}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.qr} alt="방명록 QR" width={180} height={180} style={{ border: "1px solid #EFEBED", borderRadius: 12 }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: "1 1 260px" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <a href={p.urls.tablet} target="_blank" rel="noopener noreferrer" style={{ ...outlineBtn, background: "#F9EFF4" }}>태블릿 화면 열기</a>
              <a href={p.urls.tabletLandscape} target="_blank" rel="noopener noreferrer" style={outlineBtn}>태블릿 이미지 보기 (가로)</a>
              <a href={p.urls.tabletPortrait} target="_blank" rel="noopener noreferrer" style={outlineBtn}>태블릿 이미지 보기 (세로)</a>
              <a href={p.qr} download={`방명록QR_${p.reservation.id}.png`} style={outlineBtn}>QR만 저장</a>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 12.5, color: "#6E646A" }}>
              <span style={{ wordBreak: "break-all" }}>하객 주소: {p.urls.guest}</span>
              <button type="button" onClick={() => copy(p.urls.guest)} style={{ ...outlineBtn, height: 30, fontSize: 12 }}>복사</button>
            </div>
            <div style={{ fontSize: 12, color: "#8C8188", lineHeight: 1.6 }}>
              태블릿 화면은 예식 동안 화면이 꺼지지 않게 해 두고, 방명록 수가 30초마다 바뀌어요. 이미지는 새 탭에서 보이고, 그 화면의 [이미지로 저장]으로 받을 수 있어요. 사진을 올리지 않으면 사진 자리에 웨딩버틀러 로고가 나와요.
            </div>
          </div>
        </div>
      </section>

      {/* 2. 신랑신부 화면 */}
      <section style={card}>
        <h2 style={h2}>신랑신부 화면 (축의 기록 주소 · 방명록 메뉴)</h2>
        <p style={sub}>
          예약이 확정되면 예약자에게 축의 기록 주소를 알림톡으로 한 번 보내요. 예약자 번호로 문자 인증을 하면 예식 전에는 "방명록" 메뉴만 열려 사진·감사 문구를 올릴 수 있고, 예식이 시작되면 하객 축하 메시지와 엑셀도 볼 수 있어요. 스몰케어·스몰양가는 축의 기록 엑셀과 방명록 메뉴만 보여요. 감사 인사를 보낸 뒤에는 고칠 수 없어요.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 12.5, color: "#6E646A" }}>
          <span style={{ wordBreak: "break-all" }}>{p.urls.setup}</span>
          <button type="button" onClick={() => copy(p.urls.setup)} style={{ ...outlineBtn, height: 30, fontSize: 12 }}>복사</button>
          <a href={p.urls.setupPreview ?? p.urls.setup} target="_blank" rel="noopener noreferrer" style={{ ...outlineBtn, height: 30, fontSize: 12 }}>{p.urls.setupPreview ? "고객 화면으로 보기" : "열기"}</a>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginTop: 12 }}>
          <span style={{ fontSize: 13, color: p.setupNoticeLabel ? "#2F6B4F" : "#8C8188" }}>{p.setupNoticeLabel ? `안내 보냄 (${p.setupNoticeLabel})` : "아직 안내를 보내지 않았어요"}</span>
          <button type="button" disabled={pending || !p.reservation.confirmed} onClick={() => run(() => resendSetupNotice(p.reservation.id))} style={{ ...outlineBtn, opacity: pending || !p.reservation.confirmed ? 0.5 : 1 }}>
            {p.setupNoticeLabel ? "안내 다시 보내기" : "안내 보내기"}
          </button>
        </div>
      </section>

      {/* 3. 감사 인사 페이지 */}
      <section style={card}>
        <h2 style={h2}>감사 인사 페이지</h2>
        <p style={sub}>하객이 알림톡 버튼을 누르면 열리는 화면이에요. 신랑신부가 올린 내용이 여기에도 보여요. 관리자는 보낸 뒤에도 고칠 수 있어요.</p>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", marginBottom: 8 }}>사진 (최대 {MAX_PHOTOS}장, 첫 장이 대표 사진 · 태블릿 화면에도 쓰여요, 없으면 태블릿은 웨딩버틀러 로고)</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
          {photos.map((ph, i) => (
            <div key={ph.path} style={{ width: 96 }}>
              <div style={{ position: "relative", width: 96, height: 120, borderRadius: 10, overflow: "hidden", background: `#F4F1F2 url(${ph.url}) center/cover` }}>
                {i === 0 && <span style={{ position: "absolute", left: 5, top: 5, ...tag("#D27096", "#FFFFFF") }}>대표</span>}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} style={{ border: 0, background: "none", cursor: "pointer", color: "#8C8188", fontSize: 13 }}>◀</button>
                <button type="button" onClick={() => setPhotos((prev) => prev.filter((x) => x.path !== ph.path))} style={{ border: 0, background: "none", cursor: "pointer", color: "#B04A4A", fontSize: 12 }}>삭제</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === photos.length - 1} style={{ border: 0, background: "none", cursor: "pointer", color: "#8C8188", fontSize: 13 }}>▶</button>
              </div>
            </div>
          ))}
          {photos.length < MAX_PHOTOS && (
            <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} style={{ width: 96, height: 120, borderRadius: 10, border: "1px dashed #D9C9D0", background: "#FAF7F8", color: "#8C8188", fontSize: 12.5, cursor: "pointer" }}>
              {uploading ? "올리는 중…" : "+ 사진 추가"}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 12 }}>
          <label style={labelStyle}>신랑 이름 (서명·화면 표시)<input value={groomName} maxLength={20} onChange={(e) => setGroomName(e.target.value)} style={inputStyle} /></label>
          <label style={labelStyle}>신부 이름<input value={brideName} maxLength={20} onChange={(e) => setBrideName(e.target.value)} style={inputStyle} /></label>
        </div>
        <label style={labelStyle}>
          감사 문구 ({message.length}/500)
          <textarea value={message} maxLength={500} rows={7} onChange={(e) => setMessage(e.target.value)} style={{ ...inputStyle, resize: "vertical", lineHeight: 1.8 }} />
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
          <a href={p.urls.thanksPreview} target="_blank" rel="noopener noreferrer" style={outlineBtn}>미리보기 (저장한 내용)</a>
          <button type="button" disabled={pending || uploading} onClick={save} style={{ ...primaryBtn, opacity: pending || uploading ? 0.6 : 1 }}>저장</button>
        </div>
      </section>

      {/* 4. 방명록 */}
      <section style={card}>
        <h2 style={h2}>방명록</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, margin: "10px 0 14px" }}>
          <div style={stat}>전체<b style={{ display: "block", fontSize: 19, color: "#413A3E" }}>{p.entries.length}명</b></div>
          <div style={stat}>신랑측 / 신부측<b style={{ display: "block", fontSize: 19, color: "#413A3E" }}>{bySide("신랑측")} / {bySide("신부측")}</b></div>
          <div style={stat}>감사 인사 받을 번호<b style={{ display: "block", fontSize: 19, color: "#413A3E" }}>{p.targetCount}명</b></div>
          <div style={stat}>마케팅 동의<b style={{ display: "block", fontSize: 19, color: "#413A3E" }}>{marketingCount}명</b></div>
          <div style={stat}>하객이 올린 사진<b style={{ display: "block", fontSize: 19, color: "#413A3E" }}>{p.entries.reduce((n, e) => n + e.photos.length, 0)}장</b></div>
        </div>
        <p style={{ ...sub, marginTop: -4 }}>하객이 올린 예식 사진은 신랑신부 방명록 메뉴에서 모아 볼 수 있고, 예식 {p.guestPhotoRetentionDays}일 뒤 자동으로 지워져요. 이상한 사진은 사진의 ×로 지울 수 있어요.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <a href={`/api/admin/guestbook/${encodeURIComponent(p.reservation.id)}`} style={outlineBtn}>엑셀 다운로드</a>
          <a href="/api/admin/guestbook-marketing" style={outlineBtn}>마케팅 동의자 전체 엑셀</a>
        </div>
        {p.entries.length === 0 ? (
          <div style={{ fontSize: 13, color: "#8C8188", padding: "14px 0" }}>아직 남긴 방명록이 없어요.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, minWidth: 640 }}>
              <thead>
                <tr style={{ color: "#8C8188", textAlign: "left" }}>
                  {["시각", "쪽", "이름", "휴대폰", "메시지", "동의", "감사 인사", ""].map((h) => <th key={h} style={{ padding: "8px 6px", borderBottom: "1px solid #EFEBED", fontWeight: 600 }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id} style={{ borderBottom: "1px solid #F4F1F2", verticalAlign: "top" }}>
                    <td style={{ padding: "8px 6px", whiteSpace: "nowrap", color: "#8C8188" }}>{e.time}</td>
                    <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>{e.side}</td>
                    <td style={{ padding: "8px 6px", whiteSpace: "nowrap", fontWeight: 600 }}>{e.name}</td>
                    <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>{e.phone || (e.phoneDeleted ? <span style={{ color: "#B5A9AF" }}>삭제됨</span> : "—")}</td>
                    <td style={{ padding: "8px 6px", maxWidth: 280, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
                      {e.message || (e.photos.length ? "" : "—")}
                      {e.photos.length > 0 && (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: e.message ? 6 : 0 }}>
                          {e.photos.map((ph) => (
                            <span key={ph.path} style={{ position: "relative", display: "inline-block" }}>
                              <a href={ph.url} target="_blank" rel="noopener noreferrer">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={ph.url} alt="" style={{ width: 54, height: 54, objectFit: "cover", borderRadius: 8, display: "block" }} />
                              </a>
                              <button type="button" disabled={pending} aria-label="사진 지우기" onClick={() => window.confirm(`${e.name} 님이 올린 사진을 지울까요?`) && run(() => deleteGuestPhoto(e.id, ph.path))} style={{ position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: 10, border: 0, background: "#413A3E", color: "#FFFFFF", fontSize: 12, lineHeight: "20px", padding: 0, cursor: "pointer" }}>×</button>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "8px 6px" }}>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {e.privacy && <span style={tag("#E6F2EC", "#2F6B4F")}>감사</span>}
                        {e.marketing && <span style={tag("#EEF0FA", "#3C4A8A")}>마케팅</span>}
                        {!e.privacy && !e.marketing && <span style={tag("#F3F3F3", "#9A9A9A")}>미동의</span>}
                      </div>
                    </td>
                    <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>
                      {e.thanks === "sent" ? <span style={tag("#E6F2EC", "#2F6B4F")}>보냄</span> : e.thanks === "failed" ? <span style={tag("#FBEAEA", "#B04A4A")}>실패</span> : ""}
                    </td>
                    <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>
                      {e.marketing && (
                        <button type="button" disabled={pending} onClick={() => window.confirm(`${e.name} 님의 마케팅 수신 동의를 철회할까요?`) && run(() => revokeMarketing(e.id))} style={{ border: 0, background: "none", color: "#8C8188", fontSize: 12, cursor: "pointer" }}>수신거부</button>
                      )}
                      <button type="button" disabled={pending} onClick={() => window.confirm(`${e.name} 님의 방명록을 지울까요?`) && run(() => deleteGuestEntry(e.id))} style={{ border: 0, background: "none", color: "#B04A4A", fontSize: 12, cursor: "pointer" }}>삭제</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {p.entries.length > 20 && (
              <button type="button" onClick={() => setShowAll((v) => !v)} style={{ ...outlineBtn, marginTop: 10 }}>{showAll ? "접기" : `전체 보기 (${p.entries.length})`}</button>
            )}
          </div>
        )}
      </section>

      {/* 5. 감사 알림톡 */}
      <section style={card}>
        <h2 style={h2}>감사 알림톡</h2>
        <p style={sub}>
          신랑신부가 축의 기록 방명록 메뉴에서 직접 결제(1명당 50원, 최소 1,000원)하고 보내요. 같은 번호는 한 번만 보내요.
          {p.thanksSentLabel ? ` 처음 보낸 시각: ${p.thanksSentLabel}.` : ""}
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
          <div style={stat}>아직 못 받은 하객<b style={{ display: "block", fontSize: 19, color: "#413A3E" }}>{p.targetCount}명</b></div>
          <div style={stat}>고객 결제 합계<b style={{ display: "block", fontSize: 19, color: "#413A3E" }}>{p.orders.reduce((n, o) => n + o.amount, 0).toLocaleString()}원</b></div>
        </div>
        {p.orders.length ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
            {p.orders.map((o) => (
              <div key={o.paymentId} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 12.5, color: "#413A3E", background: "#FAF7F8", borderRadius: 10, padding: "8px 12px" }}>
                <span style={{ color: "#8C8188" }}>{o.paidLabel}</span>
                <b>{o.count}명 · {o.amount.toLocaleString()}원 카드 결제</b>
                {o.status === "sent" ? (
                  <span style={tag("#E8F3EC", "#2F6B45")}>{o.ok}명 보냄{o.failed ? ` · ${o.failed}명 실패` : ""}</span>
                ) : (
                  <span style={tag("#FFF4E5", "#9A5B00")}>결제됨 · 발송 대기</span>
                )}
                <span style={{ color: "#B3A9AF", fontSize: 11 }}>{o.paymentId}</span>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ ...sub, marginTop: -6 }}>아직 신랑신부가 결제한 내역이 없어요.</p>
        )}
        <button type="button" disabled={pending || !p.targetCount} onClick={sendThanks} style={{ ...outlineBtn, opacity: pending || !p.targetCount ? 0.5 : 1 }}>
          {pending ? "처리 중…" : `직원이 무료로 대신 보내기 (${p.targetCount}명)`}
        </button>
      </section>
    </main>
  );
}
