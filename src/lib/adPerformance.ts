import { prisma } from "@/lib/prisma";
import { searchAdConfig, searchAdGet } from "@/lib/naverSearchAd";
import { googleAdsSummary } from "@/lib/googleAds";
import { metaApi, daangnApi, type AdChannelKey, type AdChannelStatus } from "@/lib/adStatus";
import { sumAds, type AdPerf, type AdRange, type AdTotals } from "@/lib/adPerformanceStats";

// 매체별 광고비·노출·클릭(읽기만 한다). 대시보드 "광고 상태" 카드가 쓴다.
// 광고비는 각 매체 API가 주는 값 그대로다(부가세 포함 여부는 매체마다 다를 수 있다).
// ponytail: 네이버·당근은 지금 남아 있는 캠페인만 합산한다(삭제한 캠페인의 과거 비용은 빠짐). 필요해지면 삭제분 ID를 따로 읽는다.

export type AdPerfResult = AdPerf | { error: string };

type Fetcher = (range: AdRange, ids: string[]) => Promise<AdPerf>;
const both = async (range: AdRange, one: (since: string, until: string) => Promise<AdTotals>): Promise<AdPerf> => {
  const [current, previous] = await Promise.all([one(range.start, range.end), one(range.prevStart, range.prevEnd)]);
  return { current, previous };
};

const chunks = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

const naver: Fetcher = (range, ids) => {
  const cfg = searchAdConfig()!;
  return both(range, async (since, until) => {
    const rows: Partial<AdTotals>[] = [];
    for (const part of chunks(ids, 100)) {
      const qs = new URLSearchParams(part.map((id) => ["ids", id]));
      qs.set("fields", JSON.stringify(["impCnt", "clkCnt", "salesAmt"]));
      qs.set("timeRange", JSON.stringify({ since, until }));
      const res = await searchAdGet<{ data?: { impCnt?: number; clkCnt?: number; salesAmt?: number }[] }>(cfg, "/stats", qs);
      rows.push(...(res.data ?? []).map((r) => ({ cost: Number(r.salesAmt ?? 0), impressions: Number(r.impCnt ?? 0), clicks: Number(r.clkCnt ?? 0) })));
    }
    return sumAds(rows);
  });
};

const google: Fetcher = async (range) => {
  const s = await googleAdsSummary(range);
  return { current: sumAds([s.current]), previous: sumAds([s.previous]) };
};

const meta: Fetcher = (range) => {
  const api = metaApi()!;
  return both(range, async (since, until) => {
    // 클릭은 네 매체를 비교할 수 있게 "링크 클릭"(inline_link_clicks)만 센다
    const qs = new URLSearchParams({ level: "account", fields: "spend,impressions,inline_link_clicks", time_range: JSON.stringify({ since, until }) });
    const res = await api.get<{ data?: { spend?: string; impressions?: string; inline_link_clicks?: string }[] }>(`${api.base}/insights?${qs}`);
    return sumAds((res.data ?? []).map((r) => ({ cost: Number(r.spend ?? 0), impressions: Number(r.impressions ?? 0), clicks: Number(r.inline_link_clicks ?? 0) })));
  });
};

const daangn: Fetcher = (range, ids) => {
  const api = daangnApi()!;
  return both(range, async (since, until) => {
    const rows: Partial<AdTotals>[] = [];
    for (const part of chunks(ids, 50)) {
      const res = await fetch("https://ads-openapi.kr.karrotmarket.com/v1/performance", {
        method: "POST",
        headers: { ...api.headers, "Content-Type": "application/json" },
        body: JSON.stringify({ analysisItem: "Campaign", ids: part, timeGranularity: "DAY", startDateTime: `${since}T00:00:00+09:00`, endDateTime: `${until}T23:59:59+09:00` }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`당근 광고 성과 API 오류(${res.status}): ${(await res.text()).slice(0, 200)}`);
      const body = (await res.json()) as { performances?: { impression?: number; click?: number; cost?: string }[] };
      rows.push(...(body.performances ?? []).map((r) => ({ cost: Number(r.cost ?? 0), impressions: Number(r.impression ?? 0), clicks: Number(r.click ?? 0) })));
    }
    return sumAds(rows);
  });
};

const FETCHERS: Record<AdChannelKey, Fetcher> = { naver, google, meta, daangn };

// 새로고침할 때마다 부르지 않도록 매체·기간별로 10분 보관(당근·메타 호출 한도)
const cache = new Map<string, { at: number; data: AdPerf }>();

/** 상태 조회에 성공한(켜짐·꺼짐) 매체의 성과. 한 매체가 실패해도 나머지는 보여 준다. */
export async function adPerformances(list: AdChannelStatus[], range: AdRange): Promise<Partial<Record<AdChannelKey, AdPerfResult>>> {
  const entries = await Promise.all(
    list
      .filter((c) => c.state === "on" || c.state === "off")
      .map(async (c): Promise<[AdChannelKey, AdPerfResult]> => {
        const ids = c.campaigns.map((x) => x.id).filter(Boolean);
        const key = `${c.key}|${range.prevStart}~${range.end}|${range.start}|${ids.join(",")}`;
        const hit = cache.get(key);
        if (hit && Date.now() - hit.at < 10 * 60_000) return [c.key, hit.data];
        try {
          const data = await FETCHERS[c.key](range, ids);
          cache.set(key, { at: Date.now(), data });
          return [c.key, data];
        } catch (e) {
          return [c.key, { error: (e instanceof Error ? e.message : String(e)).slice(0, 300) }];
        }
      })
  );
  return Object.fromEntries(entries);
}

/** 기간 안에 접수되고 결제가 있는 예약 수(취소 제외). 광고 외 경로의 예약도 포함한다. */
export function paidReservationCount(start: string, end: string): Promise<number> {
  return prisma.reservation.count({
    where: { status: { not: "취소" }, paidAmount: { gt: 0 }, requestedAt: { gte: new Date(`${start}T00:00:00+09:00`), lte: new Date(`${end}T23:59:59.999+09:00`) } },
  });
}
