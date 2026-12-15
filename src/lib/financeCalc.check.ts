// 실행: npx tsx src/lib/financeCalc.check.ts
import assert from "node:assert/strict";
import { splitInflow, companyProfitAll, addBusinessDays, costOutflowByMonth, cardFee, companyProfit, gradePay, ownerPay, ownerPool, shiftTotal, splitOwnerPay } from "./financeCalc";

assert.equal(addBusinessDays("2026-10-20", 7), "2026-10-29"); // 화 → 21,22,23,26,27,28,29
assert.equal(addBusinessDays("2026-10-02", 1), "2026-10-06"); // 금 → 10/3 토·10/4 일·10/5 대체공휴일 건너뜀
assert.equal(addBusinessDays("2026-10-08", 2), "2026-10-13"); // 10/9 한글날과 주말 건너뜀
assert.equal(cardFee(100000, 3.2), 3520);                      // 3.2%(부가세 별도) = 3.52%
assert.equal(cardFee(450000, 3.2), 15840);
assert.equal(gradePay("staff"), 75000);   // 스태프 버틀러
assert.equal(gradePay("manager"), 95000); // 매니저 버틀러
assert.equal(gradePay("owner"), 150000);  // 오너 버틀러 (이강, 최소연)
assert.equal(gradePay("???"), 75000);     // 모르는 등급은 스태프
assert.equal(shiftTotal({ pay: 150000, extra: 30000 }), 180000); // 스페셜 차지는 기본 정산금에 더해진다
assert.deepEqual(splitOwnerPay(300000), { 이강: 147000, 최소연: 153000 });   // 한 건 = 150,000 × 2명 = 300,000 → 49:51
assert.deepEqual(splitOwnerPay(300000), { 이강: 147000, 최소연: 153000 });
const odd = splitOwnerPay(150001); assert.equal(odd.이강 + odd.최소연, 150001); // 반올림해도 합이 맞는다
assert.deepEqual(splitOwnerPay(0), { 이강: 0, 최소연: 0 });
const both = [{ rid: "r1", grade: "owner", pay: 150000 }, { rid: "r1", grade: "owner", pay: 150000 }];
assert.deepEqual(ownerPool(both), { count: 1, pool: 300000 });            // 두 대표를 각각 배정해도 한 건 = 300,000
assert.deepEqual(ownerPool([{ rid: "r2", grade: "owner", pay: 150000 }]), { count: 1, pool: 300000 }); // 한 분만 배정돼도 건당 300,000
assert.deepEqual(ownerPool([...both, { rid: "r2", grade: "owner", pay: 150000 }, { rid: "r3", grade: "staff", pay: 75000 }]), { count: 2, pool: 600000 });
assert.deepEqual(ownerPool([{ rid: "r1", grade: "owner", pay: 147000 }, { rid: "r1", grade: "owner", pay: 153000 }]), { count: 1, pool: 300000 }); // 49:51 두 줄도 한 건 = 300,000
assert.equal(ownerPay("이강"), 147000);
assert.equal(ownerPay("최소연"), 153000);
assert.equal(gradePay("owner", "이강"), 147000);
assert.equal(gradePay("owner", "최소연"), 153000);
assert.equal(gradePay("owner", "다른사람"), 150000);
assert.equal(gradePay("staff", "이강"), 75000);
assert.equal(companyProfit(1000000, [{ rid: "r1", grade: "owner", pay: 147000 }, { rid: "r1", grade: "owner", pay: 153000 }]), 1000000); // 순수익과 같다 (2026-12-07부터 본인이 나간 예식만)
assert.equal(companyProfit(1000000, [{ rid: "r1", grade: "owner", pay: 147000 }]), 1000000);   // 한 분만 나가면 그분 정산금만 (이미 비용에 들어 있음)
assert.equal(companyProfit(1000000, [{ rid: "r2", grade: "staff", pay: 75000 }]), 1000000);   // 스태프 정산은 이미 순수익에서 빠져 있다
const keys = ["2026-10", "2026-11", "2026-12"];
const rent = { kind: "monthly", amount: 100, date: "2026-09-05", payments: {} as Record<string, string> };
let o = costOutflowByMonth([rent], keys, "2026-10-10");
assert.deepEqual([o["2026-10"].mon, o["2026-11"].mon, o["2026-12"].mon], [0, 100, 100]);                     // 10/5 월세는 이미 나간 것으로 본다
o = costOutflowByMonth([{ ...rent, payments: { "2026-11": "2026-10-20" } }], keys, "2026-10-10");
assert.deepEqual([o["2026-10"].mon, o["2026-11"].mon, o["2026-12"].mon], [100, 0, 100]);                     // 11월분을 10/20에 미리 지급 → 10월에 나감
o = costOutflowByMonth([{ ...rent, payments: { "2026-10": "2026-10-05" } }], keys, "2026-10-10");
assert.equal(o["2026-10"].mon, 0);                                                                           // 기준일 전에 지급한 건은 뺀다
o = costOutflowByMonth([{ kind: "once", amount: 50, date: "2026-12-30", payments: { "2026-12": "2026-12-01" } }], keys, "2026-10-10");
assert.equal(o["2026-12"].one, 50);                                                                          // 일회성도 실제 지급일 기준
const y = costOutflowByMonth([{ ...rent, date: "2026-11-15" }], ["2026-12", "2027-01"], "2026-12-01");
assert.deepEqual([y["2026-12"].mon, y["2027-01"].mon], [100, 100]);                                          // 연도 넘김
console.log("financeCalc: all checks passed");

// 예정 예약 포함 누적 회사 자체 수익: 지난 예식은 입력한 현금만, 예정 예식은 잔금 예상 포함, 월 비용은 마지막 예식 달까지
const all = companyProfitAll(
  [{ id: "a", date: "2026-11-01", card: 100000, cash: null, total: 400000 }, { id: "b", date: "2026-12-05", card: 100000, cash: null, total: 400000 }],
  [{ kind: "monthly", amount: 10000, date: "2026-11-01" }],
  [{ rid: "a", date: "2026-11-01", grade: "staff", pay: 75000, extra: 0 }],
  0, "2026-11-27",
);
assert.deepEqual(all, { profit: 100000 + 400000 - 20000 - 75000, count: 2, unassigned: 1, expectedCash: 300000, endMonth: "2026-12" });
console.log("companyProfitAll ok");

// 결제 링크: 대기 중인 잔금 링크는 현금에서 빼고 카드로, 결제된 링크는 접수 카드에서 분리
assert.deepEqual(splitInflow({ total: 400000, card: 100000, cash: null }).cash, 300000);
const waiting = splitInflow({ total: 400000, card: 100000, cash: null, links: [{ paid: false, amount: 300000, balance: 300000, date: "2026-11-28" }] });
assert.equal(waiting.cash, 0); assert.equal(waiting.baseCard, 100000); assert.equal(waiting.linkCards.length, 1);
const done = splitInflow({ total: 400000, card: 400000, cash: null, links: [{ paid: true, amount: 300000, balance: 0, date: "2026-11-28" }] });
assert.equal(done.cash, 0); assert.equal(done.baseCard, 100000);
// 추가 하객만 담은 링크(balance 0)는 현장 잔금 현금을 줄이지 않는다
assert.equal(splitInflow({ total: 400000, card: 100000, cash: null, links: [{ paid: false, amount: 20000, balance: 0, date: "2026-11-28" }] }).cash, 300000);
console.log("splitInflow ok");

// 현금 수령: card에는 없고 현금으로 센다. 전액 수령이면 그 금액, 일부면 남은 잔금까지 예상
assert.equal(splitInflow({ total: 750000, card: 100000, cash: null, received: 650000 }).cash, 650000);
assert.equal(splitInflow({ total: 750000, card: 100000, cash: null, received: 100000 }).cash, 650000);
assert.equal(companyProfitAll([{ id: "c", date: "2026-11-01", card: 100000, cash: null, total: 750000, received: 650000 }], [], [], 0, "2026-11-28").profit, 750000);
console.log("현금 수령 ok");

// 종소세 추정·5월·대표 찾기 (대시보드 "내 정산")
import { estimateIncomeTax, nextTaxMonth, partnerOf, projectedBalanceAt } from "./financeCalc";
assert.equal(estimateIncomeTax(0), 0);
assert.equal(estimateIncomeTax(10_000_000), 660_000);        // 6% = 600,000 + 지방 60,000
assert.equal(estimateIncomeTax(30_000_000), 3_564_000);      // 15% − 126만 = 324만 + 지방 32.4만
assert.equal(estimateIncomeTax(100_000_000), 21_516_000);    // 35% − 1,544만 = 1,956만 + 지방 195.6만
assert.deepEqual(nextTaxMonth("2026-12-07"), { month: "2027-05", endDate: "2027-05-31", incomeYear: 2026 });
assert.deepEqual(nextTaxMonth("2027-05-20"), { month: "2027-05", endDate: "2027-05-31", incomeYear: 2026 });
assert.deepEqual(nextTaxMonth("2027-06-01"), { month: "2028-05", endDate: "2028-05-31", incomeYear: 2027 });
assert.equal(partnerOf("이강"), "이강");
assert.equal(partnerOf("최소연 대표"), "최소연");
assert.equal(partnerOf("관리자"), null);
// 잔액: 11/2 카드 100,000(수수료 3,520) → 11/11 입금, 12/31 비용 50,000
const bi = { reservations: [{ date: "2026-12-20", couple: "A", card: 100000, cash: 0, total: 100000, received: 0, paidDate: "2026-11-02", links: [] }], costs: [{ kind: "once", name: "x", amount: 50000, date: "2026-12-31", payments: {} }], shifts: [] };
assert.equal(projectedBalanceAt(bi, 3.2, "2026-12-07", "2026-12-30"), 96480);
assert.equal(projectedBalanceAt(bi, 3.2, "2026-12-07", "2027-05-31"), 46480);
// 예정일이 지난 미지급 비용·정산은 넣지 않고, 지급 완료로 체크하면 그 지급일에 뺀다
{
  const past = { ...bi, costs: [{ kind: "once", name: "광고", amount: 30000, date: "2026-11-10", payments: {} as Record<string, string> }], shifts: [{ butlerId: "b", date: "2026-11-20", pay: 75000, extra: 0, paid: false, paidDate: "" }] };
  assert.equal(projectedBalanceAt(past, 3.2, "2026-12-07", "2026-12-30"), 96480);
  const paid = { ...past, costs: [{ ...past.costs[0], payments: { "2026-11": "2026-12-05" } }], shifts: [{ ...past.shifts[0], paid: true, paidDate: "2026-12-05" }] };
  assert.equal(projectedBalanceAt(paid, 3.2, "2026-12-07", "2026-12-30"), 96480 - 30000 - 75000);
  const future = { ...bi, shifts: [{ butlerId: "b", date: "2026-12-20", pay: 75000, extra: 0, paid: false, paidDate: "" }] };
  assert.equal(projectedBalanceAt(future, 3.2, "2026-12-07", "2026-12-30"), 96480 - 75000);
}
console.log("financeCalc ok");

// 정산 대상 기록: 확정 예약만, 예식일 달 기준
import { shiftsForSettlement } from "./financeCalc";
{
  const res = [{ id: "a", date: "2026-12-05" }, { id: "b", date: "2027-03-07" }];
  const sh = [{ rid: "a" }, { rid: "b" }, { rid: "cancelled" }];
  assert.deepEqual(shiftsForSettlement(sh, res, "2026-12"), [{ rid: "a" }]);
  assert.deepEqual(shiftsForSettlement(sh, res), [{ rid: "a" }, { rid: "b" }]);
  console.log("shiftsForSettlement ok");
}

// 오너가 떼주는 돈
import { butlerPayout, ownerGiftsBy } from "./financeCalc";
assert.equal(butlerPayout({ pay: 75000, extra: 0, ownerGift: 20000 }), 95000);
assert.equal(shiftTotal({ pay: 75000, extra: 0 }), 75000); // 회사 비용은 떼주는 돈 제외
assert.deepEqual(ownerGiftsBy([{ ownerGift: 20000, ownerGiftFrom: "최소연" }, { ownerGift: 5000, ownerGiftFrom: "이강" }, { ownerGift: 3000, ownerGiftFrom: "" }]), { 이강: 5000, 최소연: 20000 });
console.log("ownerGift ok");

// 지급 목록: 오너 줄에서 같은 예약에 떼준 돈 빼기
import { shiftPayouts } from "./financeCalc";
{
  const names: Record<string, string> = { a: "이강", b: "유은서", c: "최소연" };
  const m = shiftPayouts([
    { id: "1", butlerId: "a", rid: "r", grade: "owner", pay: 147000, extra: 0 },
    { id: "2", butlerId: "b", rid: "r", grade: "staff", pay: 75000, extra: 0, ownerGift: 25000, ownerGiftFrom: "이강" },
    { id: "3", butlerId: "c", rid: "r", grade: "owner", pay: 153000, extra: 0 },
    { id: "4", butlerId: "a", rid: "x", grade: "owner", pay: 147000, extra: 0 },
  ], (id) => names[id]);
  assert.deepEqual([...m.values()], [122000, 100000, 153000, 147000]);
  console.log("shiftPayouts ok");
}

// 연말 이벤트 예식 오너 정산도 일반과 같다(2026-12-07 되돌림): 147,000 / 153,000. 되돌릴 옛 금액은 122,500 / 127,500
import { ownerPayFor, LEGACY_EVENT_OWNER_PAY } from "./financeCalc";
assert.equal(ownerPayFor("이강", true), 147000);
assert.equal(ownerPayFor("최소연", true), 153000);
assert.equal(gradePay("owner", "최소연", true), 153000);
assert.deepEqual(LEGACY_EVENT_OWNER_PAY, { 이강: 122500, 최소연: 127500 });
assert.equal(gradePay("owner", "최소연"), 153000);
assert.equal(gradePay("staff", "김", true), 75000);
console.log("event owner pay ok");
