import { Card, Notice, StatTile, DailyBars } from "@/components/AnalyticsCharts";
import { won } from "@/lib/pricing";
import type { GoogleAdsData } from "@/lib/googleAds";

const n = (v: number) => v.toLocaleString("ko-KR", { maximumFractionDigits: 1 });
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : "-");
const cell: React.CSSProperties = { padding: "9px 6px", textAlign: "right" };

/** 유입·검색 화면의 "Google 광고" 카드. data가 없으면 설정 안내나 오류를 보여 준다. */
export function GoogleAdsCard({ data, error, label, days }: { data: GoogleAdsData | null; error: string | null; label: string; days: string[] }) {
  if (!data) {
    return (
      <Card title="Google 광고">
        <Notice>
          {error ?? (
            <>
              <b>Google 광고가 아직 연결되지 않았습니다.</b> 어드민 Vercel 환경변수에 <code>GOOGLE_ADS_CUSTOMER_ID</code>(광고 계정 번호),{" "}
              <code>GOOGLE_ADS_CLIENT_ID</code>, <code>GOOGLE_ADS_CLIENT_SECRET</code>, <code>GOOGLE_ADS_REFRESH_TOKEN</code>을 넣고 다시 배포하면 광고 성과가 보입니다.
            </>
          )}
        </Notice>
      </Card>
    );
  }
  const c = data.current, p = data.previous;
  const names = Array.from(new Set([...data.campaigns.map((x) => x.name), ...data.status.map((x) => x.name)]));
  return (
    <Card title="Google 광고" sub={`${label} · 비용은 광고 계정 통화(원) 기준, 10분마다 새로 불러옵니다`}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(130px, 100%), 1fr))", gap: 12, marginBottom: 14 }}>
        <StatTile label="광고비" value={won(Math.round(c.cost))} current={c.cost} prev={p.cost} />
        <StatTile label="노출" value={n(c.impressions)} current={c.impressions} prev={p.impressions} />
        <StatTile label="클릭" value={n(c.clicks)} current={c.clicks} prev={p.clicks} />
        <StatTile label="클릭률" value={pct(c.clicks, c.impressions)} hint="클릭 ÷ 노출" />
        <StatTile label="클릭당 비용" value={c.clicks > 0 ? won(Math.round(c.cost / c.clicks)) : "-"} hint="광고비 ÷ 클릭" />
        <StatTile label="전환" value={n(c.conversions)} current={c.conversions} prev={p.conversions} />
      </div>
      <DailyBars days={days} values={data.dailyCost} unit="광고비(원)" />
      {names.length > 0 && (
        <div style={{ overflowX: "auto", marginTop: 12 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead>
              <tr style={{ color: "#8C8188", textAlign: "left" }}>
                <th style={{ padding: "8px 6px", fontWeight: 600 }}>캠페인</th>
                {["상태", "광고비", "노출", "클릭", "전환"].map((h) => <th key={h} style={{ ...cell, fontWeight: 600 }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {names.map((name) => {
                const m = data.campaigns.find((x) => x.name === name);
                return (
                  <tr key={name} style={{ borderTop: "1px solid var(--wb-line)" }}>
                    <td style={{ padding: "9px 6px", fontWeight: 700 }}>{name}</td>
                    <td style={cell}>{data.status.find((x) => x.name === name)?.status ?? "-"}</td>
                    <td style={cell}>{won(Math.round(m?.cost ?? 0))}</td>
                    <td style={cell}>{n(m?.impressions ?? 0)}</td>
                    <td style={cell}>{n(m?.clicks ?? 0)}</td>
                    <td style={cell}>{n(m?.conversions ?? 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
