// Google 광고 API 응답을 화면에 쓸 숫자로 모은다 (네트워크 없는 순수 계산).

export interface AdsRow {
  campaign?: { name?: string };
  segments?: { date?: string };
  // int64 값은 문자열로 온다. 0인 값은 아예 빠질 수 있다.
  metrics?: { costMicros?: string; impressions?: string; clicks?: string; conversions?: number };
}

export interface AdsTotals { cost: number; impressions: number; clicks: number; conversions: number }
export interface AdsSummary {
  current: AdsTotals;
  previous: AdsTotals;
  dailyCost: Record<string, number>;
  dailyClicks: Record<string, number>;
  campaigns: (AdsTotals & { name: string })[];
}

const empty = (): AdsTotals => ({ cost: 0, impressions: 0, clicks: 0, conversions: 0 });

/** rows는 직전 기간 시작일 ~ 이번 기간 끝의 캠페인·일별 행. 이번 기간(start~end)과 직전 기간(prevStart~prevEnd)으로 나눠 더한다. */
export function summarizeAds(rows: readonly AdsRow[], period: { start: string; end: string; prevStart: string; prevEnd: string }): AdsSummary {
  const current = empty(), previous = empty();
  const dailyCost: Record<string, number> = {}, dailyClicks: Record<string, number> = {};
  const byCampaign = new Map<string, AdsTotals>();
  const add = (t: AdsTotals, v: AdsTotals) => { t.cost += v.cost; t.impressions += v.impressions; t.clicks += v.clicks; t.conversions += v.conversions; };
  for (const r of rows) {
    const date = r.segments?.date ?? "";
    const m = r.metrics ?? {};
    const v: AdsTotals = { cost: Number(m.costMicros ?? 0) / 1_000_000, impressions: Number(m.impressions ?? 0), clicks: Number(m.clicks ?? 0), conversions: Number(m.conversions ?? 0) };
    if (date >= period.start && date <= period.end) {
      add(current, v);
      dailyCost[date] = (dailyCost[date] ?? 0) + v.cost;
      dailyClicks[date] = (dailyClicks[date] ?? 0) + v.clicks;
      const name = r.campaign?.name ?? "(이름 없음)";
      if (!byCampaign.has(name)) byCampaign.set(name, empty());
      add(byCampaign.get(name)!, v);
    } else if (date >= period.prevStart && date <= period.prevEnd) add(previous, v);
  }
  for (const d of Object.keys(dailyCost)) dailyCost[d] = Math.round(dailyCost[d]);
  return { current, previous, dailyCost, dailyClicks, campaigns: Array.from(byCampaign, ([name, t]) => ({ name, ...t })).sort((a, b) => b.cost - a.cost) };
}
