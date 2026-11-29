// 실행: npx tsx src/lib/adPerformanceStats.check.ts
import assert from "node:assert/strict";
import { adRange, toAdPeriod, sumAds, ctr, cpc, change } from "./adPerformanceStats";

assert.deepEqual(adRange("yesterday", "2026-12-01"), { start: "2026-11-30", end: "2026-11-30", prevStart: "2026-11-29", prevEnd: "2026-11-29" });
assert.deepEqual(adRange("7d", "2026-11-30"), { start: "2026-11-23", end: "2026-11-29", prevStart: "2026-11-16", prevEnd: "2026-11-22" });
assert.deepEqual(adRange("month", "2026-11-30"), { start: "2026-11-01", end: "2026-11-30", prevStart: "2026-10-01", prevEnd: "2026-10-30" });
// 지난달이 짧으면 말일까지, 해가 바뀌어도 맞는다
assert.equal(adRange("month", "2027-03-31").prevEnd, "2027-02-28");
assert.deepEqual(adRange("month", "2027-01-05"), { start: "2027-01-01", end: "2027-01-05", prevStart: "2026-12-01", prevEnd: "2026-12-05" });
assert.equal(toAdPeriod("abc"), "7d");

const t = sumAds([{ cost: 100, impressions: 1000, clicks: 4 }, { cost: 50, clicks: 1 }]);
assert.deepEqual(t, { cost: 150, impressions: 1000, clicks: 5 });
assert.equal(ctr(t), 0.5);
assert.equal(cpc(t), 30);
assert.equal(ctr(sumAds([])), null);
assert.equal(cpc(sumAds([])), null);
assert.equal(change(150, 100), 50);
assert.equal(change(10, 0), null);
console.log("adPerformanceStats OK");
