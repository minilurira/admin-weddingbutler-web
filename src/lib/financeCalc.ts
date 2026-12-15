// 정산 계산에 쓰는 순수 함수·상수 (서버/클라이언트 공용: prisma를 가져오지 않는다)

/** 신용카드 수수료율은 부가세 별도로 계약하므로 실제 부담은 요율 × 1.1 */
export const CARD_FEE_VAT = 1.1;
/** 신용카드 정산주기: 결제 후 7영업일에 입금 */
export const CARD_SETTLE_BUSINESS_DAYS = 7;

export const cardFee = (card: number, ratePercent: number) => Math.round((card * ratePercent * CARD_FEE_VAT) / 100);

// 영업일 계산용 공휴일. 홈페이지 src/lib/booking-calendar.ts 의 HOLIDAYS 와 같은 값 — 예약 가능일을 늘릴 때 함께 갱신한다.
const HOLIDAYS = new Set([
  "2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-03-01", "2026-03-02", "2026-05-05", "2026-05-24", "2026-05-25",
  "2026-06-06", "2026-08-15", "2026-08-17", "2026-09-24", "2026-09-25", "2026-09-26", "2026-10-03", "2026-10-05", "2026-10-09", "2026-12-25",
  "2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-03-01", "2027-05-01", "2027-05-03", "2027-05-05", "2027-05-13",
]);

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** "YYYY-MM-DD"에서 n영업일 뒤 날짜 (토·일·공휴일 제외, 시작일은 세지 않음) */
export function addBusinessDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6 && !HOLIDAYS.has(iso(d))) left--;
  }
  return iso(d);
}

/** 버틀러 등급과 건당 기본 정산금. 오너 버틀러는 대표(이강, 최소연). 금액을 바꿀 땐 여기만 고친다. */
export const BUTLER_GRADES = {
  staff: { label: "스태프 버틀러", pay: 75000 },
  manager: { label: "매니저 버틀러", pay: 95000 },
  owner: { label: "오너 버틀러", pay: 150000 },
} as const;
export type ButlerGrade = keyof typeof BUTLER_GRADES;

export const isButlerGrade = (v: unknown): v is ButlerGrade => typeof v === "string" && v in BUTLER_GRADES;
/** 등급의 건당 기본 정산금 (알 수 없는 등급은 스태프로 본다). 오너 등급은 이강 147,000 / 최소연 153,000, 그 밖의 이름은 150,000. */
export const gradePay = (grade: string, name?: string, event = false): number =>
  grade === "owner" && (name === "이강" || name === "최소연") ? ownerPayFor(name, event) : BUTLER_GRADES[isButlerGrade(grade) ? grade : "staff"].pay;
/** 한 건의 정산 합계 = 기본 정산금 + 스페셜 차지(오너가 추가로 지급하는 돈) */
export const shiftTotal = (s: { pay: number; extra: number }): number => s.pay + s.extra;

/** 오너 등급 한 건은 두 대표가 함께 하므로 건당 정산금 × 2명이 배분 대상이다. */
export const OWNER_HEADCOUNT = 2;
/** 오너 버틀러 정산금을 두 대표가 나누는 비율 (%). 합이 100이어야 한다. */
export const OWNER_SPLIT = { 이강: 49, 최소연: 51 } as const;
export type OwnerName = keyof typeof OWNER_SPLIT;
export const OWNER_NAMES = Object.keys(OWNER_SPLIT) as OwnerName[];
export const isOwnerName = (v: unknown): v is OwnerName => typeof v === "string" && v in OWNER_SPLIT;

/** 버틀러가 실제로 받는 돈 = 기본 정산금 + 스페셜 차지 + 오너가 본인 몫에서 떼주는 돈.
 * 회사 비용·통장 예상은 shiftTotal(떼주는 돈 제외)을 쓴다: 버틀러에게 더 나가는 만큼 그 오너에게 덜 나가서 회사 돈은 그대로다. */
export const butlerPayout = (s: { pay: number; extra: number; ownerGift?: number }): number => s.pay + s.extra + (s.ownerGift ?? 0);

/**
 * 참석 기록마다 실제로 이체할 금액. 스태프·매니저는 butlerPayout, 오너 줄은 같은 예약에서 그 오너가 떼준 돈을 뺀다
 * (떼준 돈은 오너 몫에서 버틀러에게 옮겨 가므로 합계는 회사 비용과 같다). nameOf: butlerId → 이름
 */
export function shiftPayouts(shifts: readonly { id: string; butlerId: string; rid: string; grade: string; pay: number; extra: number; ownerGift?: number; ownerGiftFrom?: string }[], nameOf: (id: string) => string): Map<string, number> {
  const given = new Map<string, number>(); // `${rid}|${오너}` → 떼준 돈
  for (const s of shifts) if (s.ownerGift && isOwnerName(s.ownerGiftFrom)) given.set(`${s.rid}|${s.ownerGiftFrom}`, (given.get(`${s.rid}|${s.ownerGiftFrom}`) ?? 0) + s.ownerGift);
  const out = new Map<string, number>();
  for (const s of shifts) {
    let amount = butlerPayout(s);
    const n = nameOf(s.butlerId).replace(/\s/g, "");
    const key = `${s.rid}|${n}`;
    if (s.grade === "owner" && isOwnerName(n) && given.has(key)) { amount -= given.get(key)!; given.delete(key); } // 한 예약에 같은 오너 줄이 둘이면 첫 줄에서만 뺀다
    out.set(s.id, amount);
  }
  return out;
}

/** 오너별로 떼준 돈 합계 */
export function ownerGiftsBy(shifts: readonly { ownerGift?: number; ownerGiftFrom?: string }[]): Record<OwnerName, number> {
  const out = Object.fromEntries(OWNER_NAMES.map((n) => [n, 0])) as Record<OwnerName, number>;
  for (const s of shifts) if (s.ownerGift && isOwnerName(s.ownerGiftFrom)) out[s.ownerGiftFrom] += s.ownerGift;
  return out;
}

/** 오너 정산금 합계를 이강:최소연 = 49:51로 나눈다. 이강 몫을 원 단위로 반올림하고 나머지를 최소연 몫으로 해서 합이 항상 정확히 맞는다. */
export function splitOwnerPay(pool: number): { 이강: number; 최소연: number } {
  const 이강 = Math.round((pool * OWNER_SPLIT.이강) / 100);
  return { 이강, 최소연: pool - 이강 };
}

/**
 * 오너 정산금 배분 대상 합계. 오너 등급 기록이 있는 예약마다 한 번, 1인 기본 정산금 × 2명으로 센다.
 * 두 대표를 한 예약에 각각 배정해 오너 기록이 2개여도 그 예약은 한 번만 들어간다.
 */
export function ownerPool(shifts: readonly { rid: string; grade: string; pay: number }[]): { count: number; pool: number } {
  const rids = new Set<string>();
  for (const s of shifts) if (s.grade === "owner") rids.add(s.rid);
  return { count: rids.size, pool: rids.size * BUTLER_GRADES.owner.pay * OWNER_HEADCOUNT };
}

/**
 * 정산에 넣을 참석 기록: 확정 예약(reservations에 있는 예약)에 걸린 기록만, month를 주면 그 예약의 예식일이 그 달인 것만.
 * 취소된 예약의 배정 기록이나 예식일을 옮기기 전 날짜로 남은 기록이 다른 달 정산에 섞이지 않게 한다.
 */
export function shiftsForSettlement<T extends { rid: string }>(shifts: readonly T[], reservations: readonly { id: string; date: string }[], month?: string): T[] {
  const date = new Map(reservations.map((r) => [r.id, r.date]));
  return shifts.filter((s) => date.has(s.rid) && (!month || date.get(s.rid)!.startsWith(month)));
}

/**
 * 회사 자체 수익 = 순수익에서 오너 몫까지 뺀 금액. 순수익에 이미 들어 있는 오너 기본 정산금(기록 금액)은
 * 오너 몫(예약당 300,000원)으로 바꿔 계산해 두 번 빼지 않는다. 한 분만 기록한 예약도 오너 몫 전액을 뺀다.
 */
export function companyProfit(net: number, _shifts: readonly { rid: string; grade: string; pay: number }[]): number {
  // 2026-12-07 루리님 결정: 오너는 본인이 직접 나간 예식만 본인 정산금(기록 금액)을 받는다. 기록 금액이 이미 비용에 들어 있으므로 순수익 그대로.
  return net;
}

/** 대표별 오너 정산: 본인이 오너 등급으로 배정(참석)된 기록의 기본 정산금 합계와 건수. nameOf: butlerId → 이름 */
export function ownerEarnings(shifts: readonly { butlerId: string; grade: string; pay: number }[], nameOf: (id: string) => string): Record<OwnerName, { count: number; pay: number }> {
  const out = Object.fromEntries(OWNER_NAMES.map((n) => [n, { count: 0, pay: 0 }])) as Record<OwnerName, { count: number; pay: number }>;
  for (const s of shifts) {
    const n = nameOf(s.butlerId).replace(/\s/g, "");
    if (s.grade === "owner" && isOwnerName(n)) { out[n].count++; out[n].pay += s.pay; }
  }
  return out;
}

/** 예약에 보낸 결제 링크 중 통장 예상에 필요한 것. paid: 결제된 금액(환불 뺀 값)과 결제일. 미결제: 청구액, 그중 잔금 몫(balance), 예상 결제일(기한). */
export interface FinanceLink { paid: boolean; amount: number; balance: number; date: string }

/** 예약의 입금을 나눈다: 접수 때 카드(card − 링크로 결제된 금액), 링크 카드(결제됨·대기), 현장 현금.
 * 결제 대기 중인 링크가 담은 잔금은 현금에서 빼고 카드로 본다. 현금을 이미 입력했으면 그 값을 쓴다. */
export function splitInflow(r: { total: number; card: number; cash: number | null; received?: number; links?: readonly FinanceLink[] }) {
  const links = r.links ?? [];
  const paid = links.filter((l) => l.paid), pending = links.filter((l) => !l.paid);
  const baseCard = Math.max(0, r.card - paid.reduce((a, l) => a + l.amount, 0));
  // received: 예약 상세에서 "현금 수령"으로 기록한 돈(card에는 안 들어 있다). 남은 잔금 예상은 그보다 작아지지 않는다
  const cash = r.cash ?? Math.max(r.received ?? 0, r.total - r.card - pending.reduce((a, l) => a + l.balance, 0));
  return { baseCard, linkCards: [...paid, ...pending], pending, cash };
}

/**
 * 예정 예약까지 포함한 누적 회사 자체 수익.
 * 수입 = 모든 확정 예약의 카드(수수료 제외) + 현금. 아직 안 치른 예식(today 이후)의 미입력 잔금은 총액 − 카드로 예상하고, 지난 예식은 입력한 현금만 센다.
 * 비용 = 모든 버틀러 정산(예정 배정 포함) + 일회성 비용 전부 + 월 비용(시작월부터 기록이 있는 마지막 달까지). 오너 몫은 companyProfit 규칙.
 * 배정 전 예약(unassigned)은 버틀러 정산·오너 몫이 아직 빠지지 않는다.
 */
export function companyProfitAll(
  reservations: readonly { id: string; date: string; card: number; cash: number | null; total: number; received?: number; links?: readonly FinanceLink[] }[],
  costs: readonly { kind: string; amount: number; date: string }[],
  shifts: readonly { rid: string; date: string; grade: string; pay: number; extra: number }[],
  feeRate: number,
  today: string,
): { profit: number; count: number; unassigned: number; expectedCash: number; endMonth: string } {
  const endMonth = [today, ...reservations.map((r) => r.date), ...shifts.map((s) => s.date), ...costs.map((c) => c.date)].map((d) => d.slice(0, 7)).sort().pop()!;
  const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  let income = 0, expectedCash = 0, unassigned = 0;
  const assigned = new Set(shifts.map((s) => s.rid));
  for (const r of reservations) {
    const upcoming = r.date >= today;
    const split = splitInflow(r);
    const expected = r.cash === null ? (upcoming ? split.cash : r.received ?? 0) : 0;
    const pendingCard = split.pending.reduce((a, l) => a + l.amount, 0); // 결제 대기 링크는 카드로 들어올 예정
    expectedCash += expected;
    income += r.card - cardFee(r.card, feeRate) + pendingCard - cardFee(pendingCard, feeRate) + (r.cash ?? expected);
    if (upcoming && !assigned.has(r.id)) unassigned++;
  }
  const cost = costs.reduce((a, c) => a + c.amount * (c.kind === "monthly" ? monthIndex(endMonth) - monthIndex(c.date.slice(0, 7)) + 1 : 1), 0)
    + shifts.reduce((a, s) => a + shiftTotal(s), 0);
  return { profit: companyProfit(income - cost, shifts), count: reservations.length, unassigned, expectedCash, endMonth };
}

/** 오너 등급 한 건에서 대표 한 명의 기본 정산금: 두 대표 합 300,000원을 49:51로 → 이강 147,000 / 최소연 153,000 */
export const ownerPay = (name: keyof typeof OWNER_SPLIT): number => splitOwnerPay(BUTLER_GRADES.owner.pay * OWNER_HEADCOUNT)[name];

/**
 * 대표 한 명의 오너 기본 정산금. 연말 이벤트가 예식도 일반 예식과 같다(이강 147,000 / 최소연 153,000).
 * 2026-12-07 루리님 결정: 이벤트 예식 합계 250,000원 규칙(admin PR #87)을 되돌려 다시 300,000원. event 인자는 호출부 호환용으로 남긴다.
 */
export const ownerPayFor = (name: keyof typeof OWNER_SPLIT, _event = false): number => ownerPay(name);
/** 2026-12-07 하루 동안 쓰던 이벤트 예식 오너 정산(합계 250,000 → 122,500 / 127,500). 그 금액으로 남은 기록을 되돌릴 때만 쓴다. */
export const LEGACY_EVENT_OWNER_PAY = splitOwnerPay(250000);

/**
 * 통장 잔액 예상용 비용 출금(건별): 비용의 각 지급 건(월 비용은 시작월부터 마지막 달까지 달마다, 일회성은 한 번)이 나가는 날을
 * 정하고(지급 완료면 실제 지급일, 아니면 예정일) 기준일 이후이고 keys 안의 달에 속한 건만 돌려준다.
 * today를 주면 예정일이 이미 지났는데 아직 지급하지 않은 건은 넣지 않는다. 지급 완료로 체크해야 그 지급일에 나간다
 * (2026-12-15 루리님 결정: 실제로 나가지 않은 돈을 오늘 출금으로 빼면 통장 잔액과 안 맞음).
 */
export function costOutflowEvents(
  costs: readonly { kind: string; name?: string; amount: number; date: string; payments: Record<string, string> }[],
  keys: readonly string[],
  base: string,
  today?: string,
): { when: string; amount: number; kind: "once" | "monthly"; name: string; paid: boolean }[] {
  const out: { when: string; amount: number; kind: "once" | "monthly"; name: string; paid: boolean }[] = [];
  const last = keys[keys.length - 1];
  for (const x of costs) {
    const months: string[] = [];
    if (x.kind === "once") months.push(x.date.slice(0, 7));
    else {
      let [y, m] = x.date.slice(0, 7).split("-").map(Number);
      for (; `${y}-${String(m).padStart(2, "0")}` <= last; m++) {
        if (m > 12) { m = 1; y++; }
        months.push(`${y}-${String(m).padStart(2, "0")}`);
      }
    }
    for (const mk of months) {
      const paid = x.payments[mk] !== undefined;
      const when = x.payments[mk] ?? (x.kind === "once" ? x.date : `${mk}-${x.date.slice(8)}`);
      if (!paid && today && when < today) continue;
      if (when > base && keys.includes(when.slice(0, 7))) out.push({ when, amount: x.amount, kind: x.kind === "once" ? "once" : "monthly", name: x.name ?? "비용", paid });
    }
  }
  return out;
}

/** 위 건별 출금을 달별 월 비용(mon)·일회성(one)으로 합산한다. */
export function costOutflowByMonth(
  costs: readonly { kind: string; name?: string; amount: number; date: string; payments: Record<string, string> }[],
  keys: readonly string[],
  base: string,
): Record<string, { mon: number; one: number }> {
  const out: Record<string, { mon: number; one: number }> = Object.fromEntries(keys.map((k) => [k, { mon: 0, one: 0 }]));
  for (const e of costOutflowEvents(costs, keys, base)) out[e.when.slice(0, 7)][e.kind === "once" ? "one" : "mon"] += e.amount;
  return out;
}

/* ───────── 통장 잔액 예상 (손익관리 통장 잔액 탭과 대시보드 "내 정산"이 같은 계산을 쓴다) ───────── */

const wonText = (n: number) => Math.round(n).toLocaleString("ko-KR") + "원";
const mdText = (d: string) => d.slice(5).replace("-", "/");

export type BankEventType = "card" | "cash" | "mon" | "one" | "pay";
export interface BankEvent { date: string; type: BankEventType; amount: number; label: string; note?: string }
export interface BankInputs {
  reservations: readonly { date: string; couple: string; card: number; cash: number | null; total: number; received: number; paidDate: string; links: readonly FinanceLink[] }[];
  costs: readonly { kind: string; name: string; amount: number; date: string; payments: Record<string, string> }[];
  shifts: readonly { butlerId: string; date: string; pay: number; extra: number; paid: boolean; paidDate: string }[];
}

/** 사업 첫 기록일(첫 카드 결제·링크 결제·비용·참석일). 그 전날 잔액을 0원으로 둔다. */
export function bankBizStart(d: BankInputs, today: string): string {
  return [
    ...d.reservations.flatMap((r) => [r.card > 0 ? r.paidDate : "", ...r.links.filter((l) => l.paid).map((l) => l.date)]),
    ...d.costs.map((c) => c.date),
    ...d.shifts.map((x) => x.date),
  ].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort()[0] ?? today;
}

/** 하루 전 날짜 */
export const dayBefore = (date: string) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

/** from 달부터 to 달까지 "YYYY-MM" 목록 (최대 240개) */
export function monthKeys(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  for (let k = from.slice(0, 7); k <= to && out.length < 240; ) {
    out.push(k);
    m++;
    if (m > 12) { m = 1; y++; }
    k = `${y}-${String(m).padStart(2, "0")}`;
  }
  return out;
}

/**
 * 날짜별 입출금 건. 입금 = 카드는 결제일 + 7영업일에 (카드 − 수수료), 현금은 예식일에 (미입력 잔금은 총액−카드로 예상).
 * 출금 = 월 비용·일회성 비용·버틀러 정산. 지급 완료 건은 실제 지급일에, 미지급 건은 예정일에 나간다.
 * 예정일이 이미 지났는데 미지급인 건은 지급 완료로 체크하기 전까지 넣지 않는다.
 */
export function bankEvents(d: BankInputs, feeRate: number, keys: readonly string[], base: string, today: string, butlerName: (id: string) => string = () => "버틀러"): BankEvent[] {
  const feeOf = (n: number) => cardFee(n, feeRate);
  const ev: BankEvent[] = [];
  for (const r of d.reservations) {
    const split = splitInflow(r);
    for (const c of [{ amount: split.baseCard, date: r.paidDate, note: "결제" }, ...split.linkCards.map((l) => ({ amount: l.amount, date: l.date, note: l.paid ? "링크 결제" : "링크 결제 대기" }))]) {
      const settle = addBusinessDays(c.date, CARD_SETTLE_BUSINESS_DAYS);
      if (settle > base && keys.includes(settle.slice(0, 7)) && c.amount > 0) ev.push({ date: settle, type: "card", amount: c.amount - feeOf(c.amount), label: r.couple, note: `카드 ${wonText(c.amount)} − 수수료 ${wonText(feeOf(c.amount))} (${c.note} ${mdText(c.date)})` });
    }
    const cash = split.cash; // 현금: 예식 당일
    if (r.date > base && keys.includes(r.date.slice(0, 7)) && cash > 0) ev.push({ date: r.date, type: "cash", amount: cash, label: r.couple, note: r.cash !== null ? "현금" : r.received >= cash ? "현금 수령" : "잔금 예상(총액−카드)" });
  }
  for (const e of costOutflowEvents(d.costs, keys, base, today)) ev.push({ date: e.when, type: e.kind === "once" ? "one" : "mon", amount: e.amount, label: e.name, note: e.paid ? "지급 완료" : "미지급" });
  for (const x of d.shifts) {
    if (!(x.paid && x.paidDate) && x.date < today) continue; // 지난 참석일 미지급 정산은 지급 체크 전까지 제외
    const when = x.paid && x.paidDate ? x.paidDate : x.date;
    if (when > base && keys.includes(when.slice(0, 7))) ev.push({ date: when, type: "pay", amount: shiftTotal(x), label: `${butlerName(x.butlerId)} 정산`, note: x.paid ? "지급 완료" : "미지급" });
  }
  return ev.sort((a, b) => a.date.localeCompare(b.date));
}

/** 그 날짜까지의 예상 통장 잔액 (사업 시작 전날 0원부터) */
export function projectedBalanceAt(d: BankInputs, feeRate: number, today: string, date: string): number {
  const start = bankBizStart(d, today);
  const ev = bankEvents(d, feeRate, monthKeys(start, date.slice(0, 7)), dayBefore(start), today);
  return ev.filter((e) => e.date <= date).reduce((a, e) => a + (e.type === "card" || e.type === "cash" ? e.amount : -e.amount), 0);
}

/* ───────── 종합소득세 추정 ───────── */

/** 종합소득세 기본세율 (2023년 귀속부터): [과세표준 상한, 세율 %, 누진공제] */
const INCOME_TAX_BRACKETS: [number, number, number][] = [
  [14_000_000, 6, 0], [50_000_000, 15, 1_260_000], [88_000_000, 24, 5_760_000], [150_000_000, 35, 15_440_000],
  [300_000_000, 38, 19_940_000], [500_000_000, 40, 25_940_000], [1_000_000_000, 42, 35_940_000], [Infinity, 45, 65_940_000],
];

/** 과세표준에 기본세율을 매기고 지방소득세 10%를 더한 대략의 세액 (공제·감면 미반영). 0 이하면 0. */
export function estimateIncomeTax(taxBase: number): number {
  if (taxBase <= 0) return 0;
  const [, rate, deduct] = INCOME_TAX_BRACKETS.find(([cap]) => taxBase <= cap)!;
  return Math.round((taxBase * rate) / 100 - deduct) + Math.round(((taxBase * rate) / 100 - deduct) / 10);
}

/** 종소세 내는 다음 5월: 오늘이 1~5월이면 올해 5월, 6월 이후면 내년 5월. 귀속 연도는 그 전 해. */
export function nextTaxMonth(today: string): { month: string; endDate: string; incomeYear: number } {
  const y = Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) > 5 ? 1 : 0);
  return { month: `${y}-05`, endDate: `${y}-05-31`, incomeYear: y - 1 };
}

/** 지분 비율로 나눈 금액 (이강 몫 반올림, 나머지 최소연). 오너 페이와 같은 비율. */
export const splitByShare = splitOwnerPay;
/** 로그인 계정 이름에서 대표를 찾는다 ("이강", "최소연" 포함 여부). 대표가 아니면 null. */
export function partnerOf(name: string | null | undefined): keyof typeof OWNER_SPLIT | null {
  const n = (name ?? "").replace(/\s/g, "");
  if (n.includes("최소연")) return "최소연";
  if (n.includes("이강")) return "이강";
  return null;
}
