// 실행: npx tsx src/lib/adPerformanceStats.check.ts
import assert from "node:assert/strict";
import { adRange, toAdPeriod, prevMonthKey, sumAds, ctr, cpc, change } from "./adPerformanceStats";

assert.deepEqual(adRange("yesterday", "2026-12-01"), { start: "2026-11-30", end: "2026-11-30", prevStart: "2026-11-29", prevEnd: "2026-11-29" });
assert.deepEqual(adRange("7d", "2026-11-30"), { start: "2026-11-23", end: "2026-11-29", prevStart: "2026-11-16", prevEnd: "2026-11-22" });
assert.deepEqual(adRange("month", "2026-11-30"), { start: "2026-11-01", end: "2026-11-30", prevStart: "2026-10-01", prevEnd: "2026-10-30" });
// 지난달이 짧으면 말일까지, 해가 바뀌어도 맞는다
assert.equal(adRange("month", "2027-03-31").prevEnd, "2027-02-28");
assert.deepEqual(adRange("month", "2027-01-05"), { start: "2027-01-01", end: "2027-01-05", prevStart: "2026-12-01", prevEnd: "2026-12-05" });
assert.equal(toAdPeriod("abc", "2026-12-02"), "7d");
// 월별: 지난 달은 그 달 전체 vs 그 앞 달 전체, 이번 달·미래는 "month", 해가 바뀌어도 맞는다
assert.equal(prevMonthKey("2026-12-02"), "2026-11");
assert.equal(prevMonthKey("2027-01-05"), "2026-12");
assert.equal(toAdPeriod("2026-11", "2026-12-02"), "2026-11");
assert.equal(toAdPeriod("2026-12", "2026-12-02"), "month");
assert.equal(toAdPeriod("2027-02", "2026-12-02"), "month");
assert.equal(toAdPeriod("2026-13", "2026-12-02"), "7d");
assert.deepEqual(adRange("2026-11", "2026-12-02"), { start: "2026-11-01", end: "2026-11-30", prevStart: "2026-10-01", prevEnd: "2026-10-31" });
assert.deepEqual(adRange("2026-01", "2026-12-02"), { start: "2026-01-01", end: "2026-01-31", prevStart: "2025-12-01", prevEnd: "2025-12-31" });

const t = sumAds([{ cost: 100, impressions: 1000, clicks: 4 }, { cost: 50, clicks: 1 }]);
assert.deepEqual(t, { cost: 150, impressions: 1000, clicks: 5 });
assert.equal(ctr(t), 0.5);
assert.equal(cpc(t), 30);
assert.equal(ctr(sumAds([])), null);
assert.equal(cpc(sumAds([])), null);
assert.equal(change(150, 100), 50);
assert.equal(change(10, 0), null);
console.log("adPerformanceStats OK");
