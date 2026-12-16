"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { getMessageDetail, resendMessage, type MessageDetail } from "@/lib/messageAdminActions";
import { DAY_OPTIONS, RESULT_LABEL, TARGET_LABEL, type MessageFilter, type MessageResult, type MessageRow } from "@/lib/messageListShared";
import { formatStamp } from "@/lib/format";
import { useIsMobile } from "@/lib/useIsMobile";
import { useToast } from "./ToastContext";

const RESULT_STYLE: Record<MessageResult, { bg: string; color: string }> = {
  delivered: { bg: "#E3F1E8", color: "#2B6A45" },
  sent: { bg: "#FFF4D6", color: "#8A6200" },
  failed: { bg: "#FBE7EC", color: "#B4234A" },
  skipped: { bg: "#EEECED", color: "#8A8487" },
};

const chip = (on: boolean): React.CSSProperties => ({
  fontSize: 12.5, fontWeight: 700, padding: "7px 12px", borderRadius: 99, whiteSpace: "nowrap",
  background: on ? "#F9EFF4" : "#F6F3F5", color: on ? "#B0567E" : "#6E646A",
});
const selectStyle: React.CSSProperties = { fontSize: 12.5, fontWeight: 700, padding: "7px 10px", borderRadius: 99, border: 0, background: "#F6F3F5", color: "#6E646A" };

function ChannelBadge({ channel }: { channel: string }) {
  const kakao = channel === "알림톡";
  return <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: kakao ? "#FFF4BF" : "#EDF0F4", color: kakao ? "#5A4A00" : "#3E4C5C", whiteSpace: "nowrap" }}>{channel}</span>;
}
function ResultBadge({ result }: { result: MessageResult }) {
  const s = RESULT_STYLE[result];
  return <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: s.bg, color: s.color, whiteSpace: "nowrap" }}>{RESULT_LABEL[result]}</span>;
}

export default function MessagesView({ filter, rows, kinds, failedCount, truncated }: { filter: MessageFilter; rows: MessageRow[]; kinds: string[]; failedCount: number; truncated: boolean }) {
  const mobile = useIsMobile();
  const router = useRouter();
  const sp = useSearchParams();
  const [openId, setOpenId] = useState<string>("");
  const [q, setQ] = useState(filter.q);

  function go(patch: Record<string, string>) {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k);
    router.push(`/messages?${p.toString()}`, { scroll: false });
  }

  const list = (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        {DAY_OPTIONS.map((d) => (
          <button key={d} type="button" onClick={() => go({ days: d === 7 ? "" : String(d) })} style={{ ...chip(filter.days === d), border: 0, cursor: "pointer" }}>최근 {d}일</button>
        ))}
        <select aria-label="종류" value={filter.kind} onChange={(e) => go({ kind: e.target.value })} style={selectStyle}>
          <option value="">종류 전체</option>
          {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <select aria-label="대상" value={filter.target} onChange={(e) => go({ target: e.target.value })} style={selectStyle}>
          <option value="">대상 전체</option>
          {Object.entries(TARGET_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="결과" value={filter.result} onChange={(e) => go({ result: e.target.value })} style={selectStyle}>
          <option value="">결과 전체</option>
          {Object.entries(RESULT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {failedCount > 0 && (
          <button type="button" onClick={() => go({ result: filter.result === "failed" ? "" : "failed" })} style={{ ...chip(filter.result === "failed"), border: 0, cursor: "pointer", color: "#B4234A" }}>실패만 {failedCount}</button>
        )}
        <form onSubmit={(e) => { e.preventDefault(); go({ q }); }} style={{ flex: "1 1 200px", display: "flex" }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·번호·예약번호 검색" style={{ flex: 1, minWidth: 0, border: "1px solid #EEE7EB", borderRadius: 99, padding: "7px 14px", fontSize: 13 }} />
        </form>
      </div>

      {rows.length === 0 && <div style={{ padding: "30px 0", textAlign: "center", fontSize: 13, color: "#8C8188" }}>조건에 맞는 발송 내역이 없어요.</div>}
      <div>
        {rows.map((m) => {
          const sel = m.id === openId;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setOpenId(sel ? "" : m.id)}
              style={{
                display: "grid", gridTemplateColumns: mobile ? "1fr auto" : "112px minmax(0,1fr) auto auto", gap: "4px 12px", alignItems: "center",
                width: "100%", textAlign: "left", border: 0, borderTop: "1px solid #F3EEF1", borderRadius: sel ? 12 : 0,
                background: sel ? "#F9EFF4" : "transparent", padding: "11px 12px", cursor: "pointer", color: "inherit", font: "inherit",
              }}
            >
              <div style={{ fontSize: 13, minWidth: 0 }}>
                {formatStamp(new Date(m.createdAt))}
                <div style={{ fontSize: 12, color: "#8C8188", marginTop: 2 }}>{m.kind}</div>
              </div>
              {mobile ? (
                <div style={{ display: "flex", gap: 5, justifyContent: "flex-end" }}><ChannelBadge channel={m.channel} /><ResultBadge result={m.result} /></div>
              ) : null}
              <div style={{ minWidth: 0, gridColumn: mobile ? "1 / -1" : undefined }}>
                <b style={{ fontSize: 13.5 }}>{m.who}</b>
                <div style={{ fontSize: 12, color: "#8C8188", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.reservationLine}</div>
                {m.result === "failed" && m.detail && <div style={{ fontSize: 12, color: "#B4234A", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.detail}</div>}
              </div>
              {!mobile && <ChannelBadge channel={m.channel} />}
              {!mobile && <ResultBadge result={m.result} />}
            </button>
          );
        })}
      </div>
      {truncated && <div style={{ fontSize: 12, color: "#8C8188", marginTop: 10 }}>최근 500건까지만 보여요. 기간이나 종류를 좁혀 주세요.</div>}
    </div>
  );

  return (
    <div style={{ display: "flex", gap: 20, alignItems: "flex-start" }}>
      {list}
      {openId && <DetailPanel key={openId} id={openId} mobile={mobile} onClose={() => setOpenId("")} />}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <div style={{ color: "#8C8188" }}>{label}</div>
      <div style={{ minWidth: 0, wordBreak: "break-word" }}>{children}</div>
    </>
  );
}

function DetailPanel({ id, mobile, onClose }: { id: string; mobile: boolean; onClose: () => void }) {
  const [d, setD] = useState<MessageDetail | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const showToast = useToast();
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    getMessageDetail(id).then((x) => alive && setD(x)).catch((e) => alive && setError(e instanceof Error ? e.message : "불러오지 못했습니다."));
    return () => { alive = false; };
  }, [id]);

  function onResend() {
    if (!d) return;
    if (!window.confirm(`${d.who}에게 "${d.kind}"을(를) 다시 보낼까요? 지금 예약 정보로 내용을 다시 만들어 보냅니다.`)) return;
    start(async () => {
      const res = await resendMessage(d.id);
      showToast(res.message);
      if (res.ok) router.refresh();
    });
  }

  const card: React.CSSProperties = { background: "#fff", border: "1px solid #EEE7EB", borderRadius: 16, padding: 16, marginBottom: 14 };
  const kv: React.CSSProperties = { display: "grid", gridTemplateColumns: "74px minmax(0,1fr)", gap: "6px 10px", fontSize: 13 };
  const sectionTitle: React.CSSProperties = { fontSize: 12, fontWeight: 800, color: "#B0567E", marginBottom: 10 };

  const body = (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
        <b style={{ fontSize: 16 }}>발송 상세</b>
        <button type="button" onClick={onClose} aria-label="닫기" style={{ border: 0, background: "transparent", fontSize: 20, color: "#8C8188", cursor: "pointer" }}>✕</button>
      </div>
      {error && <p style={{ color: "#B4234A", fontSize: 13 }}>{error}</p>}
      {!d && !error && <p style={{ color: "#8C8188", fontSize: 13 }}>불러오는 중…</p>}
      {d && (
        <>
          <div style={card}>
            <div style={sectionTitle}>예식 요약</div>
            {d.reservation ? (
              <div style={kv}>
                <Row label="예약번호">{d.reservation.id}</Row>
                <Row label="고객">{d.reservation.customer} 님 · {d.reservation.phone}</Row>
                {d.reservation.couple && d.reservation.couple !== d.reservation.customer && <Row label="신랑신부">{d.reservation.couple}</Row>}
                <Row label="예식">{d.reservation.wedding}</Row>
                <Row label="예식장">{d.reservation.venue || "-"}</Row>
                <Row label="요금제">{d.reservation.plan}{d.reservation.side ? ` · ${d.reservation.side}` : ""}</Row>
                <Row label="상태">{d.reservation.status} · {d.reservation.payment}</Row>
                <Row label="버틀러">{d.reservation.butlers}</Row>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: "#8C8188" }}>{d.kind === "스페셜 링크" ? "아직 예약이 없는 고객에게 보낸 링크예요." : "예약을 찾지 못했어요(삭제된 예약)."}</div>
            )}
          </div>
          <div style={card}>
            <div style={sectionTitle}>발송 내용 · {d.channel} · {d.kind}</div>
            <div style={{ ...kv, marginBottom: 10 }}>
              <Row label="받는 사람">{d.who}{d.recipient ? ` ${d.recipient}` : ""}</Row>
              <Row label="보낸 시각">{formatStamp(new Date(d.createdAt))}</Row>
              <Row label="결과"><ResultBadge result={d.result} /></Row>
            </div>
            <div style={{ background: d.channel === "알림톡" ? "#FEF9DC" : "#F3F5F8", borderRadius: 14, padding: 14, fontSize: 13, lineHeight: 1.7, whiteSpace: "pre-wrap", wordBreak: "break-word", color: "#3C3A2E" }}>{d.text}</div>
            {d.detail && (
              <div style={{ marginTop: 10, borderRadius: 10, padding: "10px 12px", fontSize: 12.5, fontWeight: 600, background: d.result === "failed" ? "#FBE7EC" : "#F6F3F5", color: d.result === "failed" ? "#B4234A" : "#6E646A" }}>{d.detail}</div>
            )}
            {d.resendBlocked ? (
              <div style={{ marginTop: 12, fontSize: 12.5, color: "#8C8188" }}>다시 보내기 불가: {d.resendBlocked}</div>
            ) : (
              <button type="button" disabled={pending} onClick={onResend} style={{ display: "block", width: "100%", marginTop: 12, height: 42, border: 0, borderRadius: 99, background: "#B0567E", color: "#fff", fontSize: 13.5, fontWeight: 700, cursor: "pointer", opacity: pending ? 0.6 : 1 }}>
                {pending ? "보내는 중…" : "다시 보내기"}
              </button>
            )}
            {d.reservation && (
              <Link href={`/reservations?id=${d.reservation.id}`} style={{ display: "block", textAlign: "center", marginTop: 10, fontSize: 12.5, color: "#8C8188", textDecoration: "underline" }}>예약 상세 열기</Link>
            )}
          </div>
        </>
      )}
    </>
  );

  if (mobile) {
    return (
      <>
        <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(40,26,33,0.32)" }} />
        <div role="dialog" aria-label="발송 상세" style={{ position: "fixed", left: 0, right: 0, bottom: 0, top: "12vh", zIndex: 71, background: "#FCFAFB", borderRadius: "22px 22px 0 0", padding: "20px 18px 28px", overflowY: "auto", boxShadow: "0 -10px 40px rgba(60,30,45,0.25)" }}>{body}</div>
      </>
    );
  }
  return (
    <aside style={{ width: 400, flex: "0 0 400px", position: "sticky", top: 16, maxHeight: "calc(100vh - 32px)", overflowY: "auto", background: "#FCFAFB", border: "1px solid #EEE7EB", borderRadius: 18, padding: 20 }}>{body}</aside>
  );
}
