import { Suspense } from "react";
import { Card } from "@/components/AnalyticsCharts";
import { AdStatusSection, AdStatusLoading } from "@/components/AdStatusCard";
import { readAdHistory } from "@/lib/adHistory";

export const dynamic = "force-dynamic";

const at = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

const TAG_COLOR: Record<string, { bg: string; color: string }> = {
  "광고 꺼짐": { bg: "#FBE7EC", color: "#B4234A" },
  "광고 다시 켜짐": { bg: "#E6F3EC", color: "#2F7A55" },
  "광고 확인 실패": { bg: "#FFF4D6", color: "#9A6A00" },
};

// 광고 메뉴 (2026-12-06): 매체별 켜짐/꺼짐·캠페인·성과(대시보드에서 옮겨 옴) + 최근 꺼짐·켜짐 기록
export default async function AdsPage({ searchParams }: { searchParams: { ad?: string } }) {
  const history = await readAdHistory();
  return (
    <main style={{ flex: 1, minWidth: 0, padding: "4px clamp(16px, 4vw, 28px) 48px" }}>
      <h1 style={{ margin: "0 0 6px", fontSize: 27, fontWeight: 800, letterSpacing: "-0.7px" }}>광고</h1>
      <p style={{ margin: "0 0 20px", fontSize: 13, color: "#8C8188" }}>네이버·구글·인스타·당근 광고가 켜져 있는지와 기간별 성과를 봅니다. 꺼지면 카카오워크 오류알림 방으로도 알려 드려요.</p>

      <div style={{ marginBottom: 18 }}>
        <Suspense key={searchParams.ad ?? ""} fallback={<AdStatusLoading />}>
          <AdStatusSection ad={searchParams.ad} basePath="/ads" />
        </Suspense>
      </div>

      <Card title="최근 꺼짐·켜짐 기록" sub="매시 확인에서 바뀐 것만 남아요 (최근 30건)">
        {history.length === 0 ? (
          <div style={{ fontSize: 13, color: "#8C8188" }}>아직 기록이 없어요. 이 화면이 생긴 뒤 광고가 꺼지거나 다시 켜지면 여기에 쌓입니다.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {history.map((h, i) => {
              const c = TAG_COLOR[h.tag] ?? TAG_COLOR["광고 확인 실패"];
              return (
                <div key={`${h.at}-${i}`} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 0", borderTop: i ? "1px solid #F3EEF1" : "none", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12.5, color: "#8C8188", minWidth: 116 }}>{at(h.at)}</span>
                  <span style={{ fontSize: 11.5, fontWeight: 800, color: c.color, background: c.bg, borderRadius: 99, padding: "2px 9px", whiteSpace: "nowrap" }}>{h.tag}</span>
                  <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700 }}>{h.where}</div>
                    {h.body && <div style={{ fontSize: 12.5, color: "#6E646A", whiteSpace: "pre-wrap", wordBreak: "break-word", marginTop: 2 }}>{h.body}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </main>
  );
}
