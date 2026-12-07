// 대표 두 분의 정산 계산 (대시보드 "내 정산"·손익관리 종소세 칸이 함께 쓴다). prisma를 가져오지 않는 순수 함수.
import type { FinanceData } from "@/components/FinanceView";
import { OWNER_SPLIT, cardFee, ownerEarnings, ownerGiftsBy, estimateIncomeTax, nextTaxMonth, shiftsForSettlement, shiftTotal, splitInflow, splitOwnerPay } from "@/lib/financeCalc";

type Partner = keyof typeof OWNER_SPLIT;

/**
 * 한 해(예식 달 기준) 순이익 = 실수입(카드 − 수수료 + 현금) − 비용(월 비용·일회성·버틀러 정산).
 * 아직 안 치른 예식의 잔금·결제 대기 링크는 예상해서 넣는다. 손익관리 월별 표와 같은 기준.
 */
export function yearNet(data: FinanceData, year: number): { net: number; ownerRecorded: number } {
  const y = String(year), fee = (n: number) => cardFee(n, data.settings.feeRate);
  let income = 0;
  for (const r of data.reservations) {
    if (!r.date.startsWith(y)) continue;
    const sp = splitInflow(r);
    const pendingCard = sp.pending.reduce((a, l) => a + l.amount, 0);
    const cash = r.cash ?? (r.date >= data.today ? sp.cash : r.received);
    income += r.card + pendingCard - fee(r.card) - fee(pendingCard) + cash;
  }
  let cost = 0;
  for (let m = 1; m <= 12; m++) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    cost += data.costs.filter((c) => (c.kind === "monthly" ? c.date.slice(0, 7) <= key : c.date.startsWith(key))).reduce((a, c) => a + c.amount, 0);
  }
  const ys = data.shifts.filter((s) => s.date.startsWith(y));
  cost += ys.reduce((a, s) => a + shiftTotal(s), 0);
  return { net: income - cost, ownerRecorded: ys.reduce((a, s) => a + (s.grade === "owner" ? s.pay : 0), 0) };
}

/** 다음 종소세(5월)의 귀속 연도·금액. 입력한 금액이 없으면 그 해 순이익(대표 오너 정산금은 비용에서 빼지 않음)으로 대략 추정한다. */
export function taxPlan(data: FinanceData) {
  const t = nextTaxMonth(data.today);
  const entered = data.settings.incomeTax[String(t.incomeYear)];
  const { net, ownerRecorded } = yearNet(data, t.incomeYear);
  const taxBase = Math.max(0, net + ownerRecorded);
  const estimate = estimateIncomeTax(taxBase);
  return { ...t, entered: entered ?? null, taxBase, estimate, tax: entered ?? estimate };
}

/** 로그인한 대표 한 명의 이번 달 정산 예정과 5월 배분 예상 */
export function mySettlement(data: FinanceData, me: Partner) {
  const month = data.today.slice(0, 7);
  const myIds = new Set(data.butlers.filter((b) => b.name.replace(/\s/g, "") === me).map((b) => b.id));
  const ms = shiftsForSettlement(data.shifts, data.reservations, month); // 확정 예약 중 이번 달 예식만
  // 오너 정산: 내가 오너로 직접 나간(배정된) 예식의 기본 정산금 합계
  const nameOf = (id: string) => data.butlers.find((b) => b.id === id)?.name ?? "";
  const owner = ownerEarnings(ms, nameOf)[me];
  const ownerShare = owner.pay;
  // 내가 본인 몫에서 스태프·매니저에게 떼주기로 한 돈 (이번 달 예식)
  const gift = ownerGiftsBy(ms)[me];
  // 스페셜 차지: 이번 달 내 참석 기록에 붙은 추가 금액
  const mine = ms.filter((s) => myIds.has(s.butlerId));
  const extra = mine.reduce((a, s) => a + s.extra, 0);
  const paid = mine.filter((s) => s.paid).length;

  const tax = taxPlan(data);
  // 5월에 나누는 돈은 귀속 연도(예: 2026년) 몫만: 그 해 예식 기준 순이익 − 종소세 (2026-12-07 루리님 결정)
  const balance = yearNet(data, tax.incomeYear).net;
  const afterTax = balance - tax.tax;
  const myMay = splitOwnerPay(Math.max(0, afterTax))[me];

  return {
    me,
    ratio: OWNER_SPLIT[me],
    month: { month, count: owner.count, ownerShare, gift, extra, total: ownerShare - gift + extra, records: mine.length, paid },
    may: { ...tax, balance, afterTax, share: myMay },
  };
}
