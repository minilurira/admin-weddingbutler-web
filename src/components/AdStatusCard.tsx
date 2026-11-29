import { Card } from "@/components/AnalyticsCharts";
import type { AdChannelStatus, AdState } from "@/lib/adStatus";

// 유입·검색 맨 위 "광고 상태" 카드. 매체마다 켜짐/꺼짐/미연결과 캠페인별 상태를 보여 준다.

const BADGE: Record<AdState, { text: string; color: string; bg: string }> = {
  on: { text: "켜짐", color: "#2F7A55", bg: "#E6F3EC" },
  off: { text: "꺼짐", color: "#B4234A", bg: "#FBE7EC" },
  error: { text: "확인 실패", color: "#9A6A00", bg: "#FFF4D6" },
  pending: { text: "준비 중", color: "#6E646A", bg: "#F1EEF0" },
  unconfigured: { text: "미연결", color: "#8C8188", bg: "#F1EEF0" },
};

const hm = (d: Date) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);

export function AdStatusCard({ list, checkedAt }: { list: AdChannelStatus[]; checkedAt: Date }) {
  const offCount = list.filter((c) => c.state === "off").length;
  return (
    <Card title="광고 상태" sub={`${hm(checkedAt)} 확인 · 꺼지면 카카오워크 오류알림 방으로 알려 드려요${offCount ? ` · 꺼진 매체 ${offCount}곳` : ""}`}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 12 }}>
        {list.map((c) => {
          const b = BADGE[c.state];
          return (
            <div
              key={c.key}
              style={{
                background: "var(--wb-bg-2)",
                borderRadius: 16,
                padding: "14px 16px",
                minWidth: 0,
                border: c.state === "off" ? "1.5px solid #E8A3B5" : "1.5px solid transparent",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 800 }}>{c.label}</div>
                <span style={{ fontSize: 12, fontWeight: 800, color: b.color, background: b.bg, borderRadius: 999, padding: "3px 10px", whiteSpace: "nowrap" }}>
                  {b.text}
                </span>
              </div>
              <div style={{ fontSize: 13, color: c.state === "off" ? "#B4234A" : "#6E646A", marginTop: 6, fontWeight: c.state === "off" ? 700 : 500 }}>{c.summary}</div>
              {c.extra && <div style={{ fontSize: 12, color: "#8C8188", marginTop: 2 }}>{c.extra}</div>}
              {c.error && <div style={{ fontSize: 12, color: "#9A6A00", marginTop: 6, lineHeight: 1.5, wordBreak: "break-all" }}>{c.error}</div>}
              {c.campaigns.length > 0 && (
                <details style={{ marginTop: 8 }} open={c.state === "off"}>
                  <summary style={{ fontSize: 12, color: "#8C8188", cursor: "pointer" }}>캠페인 {c.campaigns.length}개</summary>
                  <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0, display: "grid", gap: 4 }}>
                    {c.campaigns.map((x) => (
                      <li key={x.id || x.name} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12.5 }}>
                        <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.name}</span>
                        <span style={{ color: x.on ? "#2F7A55" : "#B4234A", fontWeight: 700, textAlign: "right", flexShrink: 0, maxWidth: "60%" }}>{x.status}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
