import Link from "next/link";
import { Card } from "@/components/AnalyticsCharts";
import { adPerformances, paidReservationCount, type AdPerfResult } from "@/lib/adPerformance";
import { AD_PERIODS, adRange, toAdPeriod, change, cpc, ctr, prevMonthKey, sumAds, type AdPeriodKey, type AdPerf, type AdRange } from "@/lib/adPerformanceStats";
import { adStatuses, adStatusCheckedAt, type AdChannelKey, type AdChannelStatus, type AdState } from "@/lib/adStatus";

// 광고 메뉴(/ads)의 "광고 상태" 카드. 매체마다 켜짐/꺼짐/미연결과 캠페인별 상태를 보여 준다.

const BADGE: Record<AdState, { text: string; color: string; bg: string }> = {
  on: { text: "켜짐", color: "#2F7A55", bg: "#E6F3EC" },
  off: { text: "꺼짐", color: "#B4234A", bg: "#FBE7EC" },
  error: { text: "확인 실패", color: "#9A6A00", bg: "#FFF4D6" },
  pending: { text: "준비 중", color: "#6E646A", bg: "#F1EEF0" },
  unconfigured: { text: "미연결", color: "#8C8188", bg: "#F1EEF0" },
};

const hm = (d: Date) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);

const num = (n: number) => Math.round(n).toLocaleString("ko-KR");
const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8))}`;

function Delta({ cur, prev }: { cur: number; prev: number }) {
  const d = change(cur, prev);
  if (d === null) return null;
  return <span style={{ fontSize: 11.5, fontWeight: 600, color: "#8C8188", marginLeft: 6 }}>{d > 0 ? `▲${d}%` : d < 0 ? `▼${-d}%` : "변동 없음"}</span>;
}

function Metrics({ p }: { p: AdPerf }) {
  const t = p.current;
  const rate = ctr(t);
  const unit = cpc(t);
  return (
    <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #E9E2E6", fontSize: 12.5, lineHeight: 1.7 }}>
      <div style={{ fontSize: 16, fontWeight: 800 }}>{num(t.cost)}원<Delta cur={t.cost} prev={p.previous.cost} /></div>
      <div style={{ color: "#6E646A" }}>노출 {num(t.impressions)} · 클릭 {num(t.clicks)}<Delta cur={t.clicks} prev={p.previous.clicks} /></div>
      <div style={{ color: "#6E646A" }}>클릭률 {rate === null ? "-" : `${rate.toFixed(2)}%`} · 클릭당 {unit === null ? "-" : `${num(unit)}원`}</div>
    </div>
  );
}

interface PerfProps { period: AdPeriodKey; today: string; range: AdRange; perf: Partial<Record<AdChannelKey, AdPerfResult>>; reservations: number | null; basePath: string }

function Totals({ list, perf, reservations }: { list: AdChannelStatus[] } & PerfProps) {
  const ok = list.flatMap((c) => { const p = perf[c.key]; return p && "current" in p ? [p] : []; });
  if (ok.length === 0) return null;
  const total: AdPerf = { current: sumAds(ok.map((p) => p.current)), previous: sumAds(ok.map((p) => p.previous)) };
  const missing = list.filter((c) => { const p = perf[c.key]; return !p || !("current" in p); }).map((c) => c.label);
  const unit = cpc(total.current);
  const items = [
    { label: "총 광고비", value: `${num(total.current.cost)}원`, delta: <Delta cur={total.current.cost} prev={total.previous.cost} /> },
    { label: "총 클릭", value: `${num(total.current.clicks)}`, delta: <Delta cur={total.current.clicks} prev={total.previous.clicks} /> },
    { label: "평균 클릭당 비용", value: unit === null ? "-" : `${num(unit)}원` },
    {
      label: reservations === null ? "예약 1건당 광고비" : `예약 1건당 광고비 (결제 예약 ${reservations}건)`,
      value: reservations ? `${num(total.current.cost / reservations)}원` : "-",
    },
  ];
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(140px, 100%), 1fr))", gap: 12 }}>
        {items.map((x) => (
          <div key={x.label} style={{ border: "1.5px solid #EDE6EA", borderRadius: 14, padding: "10px 14px" }}>
            <div style={{ fontSize: 12, color: "#8C8188" }}>{x.label}</div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>{x.value}{x.delta}</div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11.5, color: "#8C8188", marginTop: 6, lineHeight: 1.5 }}>
        {missing.length > 0 && `합계에서 빠진 매체: ${missing.join(", ")}. `}
        예약 1건당 광고비는 광고 외 경로의 예약도 포함한 참고값이에요. ▲▼는 이전 같은 기간 대비, 인스타 클릭은 링크 클릭 기준이에요.
      </div>
    </div>
  );
}

export function AdStatusCard({ list, checkedAt, ...p }: { list: AdChannelStatus[]; checkedAt: Date } & PerfProps) {
  const offCount = list.filter((c) => c.state === "off").length;
  return (
    <Card title="광고 상태" sub={`${hm(checkedAt)} 확인 · 꺼지면 카카오워크 오류알림 방으로 알려 드려요${offCount ? ` · 꺼진 매체 ${offCount}곳` : ""}`}>
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
        {[...AD_PERIODS, { key: prevMonthKey(p.today), label: "지난 달" }].map((x) => (
          <Link
            key={x.key}
            href={`${p.basePath}?ad=${x.key}`}
            scroll={false}
            aria-current={x.key === p.period ? "page" : undefined}
            style={{ fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "6px 14px", background: x.key === p.period ? "#7E3855" : "#F1EEF0", color: x.key === p.period ? "#fff" : "#6E646A" }}
          >
            {x.label}
          </Link>
        ))}
        {/* 원하는 달 고르기: 주소(?ad=YYYY-MM)로 이동하는 기본 폼이라 스크립트가 필요 없다 */}
        <form method="get" action={p.basePath} style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <input type="month" name="ad" min="2026-01" max={p.today.slice(0, 7)} defaultValue={/^\d{4}-\d{2}$/.test(p.period) ? p.period : p.today.slice(0, 7)} required aria-label="월 선택" style={{ fontSize: 12.5, border: "1px solid #E3DCE0", borderRadius: 8, padding: "4px 6px", color: "#6E646A" }} />
          <button type="submit" style={{ fontSize: 12.5, fontWeight: 700, border: 0, borderRadius: 999, padding: "6px 12px", background: "#F1EEF0", color: "#6E646A", cursor: "pointer" }}>보기</button>
        </form>
        <span style={{ fontSize: 12, color: "#8C8188", marginLeft: 4 }}>{p.range.start === p.range.end ? md(p.range.end) : `${md(p.range.start)} ~ ${md(p.range.end)}`}</span>
      </div>
      <Totals list={list} {...p} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 12 }}>
        {list.map((c) => {
          const b = BADGE[c.state];
          const perf = p.perf[c.key];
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
              {perf && ("current" in perf ? <Metrics p={perf} /> : <div style={{ fontSize: 12, color: "#9A6A00", marginTop: 8, lineHeight: 1.5, wordBreak: "break-all" }}>성과 조회 실패: {perf.error}</div>)}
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

/** 매체 API를 그 자리에서 조회해 카드를 그린다. 광고 화면에서 <Suspense>로 감싸 나머지 화면을 먼저 보여 준다. */
export async function AdStatusSection({ ad, basePath = "/ads" }: { ad?: string; basePath?: string }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const period = toAdPeriod(ad, today);
  const range = adRange(period, today);
  const list = await adStatuses(true); // 상태는 새로고침할 때마다 매체에서 바로 조회
  const [perf, reservations] = await Promise.all([adPerformances(list, range), paidReservationCount(range.start, range.end).catch(() => null)]);
  return <AdStatusCard list={list} checkedAt={adStatusCheckedAt()} period={period} today={today} range={range} perf={perf} reservations={reservations} basePath={basePath} />;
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
