// 광고 성과 계산(네트워크·DB 없는 순수 함수): 조회 기간, 합계, 클릭률·클릭당 비용·증감.

export const AD_PERIODS = [
  { key: "yesterday", label: "어제" },
  { key: "7d", label: "최근 7일" },
  { key: "month", label: "이번 달" },
] as const;
/** 기본 기간 키, 또는 지난 달을 가리키는 "YYYY-MM" */
export type AdPeriodKey = string;

/** 오늘(한국 시간 YYYY-MM-DD) 기준 전월 "YYYY-MM" */
export const prevMonthKey = (today: string) => {
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

/** 알 수 없는 값은 최근 7일. "YYYY-MM"은 이번 달이면 "month", 미래면 이번 달, 과거면 그대로 */
export const toAdPeriod = (v: unknown, today: string): AdPeriodKey => {
  if (typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)) return v >= today.slice(0, 7) ? "month" : v;
  return AD_PERIODS.find((p) => p.key === v)?.key ?? "7d";
};

/** 날짜는 모두 한국 시간 YYYY-MM-DD, 양 끝 포함 */
export interface AdRange { start: string; end: string; prevStart: string; prevEnd: string }

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * 어제·최근 7일은 끝난 날만(어제까지) 보고 바로 앞의 같은 길이와 비교한다.
 * 이번 달은 1일부터 오늘까지를 지난달 1일부터 같은 날짜(지난달이 짧으면 말일)까지와 비교한다.
 */
export function adRange(key: AdPeriodKey, today: string): AdRange {
  const [y, m, d] = today.split("-").map(Number);
  const now = Date.UTC(y, m - 1, d);
  if (/^\d{4}-\d{2}$/.test(key)) {
    // 지난 달: 그 달 전체를 그 앞 달 전체와 비교
    const [ky, km] = key.split("-").map(Number);
    return { start: iso(Date.UTC(ky, km - 1, 1)), end: iso(Date.UTC(ky, km, 0)), prevStart: iso(Date.UTC(ky, km - 2, 1)), prevEnd: iso(Date.UTC(ky, km - 1, 0)) };
  }
  if (key === "month") {
    const prevLast = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
    return {
      start: iso(Date.UTC(y, m - 1, 1)),
      end: today,
      prevStart: iso(Date.UTC(y, m - 2, 1)),
      prevEnd: iso(Date.UTC(y, m - 2, Math.min(d, prevLast))),
    };
  }
  const days = key === "yesterday" ? 1 : 7;
  const end = now - DAY;
  const start = end - (days - 1) * DAY;
  return { start: iso(start), end: iso(end), prevStart: iso(start - days * DAY), prevEnd: iso(start - DAY) };
}

export interface AdTotals { cost: number; impressions: number; clicks: number }
export interface AdPerf { current: AdTotals; previous: AdTotals }

export function sumAds(rows: readonly Partial<AdTotals>[]): AdTotals {
  return rows.reduce<AdTotals>(
    (t, r) => ({ cost: t.cost + (r.cost || 0), impressions: t.impressions + (r.impressions || 0), clicks: t.clicks + (r.clicks || 0) }),
    { cost: 0, impressions: 0, clicks: 0 }
  );
}

/** 클릭률(%). 노출이 없으면 null */
export const ctr = (t: AdTotals) => (t.impressions > 0 ? (t.clicks / t.impressions) * 100 : null);
/** 클릭당 비용(원). 클릭이 없으면 null */
export const cpc = (t: AdTotals) => (t.clicks > 0 ? t.cost / t.clicks : null);
/** 이전 기간 대비 증감(%). 이전 값이 0이면 비교할 수 없어 null */
export const change = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);
