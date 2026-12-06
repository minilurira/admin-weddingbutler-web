import Link from "next/link";
import { recordsOverview, type RecordsRow, type RecordsTab } from "@/lib/recordsOverview";

export const dynamic = "force-dynamic";

const TABS: { key: RecordsTab; label: string }[] = [
  { key: "done", label: "예식 후" },
  { key: "upcoming", label: "예식 전" },
  { key: "all", label: "전체" },
];

const RECORD_LABEL: Record<string, { text: string; bg: string; color: string }> = {
  없음: { text: "기록 없음", bg: "#EEECED", color: "#8A8487" },
  draft: { text: "기록 작성 중", bg: "#FFF4D6", color: "#8A6200" },
  live: { text: "실시간 공유 중", bg: "#E8EEFA", color: "#3A57A0" },
  published: { text: "기록 공개", bg: "#E3F1E8", color: "#2B6A45" },
  revoked: { text: "공개 취소", bg: "#EEECED", color: "#8A8487" },
};

const pill = (bg: string, color: string): React.CSSProperties => ({ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: bg, color, whiteSpace: "nowrap" });
const ok = pill("#E3F1E8", "#2B6A45");
const warn = pill("#FFF4D6", "#8A6200");
const muted = pill("#EEECED", "#8A8487");
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

function dateLabel(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  if (!y) return "-";
  return `${m}.${day} (${WEEK[new Date(Date.UTC(y, m - 1, day)).getUTCDay()]})`;
}

function Chips({ r }: { r: RecordsRow }) {
  const rec = RECORD_LABEL[r.record] ?? RECORD_LABEL["없음"];
  const g = r.guestbook;
  return (
    <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
      <span style={pill(rec.bg, rec.color)}>{rec.text}</span>
      {r.past && <span style={r.videos.done >= r.videos.need ? ok : warn}>영상 {r.videos.done}/{r.videos.need}</span>}
      <span style={g.exists ? ok : muted}>{g.exists ? `방명록 ${g.entries}명` : "방명록 QR 미설정"}</span>
      <span style={g.setupNoticeAt ? ok : r.past ? muted : warn}>{g.setupNoticeAt ? "신랑신부 안내 보냄" : "신랑신부 안내 전"}</span>
      {r.past && g.entries > 0 && <span style={g.thanksSentAt ? ok : warn}>{g.thanksSentAt ? "감사 인사 보냄" : "감사 인사 전"}</span>}
    </div>
  );
}

// 축의기록·방명록 (2026-12-06): 확정 예약별 축의 기록·영상·방명록·감사 인사 진행 상태. 누르면 기존 기록·방명록 화면으로 간다.
export default async function RecordsPage({ searchParams }: { searchParams: { tab?: string } }) {
  const tab: RecordsTab = TABS.some((t) => t.key === searchParams.tab) ? (searchParams.tab as RecordsTab) : "done";
  const rows = await recordsOverview(tab);
  const btn: React.CSSProperties = { fontSize: 12.5, fontWeight: 700, padding: "7px 12px", borderRadius: 10, border: "1px solid #E9C6D6", color: "#8A3F61", background: "#fff", whiteSpace: "nowrap" };

  return (
    <main style={{ flex: 1, minWidth: 0, padding: "4px clamp(16px, 4vw, 28px) 48px" }}>
      <h1 style={{ margin: "0 0 6px", fontSize: 27, fontWeight: 800, letterSpacing: "-0.7px" }}>축의기록·방명록</h1>
      <p style={{ margin: "0 0 16px", fontSize: 13, color: "#8C8188" }}>확정 예약마다 축의 기록 공개, 영상, QR 방명록, 감사 인사가 어디까지 됐는지 봅니다. 예식 후 탭은 최근 120일이에요.</p>

      <div style={{ display: "flex", gap: 4, padding: 4, marginBottom: 14, borderRadius: 14, background: "#F4F1F3", maxWidth: 420 }}>
        {TABS.map((t) => (
          <Link key={t.key} href={`/records${t.key === "done" ? "" : `?tab=${t.key}`}`} style={{ flex: 1, height: 36, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13.5, fontWeight: tab === t.key ? 800 : 600, background: tab === t.key ? "#fff" : "transparent", color: tab === t.key ? "#B0567E" : "#7A6F75", boxShadow: tab === t.key ? "0 1px 3px rgba(60,30,45,0.12)" : "none" }}>
            {t.label}
          </Link>
        ))}
      </div>

      {rows.length === 0 && <div style={{ padding: "30px 0", textAlign: "center", fontSize: 13, color: "#8C8188" }}>해당하는 확정 예약이 없어요.</div>}
      <div style={{ display: "flex", flexDirection: "column" }}>
        {rows.map((r) => (
          <div key={r.id} style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", alignItems: "center", padding: "13px 4px", borderTop: "1px solid #F3EEF1" }}>
            <div style={{ width: 70, flex: "0 0 70px" }}>
              <div style={{ fontSize: 14, fontWeight: 800 }}>{dateLabel(r.date)}</div>
              <div style={{ fontSize: 12, color: "#8C8188" }}>{r.time}</div>
            </div>
            <div style={{ flex: "1 1 220px", minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>{r.couple || r.customer} · {r.plan}{r.side ? ` · ${r.side}` : ""}</div>
              <div style={{ fontSize: 12, color: "#8C8188", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.id} · {r.venue}</div>
              <div style={{ marginTop: 6 }}><Chips r={r} /></div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <Link href={`/reservations/${r.id}/record`} style={btn}>축의 기록</Link>
              <Link href={`/reservations/${r.id}/guestbook`} style={btn}>방명록</Link>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
