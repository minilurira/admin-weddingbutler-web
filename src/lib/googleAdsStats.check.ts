// 실행: npx tsx src/lib/googleAdsStats.check.ts
import assert from "node:assert/strict";
import { summarizeAds } from "./googleAdsStats";

const p = { start: "2026-11-23", end: "2026-11-29", prevStart: "2026-11-16", prevEnd: "2026-11-22" };
const s = summarizeAds(
  [
    { campaign: { name: "A" }, segments: { date: "2026-11-29" }, metrics: { costMicros: "1500000000", impressions: "100", clicks: "7", conversions: 1 } },
    { campaign: { name: "B" }, segments: { date: "2026-11-29" }, metrics: { costMicros: "500000000", impressions: "50" } }, // 클릭 0은 빠져서 온다
    { campaign: { name: "A" }, segments: { date: "2026-11-20" }, metrics: { costMicros: "1000000", clicks: "1" } },
  ],
  p,
);
assert.deepEqual(s.current, { cost: 2000, impressions: 150, clicks: 7, conversions: 1 });
assert.equal(s.previous.cost, 1);
assert.equal(s.dailyCost["2026-11-29"], 2000);
assert.deepEqual(s.campaigns.map((c) => c.name), ["A", "B"]);
console.log("ok");
