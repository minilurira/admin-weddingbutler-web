import { Card } from "@/components/AnalyticsCharts";
import { adStatuses, adStatusCheckedAt, type AdChannelStatus, type AdState } from "@/lib/adStatus";

// 대시보드 "광고 상태" 카드. 매체마다 켜짐/꺼짐/미연결과 캠페인별 상태를 보여 준다.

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
                <details style={{ marginTop: 8, minWidth: 0 }} open={c.state === "off"}>
                  <summary style={{ fontSize: 12, color: "#8C8188", cursor: "pointer" }}>캠페인 {c.campaigns.length}개</summary>
                  <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4, minWidth: 0 }}>
                    {[...c.campaigns].sort((a, b) => Number(b.on) - Number(a.on)).map((x) => (
                      <li key={x.id || x.name} style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 12.5, minWidth: 0 }}>
                        <span title={x.name} style={{ flex: "1 1 0", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.name}</span>
                        <span style={{ color: x.on ? "#2F7A55" : "#B4234A", fontWeight: 700, flexShrink: 0, whiteSpace: "nowrap" }}>{x.status}</span>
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

/** 매체 API를 그 자리에서 조회해 카드를 그린다. 대시보드에서 <Suspense>로 감싸 나머지 화면을 먼저 보여 준다. */
export async function AdStatusSection() {
  const list = await adStatuses(true); // 새로고침할 때마다 매체에서 바로 조회
  return <AdStatusCard list={list} checkedAt={adStatusCheckedAt()} />;
}

/** 조회하는 동안 보이는 자리 표시 */
export function AdStatusLoading() {
  return (
    <Card title="광고 상태" sub="매체에서 확인 중…">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 12 }}>
        {["네이버 검색광고", "구글 검색광고", "인스타(메타)", "당근"].map((label) => (
          <div key={label} style={{ background: "var(--wb-bg-2)", borderRadius: 16, padding: "14px 16px", minHeight: 74 }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>{label}</div>
            <div style={{ fontSize: 13, color: "#A79BA1", marginTop: 6 }}>확인 중…</div>
          </div>
        ))}
      </div>
    </Card>
  );
}
