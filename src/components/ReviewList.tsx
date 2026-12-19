"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "./ToastContext";

export interface ReviewRowData {
  id: string;
  reservationId: string;
  couple: string;
  plan: string;
  venue: string;
  date: string;
  rating: number;
  side: string;
  body: string;
  consent: boolean;
  published: boolean;
  displayName: string;
  tag: string;
  autoName: string;
  autoTag: string;
  updatedAt: string;
  /** 사진 주소 (최대 3장) */
  photos: string[];
}

const pill = (bg: string, color: string): React.CSSProperties => ({ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: bg, color, whiteSpace: "nowrap" });
const input: React.CSSProperties = { height: 34, padding: "0 10px", borderRadius: 9, border: "1px solid #E5DCE1", fontSize: 13, minWidth: 0, flex: "1 1 140px", boxSizing: "border-box" };
const btn = (primary: boolean): React.CSSProperties => ({
  fontSize: 12.5, fontWeight: 700, padding: "7px 12px", borderRadius: 10, whiteSpace: "nowrap", cursor: "pointer",
  border: primary ? "1px solid #B0567E" : "1px solid #E9C6D6", color: primary ? "#fff" : "#8A3F61", background: primary ? "#B0567E" : "#fff",
});

/** 후기 사진 썸네일. 누르면 새 탭에서 원본을 연다 */
export function ReviewPhotos({ urls, size = 92 }: { urls: string[]; size?: number }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {urls.map((u, i) => (
        <a key={u} href={u} target="_blank" rel="noopener noreferrer" aria-label={`후기 사진 ${i + 1} 크게 보기`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={u} alt="" style={{ width: size, height: size, objectFit: "cover", borderRadius: 10, border: "1px solid #EEE6EA", display: "block" }} />
        </a>
      ))}
    </div>
  );
}

export const stars = (n: number) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);

function Row({ r }: { r: ReviewRowData }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(r.displayName);
  const [tag, setTag] = useState(r.tag);
  const [busy, setBusy] = useState(false);

  async function call(method: "PATCH" | "DELETE", body?: Record<string, unknown>, done?: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/reviews/${r.id}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "저장하지 못했어요.");
      if (done) toast(done);
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  const dirty = name !== r.displayName || tag !== r.tag;

  return (
    <div style={{ padding: "16px 4px", borderTop: "1px solid #F3EEF1", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 10px" }}>
        <span style={{ color: "#D27096", fontSize: 15, letterSpacing: 1 }} aria-label={`별점 ${r.rating}점`}>{stars(r.rating)}</span>
        <span style={{ fontSize: 13.5, fontWeight: 700 }}>{r.couple} · {r.side}</span>
        {r.published ? <span style={pill("#E3F1E8", "#2B6A45")}>홈페이지에 올림</span> : r.consent ? <span style={pill("#FFF4D6", "#8A6200")}>소개 동의 · 올리기 전</span> : <span style={pill("#EEECED", "#8A8487")}>소개 동의 안 함</span>}
      </div>
      <div style={{ fontSize: 12, color: "#8C8188" }}>
        <Link href={`/reservations/${r.reservationId}`} style={{ color: "#8A3F61", textDecoration: "underline" }}>{r.reservationId}</Link> · {r.date} · {r.plan} · {r.venue} · {r.updatedAt}
      </div>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, whiteSpace: "pre-wrap", color: "#3A2E33" }}>{r.body}</p>
      {r.photos.length > 0 && <ReviewPhotos urls={r.photos} />}
      {r.consent && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <span style={{ fontSize: 12, color: "#8C8188", flex: "0 0 auto" }}>홈페이지 표시</span>
          <input style={input} value={name} placeholder={r.autoName} onChange={(e) => setName(e.target.value)} aria-label="표시 이름" />
          <input style={input} value={tag} placeholder={r.autoTag} onChange={(e) => setTag(e.target.value)} aria-label="꼬리표" />
          {dirty && <button type="button" style={btn(false)} disabled={busy} onClick={() => call("PATCH", { displayName: name, tag }, "저장했어요.")}>저장</button>}
        </div>
      )}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {r.consent && !r.published && (
          <button type="button" style={btn(true)} disabled={busy} onClick={() => call("PATCH", { published: true, displayName: name, tag }, "홈페이지 메인 후기에 올렸어요. 10분 안에 반영돼요.")}>홈페이지에 올리기</button>
        )}
        {r.published && (
          <button type="button" style={btn(false)} disabled={busy} onClick={() => call("PATCH", { published: false }, "홈페이지에서 내렸어요. 10분 안에 반영돼요.")}>홈페이지에서 내리기</button>
        )}
        <button
          type="button"
          style={{ ...btn(false), color: "#8A8487", borderColor: "#E5DCE1" }}
          disabled={busy}
          onClick={() => {
            if (window.confirm("이 후기를 지울까요? 고객 화면에서도 사라지고 되돌릴 수 없어요.")) void call("DELETE", undefined, "후기를 지웠어요.");
          }}
        >
          지우기
        </button>
      </div>
    </div>
  );
}

export default function ReviewList({ rows }: { rows: ReviewRowData[] }) {
  if (rows.length === 0) return <div style={{ padding: "30px 0", textAlign: "center", fontSize: 13, color: "#8C8188" }}>해당하는 후기가 없어요.</div>;
  return <div style={{ display: "flex", flexDirection: "column" }}>{rows.map((r) => <Row key={r.id} r={r} />)}</div>;
}
