"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "./ToastContext";
import {
  addButler, revealButlerAccount, bankManageLink, syncBankNow, saveButlerAccount, saveButlerPhone, setShiftsPaid, addCost, addShift, deleteButler, deleteCost, setCostPaid, setCostsPaid, deleteShift, runReconciliation, saveIncomeTax, saveSettings, setCash, setShiftPaid, alignEventOwnerPay, updateShiftExtra, updateShiftGift, updateShiftGrade, updateShiftPay,
} from "@/lib/financeActions";
import type { ReconcileResult } from "@/lib/finance";
import type { Receipt } from "@/lib/receipts";
import type { BankView } from "@/lib/bankSync";
import { taxPlan, yearNet } from "@/lib/settlementCalc";
import { isEventWedding } from "@/lib/pricing";
import { ReceiptCell, ReceiptPicker, uploadReceipts } from "./CostReceipts";
import { formatPhone } from "@/lib/format";
import { BUTLER_GRADES, CARD_SETTLE_BUSINESS_DAYS, OWNER_SPLIT, ownerEarnings, addBusinessDays, cardFee, companyProfit, companyProfitAll, bankBizStart, bankEvents, dayBefore, gradePay, monthKeys, ownerPay, ownerPayFor, LEGACY_EVENT_OWNER_PAY, shiftTotal, shiftsForSettlement, butlerPayout, shiftPayouts, ownerGiftsBy, isOwnerName, OWNER_NAMES, splitInflow, splitOwnerPay, type BankEvent, type ButlerGrade, type FinanceLink } from "@/lib/financeCalc";

export interface FinanceData {
  today: string;
  settings: { feeRate: number; bankDate: string; bankBalance: number; incomeTax: Record<string, number> };
  bank: BankView;
  reservations: { id: string; date: string; couple: string; plan: string; total: number; card: number; paidDate: string; cash: number | null; received: number; links: FinanceLink[] }[];
  costs: { id: string; name: string; amount: number; kind: "once" | "monthly"; date: string; memo: string; payments: Record<string, string>; receipts: Receipt[] }[];
  butlers: { id: string; name: string; grade: string; bankName: string; accountNumber: string; accountHolder: string; phone: string }[];
  shifts: { id: string; butlerId: string; date: string; rid: string; grade: string; pay: number; extra: number; ownerGift: number; ownerGiftFrom: string; paid: boolean; paidDate: string }[];
}

type Tab = "income" | "cost" | "butler" | "bank" | "recon";
const won = (n: number) => Math.round(n).toLocaleString("ko-KR") + "원";
const md = (d: string) => d.slice(5).replace("-", "/");
const toInt = (v: string) => Number(v.replace(/[^0-9]/g, "")) || 0;

export default function FinanceView({ data, view = "finance", initialTab }: { data: FinanceData; view?: "finance" | "butlers"; initialTab?: Tab }) {
  const butlerView = view === "butlers"; // 버틀러 관리 화면: 버틀러 탭만 보여 준다
  const router = useRouter();
  const toast = useToast();
  const [, startTransition] = useTransition();
  const [month, setMonth] = useState(data.today.slice(0, 7));
  const [range, setRange] = useState<"month" | "all">("month"); // 손익관리: 선택한 달 / 사업 시작부터 지금까지 누적
  const [tab, setTab] = useState<Tab>(butlerView ? "butler" : initialTab ?? "income");
  const [sRes, setSRes] = useState(data.reservations[0]?.id ?? "");
  const [sDate, setSDate] = useState(data.reservations[0]?.date ?? data.today);
  const [editAcct, setEditAcct] = useState(""); // 계좌 입력 중인 버틀러 id
  const [fullAcct, setFullAcct] = useState<Record<string, string>>({}); // 눌러서 전체를 본 계좌번호 (버틀러 id → 번호)
  const [shownAcct, setShownAcct] = useState(""); // 전체 번호를 보여 주는 버틀러 id
  async function loadAcct(id: string): Promise<string | null> {
    if (fullAcct[id] !== undefined) return fullAcct[id];
    try {
      const v = await revealButlerAccount(id);
      setFullAcct((m) => ({ ...m, [id]: v }));
      return v;
    } catch {
      toast("계좌번호를 불러오지 못했습니다. 다시 시도해 주세요.");
      return null;
    }
  }
  const [editPhone, setEditPhone] = useState(""); // 휴대폰 번호 입력 중인 버틀러 id
  const [delButler, setDelButler] = useState(""); // 삭제 확인 중인 버틀러 id
  const [sButler, setSButler] = useState(""); // 기록 입력에서 고른 버틀러 id (비어 있으면 첫 번째)
  const [sGradePick, setSGrade] = useState(""); // 이번 참석 등급 (비어 있으면 그 버틀러의 기본 등급)
  const [recon, setRecon] = useState<ReconcileResult | null>(null);
  const [reconMonth, setReconMonth] = useState("");
  const [reconBusy, setReconBusy] = useState(false);
  const [selCost, setSelCost] = useState<string[]>([]); // 합계로 지급할 비용 id
  const [selShift, setSelShift] = useState<string[]>([]); // 합계로 지급할 버틀러 정산(참석 기록) id
  const [payDate, setPayDate] = useState(data.today);
  const [cFiles, setCFiles] = useState<File[]>([]); // 비용 입력: 고른 증빙 파일
  const [cBusy, setCBusy] = useState(false);
  const [hideTest, setHideTest] = useState(true);
  const [giftFrom, setGiftFrom] = useState<Record<string, string>>({}); // 떼주는 돈: 금액 입력 전에 고른 오너
  const [bankBusy, setBankBusy] = useState(false); // 테스트 거래([TEST]·1,000원 이하)는 기본으로 숨긴다

  /** 선택한 달(접수일 기준)의 결제를 포트원과 맞춰 본다. 읽기 전용이라 언제 눌러도 안전하다. */
  async function checkRecon() {
    setReconBusy(true);
    try {
      setRecon(await runReconciliation(month));
      setReconMonth(month);
    } catch (e) {
      toast(e instanceof Error ? e.message : "대사에 실패했습니다.");
    } finally {
      setReconBusy(false);
    }
  }

  const { settings, reservations, costs, butlers, shifts } = data;
  const feeOf = (card: number) => cardFee(card, settings.feeRate);
  const inMonth = (d: string) => d.startsWith(month);
  const sbId = sButler && butlers.some((b) => b.id === sButler) ? sButler : (butlers[0]?.id ?? "");
  const sgGrade = sGradePick || (butlers.find((b) => b.id === sbId)?.grade ?? "staff");
  const bName = (id: string) => butlers.find((b) => b.id === id)?.name ?? "?";
  // 이체할 금액: 오너 줄은 같은 예약에서 그 오너가 스태프·매니저에게 떼준 돈을 뺀다
  const payoutMap = shiftPayouts(shifts, bName);
  const payoutOf = (s: { id: string; pay: number; extra: number; ownerGift?: number }) => payoutMap.get(s.id) ?? butlerPayout(s);

  /** 서버 액션을 실행하고 화면을 새로 읽는다. 실패하면 토스트로 알린다. */
  function run(fn: () => Promise<unknown>, okMsg?: string) {
    startTransition(async () => {
      try {
        await fn();
        if (okMsg) toast(okMsg);
        router.refresh();
      } catch (e) {
        toast(e instanceof Error ? e.message : "저장하지 못했습니다.");
      }
    });
  }

  function shiftMonth(k: number) {
    let [y, m] = month.split("-").map(Number);
    m += k;
    if (m > 12) { m = 1; y++; }
    if (m < 1) { m = 12; y--; }
    setMonth(`${y}-${String(m).padStart(2, "0")}`);
  }

  /* 이번 달 집계 */
  // 수입은 예식한 달 기준으로 잡는다(버틀러 정산도 예식 달 기준). 예약금·잔금 링크·현장 현금이 모두 예식 달 수입이 된다.
  // 카드 입금 예정일은 결제 건마다 실제 결제일 기준으로 따로 보여 준다.
  const rs = reservations.filter((r) => inMonth(r.date)).sort((a, b) => a.date.localeCompare(b.date) || a.paidDate.localeCompare(b.paidDate));
  const card = rs.reduce((s, r) => s + r.card, 0);
  const cash = rs.reduce((s, r) => s + (r.cash ?? r.received), 0);
  const fee = rs.reduce((s, r) => s + feeOf(r.card), 0);
  const gross = card + cash, income = gross - fee;
  // 참고용: 이 달에 실제로 카드 결제된 합계(결제일 기준, 예식 달과 무관). 예약금·잔금 링크·차액 링크를 결제한 날로 센다.
  const paidInMonth = (() => {
    let sum = 0, n = 0;
    for (const r of reservations) {
      const sp = splitInflow(r);
      for (const c of [{ amount: sp.baseCard, date: r.paidDate }, ...sp.linkCards.filter((l) => l.paid)]) if (c.amount > 0 && inMonth(c.date)) { sum += c.amount; n++; }
    }
    return { sum, n };
  })();
  const monthly = costs.filter((c) => c.kind === "monthly" && c.date.slice(0, 7) <= month).reduce((s, c) => s + c.amount, 0);
  const once = costs.filter((c) => c.kind === "once" && inMonth(c.date)).reduce((s, c) => s + c.amount, 0);
  const ms = shifts.filter((s) => inMonth(s.date)).sort((a, b) => a.date.localeCompare(b.date));
  const pay = ms.reduce((s, x) => s + shiftTotal(x), 0);
  const cost = monthly + once + pay, net = income - cost;
  const unpaid = ms.filter((s) => !s.paid);

  /* 통장 잔액 예상: 사업 첫 기록일 전날 잔액을 0원으로 두고, 그날부터 모든 입금·출금을 날짜순으로 더해 월말 잔액을 이어서 계산한다.
     입금 = 카드는 결제일 + 7영업일에 (카드 − 수수료, PG 정산 예상), 현금은 예식일에 (미입력 잔금은 총액−카드로 예상)
     출금 = 월 비용·일회성 비용·버틀러 정산. 지급 완료로 기록한 건은 실제 지급일에, 미지급 건은 예정일에 나가되
     예정일이 이미 지났는데 미지급이면 지급 완료로 체크하기 전까지 넣지 않는다(2026-12-15 루리님 결정). 지난 달 말 잔액은 "확정", 이번 달 이후는 "예상". */
  const today = data.today, todayMonth = today.slice(0, 7);
  const bizStart = bankBizStart(data, today);
  const base = dayBefore(bizStart);
  type Ev = BankEvent;
  // 사업 시작 달부터 (이번 달 + 5개월) 또는 지금 보고 있는 달 중 늦은 달까지
  const keys = (() => {
    let [ly, lm] = todayMonth.split("-").map(Number);
    lm += 5;
    while (lm > 12) { lm -= 12; ly++; }
    return monthKeys(bizStart, [`${ly}-${String(lm).padStart(2, "0")}`, month].sort()[1]);
  })();
  // 날짜별 입출금 건. 월별 표와 날짜별 표가 같은 건에서 나오므로 합계가 항상 맞는다. (계산은 src/lib/financeCalc.ts bankEvents — 대시보드 "내 정산"과 공용)
  const events: Ev[] = bankEvents(data, settings.feeRate, keys, base, today, (id) => data.butlers.find((b) => b.id === id)?.name ?? "버틀러");
  const projection = (() => {
    let bal = 0;
    return keys.map((key) => {
      const ms = events.filter((e) => e.date.startsWith(key));
      const t = (ty: Ev["type"]) => ms.filter((e) => e.type === ty).reduce((a, e) => a + e.amount, 0);
      const card = t("card"), cashIn = t("cash"), mon = t("mon"), one = t("one"), py = t("pay");
      const open = bal;
      bal += card + cashIn - (mon + one + py);
      return { m: key, open, card, cash: cashIn, inc: card + cashIn, mon, one, pay: py, end: bal, fixed: key < todayMonth };
    });
  })();
  // 오늘까지 들어오고 나간 것만 더한 현재 예상 잔액 (어느 달을 보든 같다)
  const nowBalance = events.filter((e) => e.date <= today).reduce((a, e) => a + (e.type === "card" || e.type === "cash" ? e.amount : -e.amount), 0);
  const [bankMonth, setBankMonth] = useState(""); // 날짜별 표에서 고른 달 (비어 있으면 이번 달)
  const dayKey = keys.includes(bankMonth) ? bankMonth : keys.includes(todayMonth) ? todayMonth : keys[keys.length - 1];
  const dayRows = (() => {
    const p = projection.find((x) => x.m === dayKey);
    const open = p ? p.open : 0; // 그 달 1일 직전 잔액
    const byDay = new Map<string, Ev[]>();
    for (const e of events) if (e.date.startsWith(dayKey)) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
    let bal = open;
    const rows = [...byDay.entries()].map(([date, es]) => {
      const t = (ty: Ev["type"][]) => es.filter((e) => ty.includes(e.type)).reduce((a, e) => a + e.amount, 0);
      const card = t(["card"]), cash = t(["cash"]), out = t(["mon", "one", "pay"]);
      bal += card + cash - out;
      return { date, card, cash, out, bal, es };
    });
    return { open, rows };
  })();
  const curProj = projection.find((p) => p.m === month);
  const future = projection.filter((p) => p.m >= todayMonth);
  const lowest = (future.length ? future : projection).reduce((a, p) => (p.end < a.end ? p : a), (future.length ? future : projection)[0]);
  const maxAbs = Math.max(...projection.map((p) => Math.abs(p.end)), 1);
  // 실제 통장(팝빌): 달마다 그 달 마지막 거래 후 잔액(이번 달은 지금 잔액). 거래가 없는 달은 앞 달 잔액을 이어 쓴다. 받은 내역 이전 달은 없음.
  const bank = data.bank;
  const actualEnd = (m: string): number | null => {
    if (m > todayMonth) return null;
    if (m === todayMonth && bank.balance !== null) return bank.balance;
    const tx = bank.txns.filter((t) => t.date.slice(0, 7) <= m);
    if (!tx.length) return null;
    return tx[tx.length - 1].afterBalance;
  };
  const bankDiff = bank.balance !== null ? bank.balance - nowBalance : null;
  /* 사업 기간 누적: 가장 이른 기록(예식일·비용 날짜·참석일)의 달부터 이번 달까지, 달마다 위 이번 달 집계와 같은 식으로 계산해 더한다. */
  const endMonth = data.today.slice(0, 7);
  const startMonth = [...reservations.map((r) => r.date), ...costs.map((c) => c.date), ...shifts.map((x) => x.date)].filter(Boolean).map((d) => d.slice(0, 7)).sort()[0] ?? endMonth;
  const rowsUntil = (last: string) => {
    const out: { m: string; gross: number; fee: number; income: number; cost: number; net: number; unpaid: number; cum: number }[] = [];
    let [y, m] = startMonth.split("-").map(Number);
    let cum = 0; // 사업 시작부터 그 달까지 누적 순이익
    for (; `${y}-${String(m).padStart(2, "0")}` <= last; m++) {
      if (m > 12) { m = 1; y++; }
      const key = `${y}-${String(m).padStart(2, "0")}`;
      if (key > last) break;
      const rm = reservations.filter((r) => r.date.startsWith(key));
      const g = rm.reduce((a, r) => a + r.card + (r.cash ?? r.received), 0), f = rm.reduce((a, r) => a + feeOf(r.card), 0);
      const mon = costs.filter((c) => c.kind === "monthly" && c.date.slice(0, 7) <= key).reduce((a, c) => a + c.amount, 0);
      const one = costs.filter((c) => c.kind === "once" && c.date.startsWith(key)).reduce((a, c) => a + c.amount, 0);
      const sm = shifts.filter((x) => x.date.startsWith(key));
      const p = sm.reduce((a, x) => a + shiftTotal(x), 0);
      cum += g - f - mon - one - p;
      out.push({ m: key, gross: g, fee: f, income: g - f, cost: mon + one + p, net: g - f - mon - one - p, unpaid: sm.filter((x) => !x.paid).reduce((a, x) => a + shiftTotal(x), 0), cum });
    }
    return out;
  };
  const monthRows = rowsUntil(endMonth);
  // 월별 보기: 사업 시작부터 선택한 달까지 누적 순이익 (선택한 달이 이번 달 이후여도 그 달까지 계산)
  const cumRows = month > endMonth ? rowsUntil(month) : monthRows.filter((r) => r.m <= month);
  const cumNet = cumRows.length ? cumRows[cumRows.length - 1].cum : 0;
  const sum = (k: "gross" | "fee" | "income" | "cost" | "net" | "unpaid") => monthRows.reduce((a, r) => a + r[k], 0);
  const allView = !butlerView && range === "all";
  // 회사 자체 수익은 월별·누적 보기 모두에서 예정 예약까지 포함한 누적 금액을 보여 준다
  const company = companyProfitAll(reservations, costs, shifts, settings.feeRate, data.today);
  const companyTile = (
    <div className="tile net"><small>누적 회사 수익<br />(예정예약 포함)</small><b className={`num ${company.profit < 0 ? "neg" : ""}`}>{won(company.profit)}</b>
      <span>총 예약 {company.count}건, 버틀러정산 제외</span></div>
  );
  const nowProj = projection.find((p) => p.m === endMonth);
  const [yy, mm] = month.split("-");

  const form = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return new FormData(e.currentTarget); };

  return (
    <div className="fin">
      <style>{CSS}</style>

      <div className="top">
        <h1>{butlerView ? "버틀러 관리" : "손익관리"}</h1>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          {!butlerView && (
            <div className="month" role="group" aria-label="보기 범위">
              <button type="button" aria-pressed={range === "month"} onClick={() => setRange("month")} style={{ width: "auto", padding: "0 14px", fontWeight: range === "month" ? 800 : 600, background: range === "month" ? "var(--card-bg, #fff)" : "transparent" }}>월별</button>
              <button type="button" aria-pressed={range === "all"} onClick={() => setRange("all")} style={{ width: "auto", padding: "0 14px", fontWeight: range === "all" ? 800 : 600, background: range === "all" ? "var(--card-bg, #fff)" : "transparent" }}>사업 기간 누적</button>
            </div>
          )}
          {!allView && (
            <div className="month" role="group" aria-label="월 선택">
              <button type="button" onClick={() => shiftMonth(-1)} aria-label="이전 달">‹</button>
              <b className="num">{yy}년 {Number(mm)}월</b>
              <button type="button" onClick={() => shiftMonth(1)} aria-label="다음 달">›</button>
            </div>
          )}
        </div>
      </div>

      {butlerView ? (
        <div className="sum">
          <div className="tile"><small>{Number(mm)}월 버틀러 정산</small><b className="num">{won(pay)}</b><span>기본 정산금 {won(ms.reduce((a, s) => a + s.pay, 0))} · 스페셜 차지 {won(ms.reduce((a, s) => a + s.extra, 0))}</span></div>
          <div className="tile"><small>{Number(mm)}월 참석</small><b className="num">{ms.length}회</b><span>버틀러 {new Set(ms.map((s) => s.butlerId)).size}명</span></div>
          <div className="tile net"><small>미지급 (이번 달)</small><b className="num">{won(unpaid.reduce((a, s) => a + payoutOf(s), 0))}</b><span>{unpaid.length}건 지급 대기</span></div>
          <div className="tile"><small>누적 총 수입 (전체 기간)</small><b className="num">{won(shifts.reduce((a, s) => a + payoutOf(s), 0))}</b><span>지급 완료 {won(shifts.filter((s) => s.paid).reduce((a, s) => a + payoutOf(s), 0))}</span></div>
        </div>
      ) : allView ? (
      <>
        <div className="sum">
          <div className="tile"><small>누적 실수입 (카드수수료 제외)</small><b className="num">{won(sum("income"))}</b><span>매출 {won(sum("gross"))} − 수수료 {won(sum("fee"))}</span></div>
          <div className="tile"><small>누적 총 비용</small><b className="num">{won(sum("cost"))}</b><span>{startMonth.replace("-", "년 ")}월 ~ {Number(endMonth.slice(5))}월 · {monthRows.length}개월</span></div>
          <div className="tile net"><small>누적 순수익 (실수입 − 비용)</small><b className="num">{won(sum("net"))}</b><span>{sum("income") ? `이익률 ${Math.round((sum("net") / sum("income")) * 100)}%` : "수입 없음"}</span></div>
          <div className="tile"><small>버틀러 미정산 (누적)</small><b className="num">{won(sum("unpaid"))}</b><span>지급 대기 합계</span></div>
          <div className="tile"><small>현재 통장 잔액 (예상)</small><b className={`num ${nowBalance < 0 ? "neg" : ""}`}>{won(nowBalance)}</b><span>{bank.balance !== null ? `실제 ${won(bank.balance)} · 차이 ${bankDiff! >= 0 ? "+" : "−"}${won(Math.abs(bankDiff!))}` : `사업 시작 ${md(bizStart)} 0원부터 계산`}</span></div>
          {companyTile}
        </div>
        <section className="panel">
          <div className="box"><h2>월별 손익 <small className="sub">{startMonth.replace("-", "년 ")}월부터 · 가장 이른 결제·비용·참석 기록을 사업 시작으로 봅니다</small></h2>
            <div className="scroll"><table style={{ minWidth: 760 }}>
              <thead><tr><th>월</th><th className="r">매출</th><th className="r">카드수수료</th><th className="r">실수입</th><th className="r">비용</th><th className="r">순수익</th><th className="r">누적 순이익</th></tr></thead>
              <tbody>
                {monthRows.map((r) => (
                  <tr key={r.m}><td className="num">{r.m.replace("-", "년 ")}월</td><td className="r num">{won(r.gross)}</td><td className="r num">−{won(r.fee)}</td><td className="r num">{won(r.income)}</td><td className="r num">{won(r.cost)}</td><td className={`r num ${r.net < 0 ? "neg" : ""}`}><b>{won(r.net)}</b></td><td className={`r num ${r.cum < 0 ? "neg" : ""}`}>{won(r.cum)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td>누적 합계</td><td className="r num">{won(sum("gross"))}</td><td className="r num">−{won(sum("fee"))}</td><td className="r num">{won(sum("income"))}</td><td className="r num">{won(sum("cost"))}</td><td className={`r num ${sum("net") < 0 ? "neg" : ""}`}><b>{won(sum("net"))}</b></td><td /></tr></tfoot>
            </table></div>
          </div>
        </section>
      </>
      ) : (
      <div className="sum">
        <div className="tile"><small>실수입 (카드수수료 제외)</small><b className="num">{won(income)}</b><span>매출 {won(gross)} − 수수료 {won(fee)}</span></div>
        <div className="tile"><small>총 비용</small><b className="num">{won(cost)}</b><span>월 {won(monthly)} · 일회성 {won(once)} · 버틀러 {won(pay)}</span></div>
        <div className="tile net"><small>순수익 (실수입 − 비용)</small><b className="num">{won(net)}</b><span>{income ? `이익률 ${Math.round((net / income) * 100)}%` : "수입 없음"}</span></div>
        <div className="tile"><small>버틀러 미정산</small><b className="num">{won(unpaid.reduce((a, s) => a + payoutOf(s), 0))}</b><span>{unpaid.length}건 지급 대기</span></div>
        <div className="tile"><small>{Number(mm)}월 말 통장 잔액 {curProj?.fixed ? "(확정)" : "(예상)"}</small><b className={`num ${curProj && curProj.end < 0 ? "neg" : ""}`}>{curProj ? won(curProj.end) : "-"}</b><span>{curProj ? `사업 시작 ${md(bizStart)} 0원부터 계산` : "사업 시작 전"}</span></div>
        <div className="tile"><small>현재 통장 잔액 (예상)</small><b className={`num ${nowBalance < 0 ? "neg" : ""}`}>{won(nowBalance)}</b><span>{bank.balance !== null ? `실제 ${won(bank.balance)} · 차이 ${bankDiff! >= 0 ? "+" : "−"}${won(Math.abs(bankDiff!))}` : `오늘(${md(today)}) 기준`}</span></div>
        <div className="tile net"><small>누적 순이익 (실수입 − 비용)</small><b className="num">{won(cumNet)}</b>
          <span>{cumRows.length ? `${startMonth.replace("-", "년 ")}월 ~ ${startMonth.slice(0, 4) === yy ? "" : `${yy}년 `}${Number(mm)}월 · ${cumRows.length}개월 (이번 달 ${net >= 0 ? "+" : "−"}${won(Math.abs(net))})` : "이 달 이전 기록 없음"}</span></div>
      </div>
      )}

      {!butlerView && !allView && (
        <div className="tabs" role="tablist">
          {([["income", "수입"], ["cost", "비용"], ["bank", "통장 잔액"], ["recon", "결제 대사"]] as [Tab, string][]).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
      )}

      {!allView && tab === "income" && (
        <section className="panel">
          <div className="box"><div className="inline">
            <div className="field"><label htmlFor="feeRate">카드 수수료율 (%, 부가세 별도)</label>
              <input id="feeRate" key={settings.feeRate} inputMode="decimal" defaultValue={settings.feeRate}
                onBlur={(e) => { const v = parseFloat(e.target.value.replace(",", ".")); if (Number.isFinite(v) && v !== settings.feeRate) run(() => saveSettings({ feeRate: v }), "수수료율을 저장했습니다."); }} /></div>
            <p className="note" style={{ margin: "0 0 6px", flex: 1, minWidth: 220 }}>카드결제 금액에만 적용됩니다. 신용카드 3.2%는 부가세 별도라서 실제로는 {(settings.feeRate * 1.1).toFixed(2)}%({settings.feeRate}% × 1.1)를 뺍니다. 수수료는 결제 후 {CARD_SETTLE_BUSINESS_DAYS}영업일에 입금(정산)될 때 PG가 미리 떼고 보냅니다.</p>
          </div></div>
          <div className="box"><h2>이번 달 실제 카드 결제 <small className="sub">결제일 기준 · 참고용</small></h2>
            <b className="num" style={{ fontSize: 20 }}>{won(paidInMonth.sum)}</b> <small className="sub">{paidInMonth.n}건 (예약금·잔금 링크·차액 링크를 결제한 날 기준)</small>
            <p className="note">위 수입은 예식한 달 기준이라 이 금액과 다를 수 있어요. 예약금은 예식 몇 달 전에 결제되기 때문입니다. 카드사·이니시스 내역과 맞춰 볼 때 이 금액을 보세요. 확정된 예약만 셉니다.</p>
          </div>
          <div className="box"><h2>결제수단별 수입</h2>
            <div className="bar" role="img" aria-label={`카드 ${gross ? Math.round((card / gross) * 100) : 0}%`}>
              <i style={{ width: `${gross ? (card / gross) * 100 : 0}%`, background: "var(--card)" }} />
              <i style={{ width: `${gross ? (cash / gross) * 100 : 0}%`, background: "var(--cash)" }} />
            </div>
            <div className="legend">
              <span style={{ ["--c" as string]: "var(--card)" }}>카드결제 <b className="num">{won(card)}</b></span>
              <span style={{ ["--c" as string]: "var(--cash)" }}>현금결제 <b className="num">{won(cash)}</b></span>
              <span style={{ ["--c" as string]: "var(--bad)" }}>카드수수료 <b className="num neg">−{won(fee)}</b></span>
            </div>
          </div>
          <div className="box"><h2>예약별 수입 <small className="sub">이 달에 예식한 확정 예약 · 예식일 순 (예약금·잔금 링크·현장 현금 모두 예식 달 수입)</small></h2>
            <div className="scroll"><table style={{ minWidth: 860 }}>
              <thead><tr><th>예식일</th><th>카드 결제일</th><th>예약</th><th className="r">카드결제</th><th className="r">카드수수료</th><th className="r">현금결제</th><th className="r">실수입</th><th>카드 입금 예정 <small className="sub">(예상)</small></th><th>상태</th></tr></thead>
              <tbody>
                {rs.length === 0 && <tr><td colSpan={9} className="empty">이 달에 예식인 확정 예약이 없습니다.</td></tr>}
                {rs.map((r) => {
                  // 카드 결제를 건별로 나눈다: 접수 때 결제 + 결제된 링크(잔금·차액). 대기 중 링크는 아직 수입이 아니다.
                  const sp = splitInflow(r);
                  const pays = [{ amount: sp.baseCard, date: r.paidDate, label: "예약 결제" }, ...sp.linkCards.filter((l) => l.paid).map((l) => ({ amount: l.amount, date: l.date, label: "링크 결제" }))].filter((c) => c.amount > 0);
                  const f = feeOf(r.card), unentered = r.cash === null && r.total - r.card > 0 && r.received < r.total - r.card;
                  return (
                    <tr key={r.id}>
                      <td className="num">{md(r.date)}</td>
                      <td className="num" style={{ whiteSpace: "nowrap" }}>{pays.length ? pays.map((c, i) => <div key={i}>{md(c.date)} <small className="sub">{c.label}</small></div>) : "-"}</td>
                      <td>{r.couple}<br /><small className="sub">{r.id} · {r.plan}</small></td>
                      <td className="r num">{won(r.card)}{pays.length > 1 && pays.map((c, i) => <div key={i}><small className="sub">{c.label} {won(c.amount)}</small></div>)}</td>
                      <td className="r num neg">{f ? `−${won(f)}` : "-"}</td>
                      <td className="r"><input className="cell num" key={`${r.id}:${r.cash}`} inputMode="numeric" defaultValue={r.cash ?? ""} placeholder={r.received ? `수령 ${r.received.toLocaleString("ko-KR")}` : `예상 ${Math.max(0, r.total - r.card).toLocaleString("ko-KR")}`} aria-label={`${r.couple} 현금결제 금액`}
                        onBlur={(e) => { const t = e.target.value.trim(); const next = t === "" ? null : toInt(t); if (next !== r.cash) run(() => setCash(r.id, next)); }} /></td>
                      <td className="r num"><b>{won(r.card - f + (r.cash ?? r.received))}</b></td>
                      <td className="num">{pays.length ? pays.map((c, i) => { const d = addBusinessDays(c.date, CARD_SETTLE_BUSINESS_DAYS); return <div key={i}>{md(d)} <small className="sub">{won(c.amount - feeOf(c.amount))}{d <= data.today ? " · 입금일 경과" : ""}</small></div>; }) : "-"}</td>
                      <td>{unentered ? (r.date > data.today ? <span className="pill mute">예식 전</span> : <span className="pill warn">잔금 확인 필요</span>) : <span className="pill good">수금 완료</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={3}>합계</td><td className="r num">{won(card)}</td><td className="r num neg">−{won(fee)}</td><td className="r num">{won(cash)}</td><td className="r num">{won(income)}</td><td colSpan={2} /></tr></tfoot>
            </table></div>
            <p className="note">월은 예식일 기준입니다(버틀러 정산과 같은 달). 예약금·잔금 링크·차액 링크 결제와 현장 현금이 모두 예식한 달 수입이 됩니다. 카드결제는 예약에 기록된 결제 금액(홈페이지 결제·결제 링크)에서 "현금 수령" 기록을 뺀 값입니다. "현금 수령"으로 기록한 돈은 현금으로 셉니다. 현금결제는 예식 당일 받은 잔금을 입력하세요(칸을 벗어나면 저장). 예식일이 아직 안 지난 예약은 잔금이 비어 있어도 "예식 전"으로 표시합니다. 실수입 = 카드결제 − 카드수수료 + 현금결제. 취소된 예약은 포함하지 않습니다. "카드 입금 예정"은 결제 건마다 그 결제일로부터 7영업일에 수수료를 뗀 금액이 들어온다고 가정한 예상입니다. 실제 입금일과 입금액은 이니시스 정산 내역을 연동하면 보여 드릴 수 있습니다.</p>
          </div>
        </section>
      )}

      {!allView && tab === "cost" && (
        <section className="panel">
          <div className="box"><h2>비용 입력</h2>
            <form className="form" key={costs.length} onSubmit={(e) => {
              const f = form(e);
              if (!cFiles.length) { toast("증빙(사진이나 파일)을 1개 이상 올려 주세요."); return; }
              setCBusy(true);
              run(async () => {
                try {
                  const receipts = await uploadReceipts(cFiles);
                  await addCost({ name: String(f.get("name")), amount: toInt(String(f.get("amount"))), kind: String(f.get("kind")), date: String(f.get("date")), memo: String(f.get("memo") ?? ""), receipts });
                  setCFiles([]);
                } finally { setCBusy(false); }
              }, "비용을 추가했습니다.");
            }}>
              <div className="field"><label htmlFor="cName">항목</label><input id="cName" name="name" required placeholder="예: 사무실 월세" /></div>
              <div className="field"><label htmlFor="cAmount">금액(원)</label><input id="cAmount" name="amount" required inputMode="numeric" placeholder="예: 150000" /></div>
              <div className="field"><label htmlFor="cKind">구분</label><select id="cKind" name="kind"><option value="once">일회성 비용</option><option value="monthly">월 비용 (매달 반복)</option></select></div>
              <div className="field"><label htmlFor="cDate">날짜 (월 비용은 시작일)</label><input id="cDate" name="date" type="date" required defaultValue={`${month}-01`} /></div>
              <div className="field"><label htmlFor="cMemo">메모 (선택)</label><input id="cMemo" name="memo" placeholder="예: 세금계산서 발행" /></div>
              <div className="field rcp-field"><label htmlFor="cReceipt">증빙 (필수)</label><ReceiptPicker id="cReceipt" files={cFiles} onChange={setCFiles} /></div>
              <button className="btn" type="submit" disabled={cBusy || !cFiles.length} title={!cFiles.length ? "증빙을 먼저 올려 주세요" : undefined}>{cBusy ? "올리는 중…" : "추가"}</button>
            </form>
          </div>
          {(() => {
            // 이번 달 미지급 비용 + 버틀러 정산을 한 번에 지급 완료로 기록한다 (지급일은 아래 "실제 지급일"과 같은 값, 기본 오늘)
            const openAll = costs.filter((x) => !x.payments[month] && (x.kind === "monthly" ? x.date.slice(0, 7) <= month : inMonth(x.date)));
            const total = openAll.reduce((a, x) => a + x.amount, 0) + unpaid.reduce((a, x) => a + payoutOf(x), 0), n = openAll.length + unpaid.length;
            return (
              <div className="box"><h2>한 번에 지급 완료 처리 <small className="sub">{yy}년 {Number(mm)}월 미지급 {n}건 · {won(total)}</small></h2>
                <div className="inline">
                  <div className="field"><label htmlFor="payDateAll">실제 지급일</label><input id="payDateAll" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></div>
                  <button type="button" className="btn" disabled={!n || !payDate}
                    onClick={() => { if (window.confirm(`${Number(mm)}월 미지급 ${n}건(비용 ${openAll.length}건, 버틀러 정산 ${unpaid.length}건), 총 ${won(total)}을 ${payDate}에 모두 지급한 것으로 기록할까요?`)) { run(async () => { if (openAll.length) await setCostsPaid(openAll.map((x) => x.id), month, payDate); if (unpaid.length) await setShiftsPaid(unpaid.map((x) => x.id), payDate); }, "모두 지급 완료로 기록했습니다. 통장 잔액 예상에도 반영됩니다."); setSelCost([]); setSelShift([]); } }}>미지급 전체 지급 완료 처리</button>
                </div>
              </div>
            );
          })()}
          <div className="row2">
            {(["monthly", "once"] as const).map((kind) => {
              const items = costs.filter((x) => x.kind === kind && (kind === "monthly" ? x.date.slice(0, 7) <= month : inMonth(x.date)));
              return (
                <div className="box" key={kind}>
                  <h2>{kind === "monthly" ? "월 비용" : "일회성 비용"} <small className="sub">{kind === "monthly" ? "매달 반복" : `${yy}년 ${Number(mm)}월`}</small></h2>
                  <div className="scroll"><table style={{ minWidth: 420 }}>
                    <thead><tr><th>항목</th><th className="r">금액</th><th>{kind === "monthly" ? "시작월" : "날짜"}</th><th>{Number(mm)}월 지급</th><th /></tr></thead>
                    <tbody>
                      {items.length === 0 && <tr><td colSpan={5} className="empty">등록된 비용이 없습니다.</td></tr>}
                      {items.map((x) => (
                        <tr key={x.id}>
                          <td style={{ minWidth: 110 }}>{x.name}{x.memo && <><br /><small className="sub">{x.memo}</small></>}<div style={{ marginTop: 4 }}><ReceiptCell cost={x} toast={toast} onDone={() => router.refresh()} /></div></td>
                          <td className="r num">{won(x.amount)}</td>
                          <td className="num">{kind === "monthly" ? x.date.slice(0, 7) : md(x.date)}</td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {x.payments[month]
                              ? <><span className="pill good">지급 완료</span>{" "}
                                  <input className="cell" type="date" key={`${x.id}:${month}:${x.payments[month]}`} defaultValue={x.payments[month]} aria-label="실제 지급일" style={{ width: "auto" }}
                                    onBlur={(e) => { if (e.target.value && e.target.value !== x.payments[month]) run(() => setCostPaid(x.id, month, true, e.target.value), "지급일을 저장했습니다."); }} />{" "}
                                  <button type="button" className="del" onClick={() => run(() => setCostPaid(x.id, month, false), "지급 완료를 취소했습니다.")}>취소</button></>
                              : <><input type="checkbox" aria-label={`${x.name} 선택`} checked={selCost.includes(x.id)} onChange={(e) => setSelCost((p) => (e.target.checked ? [...p, x.id] : p.filter((i) => i !== x.id)))} />{" "}<span className="pill warn">미지급</span>{" "}
                                  <button type="button" className="btn" style={{ padding: "5px 10px", fontSize: 12.5 }} onClick={() => run(() => setCostPaid(x.id, month, true), "지급 완료로 처리하고 오늘 날짜를 기록했습니다.")}>지급 완료 처리</button></>}
                          </td>
                          <td className="r"><button type="button" className="del" onClick={() => run(() => deleteCost(x.id), "삭제했습니다.")}>삭제</button></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr><td>소계</td><td className="r num">{won(items.reduce((s, x) => s + x.amount, 0))}</td><td colSpan={3}><small className="sub">지급 완료 {won(items.filter((x) => x.payments[month]).reduce((s, x) => s + x.amount, 0))} · 미지급 {won(items.filter((x) => !x.payments[month]).reduce((s, x) => s + x.amount, 0))}</small></td></tr></tfoot>
                  </table></div>
                </div>
              );
            })}
          </div>
          <div className="box"><h2>버틀러 정산 <small className="sub">{yy}년 {Number(mm)}월 · 지급 {won(ms.filter((s) => s.paid).reduce((a, s) => a + payoutOf(s), 0))} · 미지급 {won(unpaid.reduce((a, s) => a + payoutOf(s), 0))}</small></h2>
            <div className="scroll"><table style={{ minWidth: 520 }}>
              <thead><tr><th>버틀러</th><th>참석일</th><th className="r">정산금</th><th>{Number(mm)}월 지급</th></tr></thead>
              <tbody>
                {ms.length === 0 && <tr><td colSpan={4} className="empty">이 달 참석 기록이 없습니다.</td></tr>}
                {ms.map((s) => (
                  <tr key={s.id}>
                    <td>{bName(s.butlerId)}</td>
                    <td className="num">{md(s.date)}</td>
                    <td className="r num">{won(payoutOf(s))}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {s.paid
                        ? <><span className="pill good">지급 완료</span>{" "}
                            <input className="cell" type="date" key={`${s.id}:${s.paidDate}`} defaultValue={s.paidDate} aria-label="실제 지급일" style={{ width: "auto" }}
                              onBlur={(e) => { if (e.target.value && e.target.value !== s.paidDate) run(() => setShiftPaid(s.id, true, e.target.value), "지급일을 저장했습니다."); }} />{" "}
                            <button type="button" className="del" onClick={() => run(() => setShiftPaid(s.id, false), "지급 완료를 취소했습니다.")}>취소</button></>
                        : <><input type="checkbox" aria-label={`${bName(s.butlerId)} ${md(s.date)} 선택`} checked={selShift.includes(s.id)} onChange={(e) => setSelShift((p) => (e.target.checked ? [...p, s.id] : p.filter((i) => i !== s.id)))} />{" "}<span className="pill warn">미지급</span>{" "}
                            <button type="button" className="btn" style={{ padding: "5px 10px", fontSize: 12.5 }} onClick={() => run(() => setShiftPaid(s.id, true), "지급 완료로 처리하고 오늘 날짜를 기록했습니다.")}>지급 완료 처리</button></>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
          {(() => {
            const open = costs.filter((x) => !x.payments[month] && (x.kind === "monthly" ? x.date.slice(0, 7) <= month : inMonth(x.date)));
            const ids = open.map((x) => x.id), picked = open.filter((x) => selCost.includes(x.id));
            const pickedShifts = unpaid.filter((s) => selShift.includes(s.id));
            const sum = picked.reduce((a, x) => a + x.amount, 0) + pickedShifts.reduce((a, s) => a + payoutOf(s), 0);
            const nPick = picked.length + pickedShifts.length, nAll = open.length + unpaid.length;
            return (
              <div className="box"><h2>합계로 지급 <small className="sub">{yy}년 {Number(mm)}월 미지급 {won(open.reduce((a, x) => a + x.amount, 0) + unpaid.reduce((a, s) => a + payoutOf(s), 0))} ({nAll}건, 버틀러 정산 포함)</small></h2>
                <div className="inline">
                  <button type="button" className="btn" disabled={!nAll} onClick={() => { const all = nPick === nAll; setSelCost(all ? [] : ids); setSelShift(all ? [] : unpaid.map((s) => s.id)); }}>{nPick === nAll && nAll ? "선택 해제" : "미지급 전체 선택"}</button>
                  <div className="field"><label htmlFor="payDate">실제 지급일</label><input id="payDate" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></div>
                  <div style={{ flex: 1, minWidth: 180 }}><small className="sub">선택 {nPick}건 총액</small><br /><b className="num" style={{ fontSize: 20 }}>{won(sum)}</b></div>
                  <button type="button" className="btn" disabled={!nPick || !payDate}
                    onClick={() => { if (window.confirm(`선택한 ${nPick}건, 총 ${won(sum)}을 ${payDate}에 지급한 것으로 기록할까요?`)) { run(async () => { if (picked.length) await setCostsPaid(picked.map((x) => x.id), month, payDate); if (pickedShifts.length) await setShiftsPaid(pickedShifts.map((s) => s.id), payDate); }, "지급 완료로 기록했습니다. 통장 잔액 예상에도 반영됩니다."); setSelCost([]); setSelShift([]); } }}>선택 항목 지급 완료 처리</button>
                </div>
                <p className="note">위 표에서 지급할 비용의 체크박스를 고르거나 &quot;미지급 전체 선택&quot;을 누르면 총액이 계산됩니다. 한 번에 입금한 날짜를 정해 &quot;지급 완료 처리&quot;하면 선택한 비용과 버틀러 정산에 같은 지급일이 기록되고, 통장 잔액 예상에 그 지급일 기준으로 반영됩니다.</p>
              </div>
            );
          })()}
          <div className="box"><h2>이번 달 비용 한눈에</h2>
            <div className="legend">
              <span style={{ ["--c" as string]: "var(--accent)" }}>월 비용 <b className="num">{won(monthly)}</b></span>
              <span style={{ ["--c" as string]: "var(--cash)" }}>일회성 <b className="num">{won(once)}</b></span>
              <span style={{ ["--c" as string]: "var(--good)" }}>버틀러 정산 <b className="num">{won(pay)}</b></span>
            </div>
            <p className="note">총 비용 = 월 비용 + 일회성 비용 + 버틀러 정산금. 위쪽 요약의 &quot;총 비용&quot;과 같은 값입니다.</p>
          </div>
        </section>
      )}

      {!allView && tab === "butler" && (
        <section className="panel">
          <div className="box"><h2>버틀러 리스트 <small className="sub">총 수입은 전체 기간 정산 합계</small></h2>
            <div className="scroll"><table style={{ minWidth: 820 }}>
              <thead><tr><th>이름</th><th>휴대폰</th><th>입금 계좌</th><th className="r">참석</th><th className="r">총 수입</th><th className="r">지급 완료</th><th className="r">미지급</th><th className="r">{Number(mm)}월 정산</th><th /></tr></thead>
              <tbody>
                {butlers.length === 0 && <tr><td colSpan={9} className="empty">아래에서 버틀러를 먼저 추가해 주세요.</td></tr>}
                {butlers.map((b) => {
                  const all = shifts.filter((s) => s.butlerId === b.id);
                  const total = all.reduce((a, s) => a + payoutOf(s), 0);
                  const paidSum = all.filter((s) => s.paid).reduce((a, s) => a + payoutOf(s), 0);
                  const monthSum = ms.filter((s) => s.butlerId === b.id).reduce((a, s) => a + payoutOf(s), 0);
                  const confirming = delButler === b.id;
                  return (
                    <tr key={b.id}>
                      <td><b>{b.name}</b></td>
                      <td>
                        {editPhone === b.id ? (
                          <form style={{ display: "flex", gap: 6, flexWrap: "wrap" }} onSubmit={(e) => { const f = form(e); setEditPhone(""); run(() => saveButlerPhone(b.id, String(f.get("phone"))), "휴대폰 번호를 저장했습니다."); }}>
                            <input name="phone" type="tel" defaultValue={b.phone ? formatPhone(b.phone) : ""} placeholder="010-0000-0000" aria-label="휴대폰 번호" inputMode="tel" style={{ width: 130 }} />
                            <button className="btn" type="submit">저장</button>
                            <button type="button" className="del" onClick={() => setEditPhone("")}>취소</button>
                          </form>
                        ) : (
                          <>
                            {b.phone ? <span className="num">{formatPhone(b.phone)}</span> : <small className="sub">미등록</small>}{" "}
                            <button type="button" className="del" onClick={() => setEditPhone(b.id)}>{b.phone ? "수정" : "입력"}</button>
                          </>
                        )}
                      </td>
                      <td>
                        {editAcct === b.id ? (
                          <form style={{ display: "flex", gap: 6, flexWrap: "wrap" }} onSubmit={(e) => { const f = form(e); setEditAcct(""); setShownAcct(""); setFullAcct((m) => { const n = { ...m }; delete n[b.id]; return n; }); run(() => saveButlerAccount(b.id, { bankName: String(f.get("bank")), accountNumber: String(f.get("acct")), accountHolder: String(f.get("holder")) }), "계좌를 저장했습니다."); }}>
                            <input name="bank" defaultValue={b.bankName} placeholder="은행" aria-label="은행" style={{ width: 80 }} />
                            <input name="acct" defaultValue={fullAcct[b.id] === "(확인 필요)" ? "" : fullAcct[b.id] ?? ""} placeholder="계좌번호" aria-label="계좌번호" inputMode="numeric" style={{ width: 150 }} />
                            <input name="holder" defaultValue={b.accountHolder} placeholder="예금주" aria-label="예금주" style={{ width: 80 }} />
                            <button className="btn" type="submit">저장</button>
                            <button type="button" className="del" onClick={() => setEditAcct("")}>취소</button>
                          </form>
                        ) : (
                          <>
                            {b.accountNumber ? (
                              <button
                                type="button"
                                className="num"
                                title={shownAcct === b.id ? "눌러서 가리기" : "눌러서 전체 번호 보기"}
                                style={{ background: "none", border: 0, padding: 0, font: "inherit", color: "inherit", cursor: "pointer", textAlign: "left" }}
                                onClick={async () => {
                                  if (shownAcct === b.id) return setShownAcct("");
                                  if ((await loadAcct(b.id)) !== null) setShownAcct(b.id);
                                }}
                              >
                                {[b.bankName, shownAcct === b.id ? fullAcct[b.id] ?? b.accountNumber : b.accountNumber, b.accountHolder].filter(Boolean).join(" ")}
                              </button>
                            ) : <small className="sub">미등록</small>}{" "}
                            <button type="button" className="del" onClick={async () => { if (b.accountNumber && (await loadAcct(b.id)) === null) return; setEditAcct(b.id); }}>{b.accountNumber ? "수정" : "입력"}</button>
                          </>
                        )}
                      </td>
                      <td className="r num">{all.length}회</td>
                      <td className="r num"><b>{won(total)}</b></td>
                      <td className="r num">{won(paidSum)}</td>
                      <td className="r num" style={{ color: all.length === 0 ? "var(--muted)" : total - paidSum ? "var(--accent)" : "var(--good)", fontWeight: 700 }}>{all.length === 0 ? "-" : total - paidSum ? won(total - paidSum) : "정산 완료"}</td>
                      <td className="r num">{won(monthSum)}</td>
                      <td className="r">
                        {confirming ? (
                          <>
                            <small className="sub" style={{ color: "var(--bad)" }}>참석 기록 {all.length}건도 함께 삭제됩니다</small>{" "}
                            <button type="button" className="del" style={{ color: "var(--bad)", fontWeight: 700 }} onClick={() => { setDelButler(""); run(() => deleteButler(b.id), "버틀러를 삭제했습니다."); }}>삭제 확인</button>
                            <button type="button" className="del" onClick={() => setDelButler("")}>취소</button>
                          </>
                        ) : <button type="button" className="del" onClick={() => setDelButler(b.id)}>삭제</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={3}>버틀러 총 수입</td><td className="r num">{shifts.length}회</td><td className="r num">{won(shifts.reduce((a, s) => a + payoutOf(s), 0))}</td><td className="r num">{won(shifts.filter((s) => s.paid).reduce((a, s) => a + payoutOf(s), 0))}</td><td className="r num">{won(shifts.filter((s) => !s.paid).reduce((a, s) => a + payoutOf(s), 0))}</td><td className="r num">{won(pay)}</td><td /></tr></tfoot>
            </table></div>
            <form className="form" key={butlers.length} style={{ marginTop: 14, gridTemplateColumns: "minmax(0,1fr) auto" }}
              onSubmit={(e) => { const f = form(e); run(() => addButler(String(f.get("name"))), "버틀러를 추가했습니다."); }}>
              <div className="field"><label htmlFor="bNew">버틀러 추가</label><input id="bNew" name="name" required placeholder="이름" /></div>
              <button className="btn" type="submit">추가</button>
            </form>
            <p className="note">등급은 버틀러가 아니라 <b>참석할 때마다</b> 정합니다. 건당 기본 정산금: 스태프 {won(BUTLER_GRADES.staff.pay)} · 매니저 {won(BUTLER_GRADES.manager.pay)} · 오너 {won(BUTLER_GRADES.owner.pay)}. 스페셜 차지는 오너가 기본 정산금 외에 추가로 지급하는 돈으로, 기록마다 따로 입력합니다.</p>
          </div>
          {(() => {
            // 이벤트가 예식인데 하루 동안 쓰던 이벤트 금액(122,500 · 127,500)으로 이미 지급된 오너 기록 (기본 금액보다 덜 지급)
            const rows = shifts.flatMap((s) => {
              const r = reservations.find((x) => x.id === s.rid);
              const n = bName(s.butlerId).replace(/\s/g, "");
              if (!s.paid || s.grade !== "owner" || !r || !isOwnerName(n) || !isEventWedding(r.plan, r.date)) return [];
              const target = ownerPayFor(n, true);
              return s.pay === LEGACY_EVENT_OWNER_PAY[n] ? [{ s, r, n, target }] : [];
            });
            if (!rows.length) return null;
            const diff = rows.reduce((a, x) => a + x.target - x.s.pay, 0);
            return (
              <div className="box"><h2>덜 지급된 이벤트 예식 오너 정산 <small className="sub">{rows.length}건 · 기본 금액보다 {won(diff)} 덜 지급</small></h2>
                <div className="scroll"><table style={{ minWidth: 560 }}>
                  <thead><tr><th>예식일</th><th>예약</th><th>대표</th><th className="r">지급한 금액</th><th className="r">기본 금액</th><th className="r">덜 준 금액</th><th>입금일</th></tr></thead>
                  <tbody>{rows.map(({ s, r, n, target }) => (
                    <tr key={s.id}><td className="num">{md(r.date)}</td><td>{r.couple} <small className="sub">{r.plan}</small></td><td>{n}</td><td className="r num">{won(s.pay)}</td><td className="r num">{won(target)}</td><td className="r num">{won(target - s.pay)}</td><td className="num">{s.paidDate ? md(s.paidDate) : "-"}</td></tr>
                  ))}</tbody>
                </table></div>
                <div className="inline" style={{ marginTop: 10, gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <button type="button" className="btn" onClick={() => { if (window.confirm(`${rows.length}건의 기록 금액을 기본 금액(이강 ${won(ownerPayFor("이강"))} · 최소연 ${won(ownerPayFor("최소연"))})으로 바꿀까요? 지급 완료 상태와 입금일은 그대로라서, 덜 준 ${won(diff)}은 따로 입금해 주세요.`)) run(() => alignEventOwnerPay(rows.map((x) => x.s.id)), "기본 금액으로 맞췄습니다."); }}>30만원 기준으로 맞추기</button>
                  <p className="note" style={{ margin: 0, flex: 1, minWidth: 220 }}>연말 이벤트가 예식도 오너 정산이 일반 예식과 같은 두 대표 합계 {won(300000)}로 돌아왔어요. 이미 입금한 기록이라 자동으로 바꾸지 않았어요. 맞추면 내 정산·손익 비용도 기본 금액으로 계산돼요.</p>
                </div>
              </div>
            );
          })()}
          {(() => {
            // 오너 정산 (2026-12-07 루리님 결정): 대표마다 본인이 오너로 직접 나간(배정된) 예식의 기본 정산금만 받는다.
            // 확정 예약만, 예식일이 속한 달 기준. 스태프·매니저에게 떼주기로 한 돈은 그 오너 몫에서 뺀다.
            const sM = shiftsForSettlement(shifts, reservations, month), sA = shiftsForSettlement(shifts, reservations);
            const eM = ownerEarnings(sM, bName), eA = ownerEarnings(sA, bName);
            const gM = ownerGiftsBy(sM), gA = ownerGiftsBy(sA);
            const anyGift = OWNER_NAMES.some((n) => gM[n] || gA[n]);
            return (
              <div className="box"><h2>오너 정산 <small className="sub">본인이 직접 나간 예식만</small></h2>
                <div className="scroll"><table style={{ minWidth: 520 }}>
                  <thead><tr><th>대표</th><th className="r">{Number(mm)}월</th><th className="r">전체 기간</th></tr></thead>
                  <tbody>
                    {OWNER_NAMES.map((n) => (
                      <tr key={n}><td><b>{n}</b> <small className="sub">{Number(mm)}월 {eM[n].count}건 · 전체 {eA[n].count}건</small></td><td className="r num"><b>{won(eM[n].pay)}</b></td><td className="r num"><b>{won(eA[n].pay)}</b></td></tr>
                    ))}
                    {anyGift && OWNER_NAMES.map((n) => <tr key={`g-${n}`}><td>{n} <small className="sub">떼주는 돈 뺀 실수령 (−{won(gM[n])})</small></td><td className="r num">{won(eM[n].pay - gM[n])}</td><td className="r num">{won(eA[n].pay - gA[n])}</td></tr>)}
                  </tbody>
                </table></div>
                <p className="note">대표마다 오너 등급으로 배정된(직접 나간) 예식의 기본 정산금을 더한 금액이에요. 오너 등급 기본 정산금은 이강 {won(ownerPay("이강"))}, 최소연 {won(ownerPay("최소연"))}이고, 연말 이벤트가 예식도 같습니다. 확정된 예약만 예식일이 속한 달로 세고(취소된 예약은 빠져요), 스페셜 차지는 포함하지 않습니다. 스태프·매니저에게 떼주기로 한 돈은 실수령에서 빠져요.</p>
              </div>
            );
          })()}
          <div className="box"><h2>참석·정산 기록 입력</h2>
            {butlers.length === 0 || reservations.length === 0 ? (
              <p className="empty">버틀러와 확정된 예약이 모두 있어야 기록할 수 있습니다.</p>
            ) : (
              <form className="form" key={shifts.length} onSubmit={(e) => { const f = form(e); const payText = String(f.get("pay") ?? "").trim(); const extraText = String(f.get("extra") ?? "").trim(); run(() => addShift({ butlerId: sbId, date: sDate, reservationId: sRes, grade: sgGrade, pay: payText ? toInt(payText) : null, extra: extraText ? toInt(extraText) : 0 }), "기록을 추가했습니다."); }}>
                <div className="field"><label htmlFor="sButler">버틀러</label><select id="sButler" value={sbId} onChange={(e) => { setSButler(e.target.value); setSGrade(""); }}>{butlers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
                <div className="field"><label htmlFor="sRes">참석한 예약</label>
                  <select id="sRes" value={sRes} onChange={(e) => { setSRes(e.target.value); const r = reservations.find((x) => x.id === e.target.value); if (r) setSDate(r.date); }}>
                    {reservations.map((r) => <option key={r.id} value={r.id}>{`${md(r.date)} · ${r.couple} (${r.plan})`}</option>)}
                  </select></div>
                <div className="field"><label htmlFor="sDate">참석일</label><input id="sDate" type="date" required value={sDate} onChange={(e) => setSDate(e.target.value)} /></div>
                <div className="field"><label htmlFor="sGrade">이번 참석 등급</label>
                  <select id="sGrade" value={sgGrade} onChange={(e) => setSGrade(e.target.value)}>
                    {(Object.keys(BUTLER_GRADES) as ButlerGrade[]).map((g) => <option key={g} value={g}>{BUTLER_GRADES[g].label} · {won(BUTLER_GRADES[g].pay)}</option>)}
                  </select></div>
                <div className="field"><label htmlFor="sPay">기본 정산금(원)</label><input id="sPay" name="pay" inputMode="numeric" placeholder={`${gradePay(sgGrade, bName(sbId), (() => { const r = reservations.find((x) => x.id === sRes); return !!r && isEventWedding(r.plan, r.date); })()).toLocaleString("ko-KR")} (등급 기본)`} /></div>
                <div className="field"><label htmlFor="sExtra">스페셜 차지(원)</label><input id="sExtra" name="extra" inputMode="numeric" placeholder="없으면 비워 두세요" /></div>
                <button className="btn" type="submit">기록 추가</button>
              </form>
            )}
            <p className="note">예약을 고르면 참석일이 예식일로 자동 입력됩니다. 등급은 이번 참석 기준으로 고르며, 기본 정산금을 비워 두면 그 등급의 금액이 들어갑니다. 이 건만 다르게 주려면 직접 입력하세요.</p>
          </div>
          <div className="box"><h2>참석·정산 내역 <small className="sub">{yy}년 {Number(mm)}월</small></h2>
            <div className="scroll"><table>
              <thead><tr><th>참석일</th><th>버틀러</th><th>예약</th><th>등급</th><th className="r">기본 정산금</th><th className="r">스페셜 차지</th><th>오너가 떼주는 돈</th><th className="r">합계</th><th>지급</th><th>실제 입금일</th><th /></tr></thead>
              <tbody>
                {ms.length === 0 && <tr><td colSpan={11} className="empty">이 달 기록이 없습니다.</td></tr>}
                {ms.map((s) => {
                  const r = reservations.find((x) => x.id === s.rid);
                  return (
                    <tr key={s.id}>
                      <td className="num">{md(s.date)}</td>
                      <td>{bName(s.butlerId)}</td>
                      <td>{r ? <>{r.couple} <small className="sub">{r.id}</small></> : <small className="sub">{s.rid}</small>}</td>
                      <td>
                        <select className="cell" aria-label="참석 등급" value={s.grade} style={{ width: "auto", padding: "5px 8px" }}
                          onChange={(e) => run(() => updateShiftGrade(s.id, e.target.value), "등급을 바꿨습니다. 기본 정산금도 새 등급 금액으로 맞췄습니다.")}>
                          {(Object.keys(BUTLER_GRADES) as ButlerGrade[]).map((g) => <option key={g} value={g}>{BUTLER_GRADES[g].label}</option>)}
                        </select>
                      </td>
                      <td className="r"><input className="cell num" key={`${s.id}:${s.pay}`} inputMode="numeric" defaultValue={s.pay} aria-label="기본 정산금"
                        onBlur={(e) => { const v = toInt(e.target.value); if (v !== s.pay) run(() => updateShiftPay(s.id, v)); }} /></td>
                      <td className="r"><input className="cell num" key={`${s.id}:x${s.extra}`} inputMode="numeric" defaultValue={s.extra || ""} placeholder="0" aria-label="스페셜 차지"
                        onBlur={(e) => { const v = toInt(e.target.value); if (v !== s.extra) run(() => updateShiftExtra(s.id, v)); }} /></td>
                      <td style={{ whiteSpace: "nowrap" }}>{s.grade === "owner" ? <small className="sub">-</small> : (
                        <span style={{ display: "inline-flex", gap: 4 }}>
                          <select className="cell" aria-label="떼주는 오너" value={isOwnerName(s.ownerGiftFrom) ? s.ownerGiftFrom : ""} style={{ width: "auto", padding: "5px 6px" }}
                            onChange={(e) => { if (s.ownerGift && e.target.value) run(() => updateShiftGift(s.id, s.ownerGift, e.target.value)); else if (!e.target.value && s.ownerGift) run(() => updateShiftGift(s.id, 0, "")); else setGiftFrom((g) => ({ ...g, [s.id]: e.target.value })); }}>
                            <option value="">없음</option>
                            {OWNER_NAMES.map((n) => <option key={n} value={n}>{n}</option>)}
                          </select>
                          <input className="cell num" key={`${s.id}:g${s.ownerGift}`} inputMode="numeric" defaultValue={s.ownerGift || ""} placeholder="0" aria-label="떼주는 금액" style={{ width: 84 }}
                            onBlur={(e) => { const v = toInt(e.target.value); const from = s.ownerGiftFrom || giftFrom[s.id] || ""; if (v === s.ownerGift) return; if (v > 0 && !from) { toast("떼주는 오너를 먼저 골라 주세요."); e.target.value = s.ownerGift ? String(s.ownerGift) : ""; return; } run(() => updateShiftGift(s.id, v, from), v ? "떼주는 돈을 저장했습니다." : "떼주는 돈을 지웠습니다."); }} />
                        </span>
                      )}</td>
                      <td className="r num"><b>{won(payoutOf(s))}</b></td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <span className={`pill ${s.paid ? "good" : "warn"}`}>{s.paid ? "지급 완료" : "미지급"}</span>{" "}
                        <button type="button" className="btn" style={{ padding: "5px 10px", fontSize: 12.5 }}
                          onClick={() => run(() => setShiftPaid(s.id, !s.paid), s.paid ? "지급 완료를 취소했습니다." : "지급 완료로 처리하고 오늘 날짜를 기록했습니다.")}>{s.paid ? "지급 취소" : "지급 완료 처리"}</button>
                      </td>
                      <td>{s.paid ? <input className="cell" type="date" key={`${s.id}:${s.paidDate}`} defaultValue={s.paidDate} aria-label="실제 입금일" style={{ width: "auto" }}
                        onBlur={(e) => { if (e.target.value && e.target.value !== s.paidDate) run(() => setShiftPaid(s.id, true, e.target.value), "입금일을 저장했습니다."); }} /> : <small className="sub">-</small>}</td>
                      <td className="r"><button type="button" className="del" onClick={() => run(() => deleteShift(s.id), "삭제했습니다.")}>삭제</button></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={4}>합계</td><td className="r num">{won(ms.reduce((a, s) => a + s.pay, 0))}</td><td className="r num">{won(ms.reduce((a, s) => a + s.extra, 0))}</td><td className="num">{won(ms.reduce((a, s) => a + s.ownerGift, 0))}</td><td className="r num">{won(ms.reduce((a, s) => a + payoutOf(s), 0))}</td><td colSpan={3} /></tr></tfoot>
            </table></div>
            <p className="note">버틀러에게 실제로 입금한 뒤 &quot;지급 완료 처리&quot; 버튼을 누르면 &quot;지급 완료&quot;로 바뀌고 오늘 날짜가 기록됩니다. 잘못 눌렀다면 &quot;지급 취소&quot;로 되돌릴 수 있습니다. 다른 날 입금했다면 실제 입금일 칸에서 날짜를 고치세요. 등급을 바꾸면 기본 정산금이 그 등급 금액으로 다시 맞춰지고, 기본 정산금이나 스페셜 차지를 고치면 합계가 바로 갱신됩니다.</p>
          </div>
        </section>
      )}

      {!allView && tab === "bank" && (
        <section className="panel">
          <div className="box"><h2>실제 통장 <small className="sub">팝빌 계좌조회{bank.isTest ? " · 테스트" : ""}</small></h2>
            {!bank.configured ? (
              <p className="note" style={{ marginTop: 0 }}>팝빌 환경변수(POPBILL_LINK_ID · POPBILL_SECRET_KEY · POPBILL_CORP_NUM · POPBILL_BANK_CODE · POPBILL_ACCOUNT_NUMBER)를 넣으면 사업 계좌의 잔액과 입출금 내역을 불러올 수 있어요.</p>
            ) : (
              <>
                {bank.connected && (
                  <div className="sum" style={{ marginBottom: 12 }}>
                    <div className="tile"><small>실제 잔액 {bank.isTest && <span className="pill mute">테스트</span>}</small><b className="num">{bank.balance !== null ? won(bank.balance) : "-"}</b><span>{bank.bankName} {bank.accountMasked}{bank.balanceAt ? ` · ${new Date(bank.balanceAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 기준` : ""}</span></div>
                    <div className="tile"><small>현재 예상 잔액</small><b className="num">{won(nowBalance)}</b><span>사업 시작 {md(bizStart)} 0원부터 오늘까지</span></div>
                    <div className="tile net"><small>차이 (실제 − 예상)</small><b className="num">{bankDiff !== null ? `${bankDiff >= 0 ? "+" : "−"}${won(Math.abs(bankDiff))}` : "-"}</b><span>{bankDiff === null ? "잔액을 아직 못 불러왔어요" : Math.abs(bankDiff) < 10000 ? "거의 맞아요" : "아래 내역에서 빠진 입출금을 확인하세요"}</span></div>
                  </div>
                )}
                <div className="inline">
                  <button type="button" className="btn" disabled={bankBusy} onClick={async () => { setBankBusy(true); try { toast(await syncBankNow()); router.refresh(); } catch (e) { toast(e instanceof Error ? e.message : "불러오지 못했습니다."); router.refresh(); } finally { setBankBusy(false); } }}>{bankBusy ? "불러오는 중…" : bank.connected ? "지금 불러오기" : "처음 불러오기"}</button>
                  <button type="button" className="btn ghost" onClick={async () => { const w = window.open("", "_blank"); try { const u = await bankManageLink(); if (w) w.location.href = u; else window.location.href = u; } catch (e) { w?.close(); toast(e instanceof Error ? e.message : "팝빌 화면을 열지 못했습니다."); } }}>팝빌 계좌 관리</button>
                  {!bank.connected && <p className="note" style={{ margin: 0, flex: 1, minWidth: 220 }}>{bank.bankName} {bank.accountMasked} 계좌를 팝빌에 등록하고 정액제를 신청한 뒤 [처음 불러오기]를 눌러 주세요. 최근 90일 내역을 가져와요.</p>}
                </div>
                {bank.lastError && <div className="warnbox" style={{ marginTop: 10 }}>최근 불러오기 실패: {bank.lastError}</div>}
                {bank.connected && <p className="note">매일 아침 6시 30분에 자동으로 불러오고, 마지막으로 불러온 시각은 {bank.lastSyncAt ? new Date(bank.lastSyncAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "-"}이에요. 실제 잔액은 가장 최근 거래의 거래 후 잔액이에요.{bank.isTest ? " 지금은 팝빌 테스트 환경이라 실제 통장 값이 아닐 수 있어요." : ""}</p>}
              </>
            )}
          </div>
          <div className={lowest.end < 0 ? "warnbox" : "okbox"}>
            {lowest.end < 0
              ? `${lowest.m.replace("-", "년 ")}월에 잔액이 부족해질 것으로 예상됩니다 (${won(lowest.end)}). 비용이나 버틀러 정산 시기를 확인하세요.`
              : `앞으로 잔액이 부족해지는 달은 없습니다. 가장 낮은 달은 ${lowest.m.replace("-", "년 ")}월 ${won(lowest.end)}입니다.`}
          </div>
          <div className="box"><h2>월별 통장 잔액 <small className="sub">사업 시작 {md(bizStart)} 0원부터 · 지난 달은 확정, 이번 달부터 예상</small></h2>
            <div className="scroll"><table>
              <thead><tr><th>월</th><th className="r">카드 입금</th><th className="r">현금 입금</th><th className="r">월 비용</th><th className="r">일회성 비용</th><th className="r">버틀러 정산</th><th className="r">월말 잔액</th>{bank.connected && <><th className="r">실제 월말 잔액</th><th className="r">차이</th></>}</tr></thead>
              <tbody>
                {projection.map((p) => (
                  <tr key={p.m}>
                    <td className="num">{p.m.replace("-", "년 ")}월 <span className={`pill ${p.fixed ? "good" : "mute"}`}>{p.fixed ? "확정" : p.m === todayMonth ? "이번 달" : "예상"}</span></td>
                    <td className="r num">{won(p.card)}</td><td className="r num">{won(p.cash)}</td><td className="r num">{won(p.mon)}</td><td className="r num">{won(p.one)}</td><td className="r num">{won(p.pay)}</td>
                    <td className="r num" style={{ minWidth: 150 }}>
                      <b className={p.end < 0 ? "neg" : ""}>{won(p.end)}</b>
                      <div className="meter"><i style={{ width: `${(Math.abs(p.end) / maxAbs) * 100}%`, ...(p.end < 0 ? { background: "var(--bad)" } : {}) }} /></div>
                    </td>
                    {bank.connected && (() => { const a = actualEnd(p.m); return <><td className="r num">{a === null ? "-" : won(a)}</td><td className={`r num ${a !== null && a - p.end < 0 ? "neg" : ""}`}>{a === null ? "-" : `${a - p.end >= 0 ? "+" : "−"}${won(Math.abs(a - p.end))}`}</td></>; })()}
                  </tr>
                ))}
              </tbody>
            </table></div>
            <p className="note">입금 예정은 카드결제는 결제일 + {CARD_SETTLE_BUSINESS_DAYS}영업일(주말·공휴일 제외)에 수수료를 뗀 금액이, 현금은 예식일에 들어오는 것으로 계산합니다. 아직 입력하지 않은 잔금은 &quot;총액 − 카드결제&quot;로 예상합니다. 결제 링크는 링크로 결제한 날이 결제일입니다. 비용과 버틀러 정산은 지급 완료로 기록한 건은 실제 지급일에, 아직 지급하지 않은 건은 예정일(월 비용의 시작일 일자, 일회성 비용의 날짜, 버틀러는 참석일)에 나가는 것으로 보고, 예정일이 이미 지났는데 아직 미지급인 건은 통장에서 나가지 않은 돈이라 잔액 계산에 넣지 않고, 지급 완료로 체크하면 그 지급일에 반영됩니다. 사업 첫 기록일 전날 잔액을 0원으로 두고 계산하므로 사업 시작 전부터 있던 돈이나 대표 개인 입금은 들어 있지 않습니다. 지난 달 비용·정산을 나중에 지급 완료로 기록하면 그 달 확정 잔액도 바뀝니다.</p>
          </div>
          {(() => {
            const t = taxPlan(data);
            const bal = yearNet(data, t.incomeYear).net; // 귀속 연도 예식 기준 순이익만 나눈다
            const after = bal - t.tax, sp = splitOwnerPay(Math.max(0, after));
            return (
              <div className="box"><h2>종합소득세 후 배분 <small className="sub">{t.month.slice(0, 4)}년 {Number(t.month.slice(5))}월 말 · {t.incomeYear}년 귀속 · 이강 {OWNER_SPLIT.이강} : 최소연 {OWNER_SPLIT.최소연}</small></h2>
                <div className="inline" style={{ alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
                  <div className="field"><label htmlFor="incomeTax">{t.incomeYear}년 귀속 종소세 (지방소득세 포함)</label>
                    <input id="incomeTax" key={`${t.incomeYear}-${t.entered ?? ""}`} inputMode="numeric" defaultValue={t.entered !== null ? t.entered.toLocaleString("ko-KR") : ""} placeholder={`자동 추정 ${won(t.estimate)}`}
                      onBlur={(e) => { const raw = e.target.value.trim(); const v = raw ? toInt(raw) : null; if (v !== t.entered) run(() => saveIncomeTax(t.incomeYear, v), v === null ? "입력을 지웠어요. 자동 추정으로 계산합니다." : "종소세 금액을 저장했습니다."); }} /></div>
                  <p className="note" style={{ margin: "0 0 6px", flex: 1, minWidth: 220 }}>{t.entered !== null ? "입력한 금액으로 계산해요. 칸을 비우면 자동 추정으로 돌아가요." : `입력 전이라 ${t.incomeYear}년 순이익(대표 오너 정산금은 비용에서 빼지 않음) ${won(t.taxBase)}에 기본세율과 지방소득세 10%를 매긴 대략의 금액(${won(t.estimate)})으로 계산해요. 공제·다른 소득은 반영하지 않으니 신고 금액이 나오면 입력해 주세요.`}</p>
                </div>
                <table style={{ marginTop: 8 }}><tbody>
                  <tr><td>{t.incomeYear}년 예식 기준 순이익</td><td className="r num">{won(bal)}</td></tr>
                  <tr><td>종합소득세 {t.entered !== null ? "(입력)" : "(자동 추정)"}</td><td className="r num">−{won(t.tax)}</td></tr>
                  <tr><td><b>배분할 금액</b></td><td className={`r num ${after < 0 ? "neg" : ""}`}><b>{won(after)}</b></td></tr>
                  <tr><td>이강 {OWNER_SPLIT.이강}%</td><td className="r num">{won(sp.이강)}</td></tr>
                  <tr><td>최소연 {OWNER_SPLIT.최소연}%</td><td className="r num">{won(sp.최소연)}</td></tr>
                </tbody></table>
                <p className="note">{t.incomeYear}년 1~12월 예식 수입(카드 수수료 뺀 금액 + 현금, 남은 잔금은 예상)에서 그 해 비용(월·일회성 비용, 버틀러·오너 정산)을 뺀 금액이에요. 다음 해 예식의 예약금과 비용은 들어가지 않아요. 각 대표 화면 대시보드의 &quot;내 정산&quot;에도 같은 금액이 나와요.</p>
              </div>
            );
          })()}
          <div className="box"><h2>날짜별 입금·출금 <small className="sub">예상 · 실제 통장 내역과 대조용</small></h2>
            <div className="inline">
              <div className="field"><label htmlFor="bankMonth">달 선택</label>
                <select id="bankMonth" value={dayKey} onChange={(e) => setBankMonth(e.target.value)}>
                  {keys.map((k) => <option key={k} value={k}>{k.replace("-", "년 ")}월</option>)}
                </select></div>
            </div>
            {dayRows.rows.length === 0 ? <p className="note">이 달에는 입금·출금 건이 없습니다.</p> : (
              <div className="scroll"><table>
                <thead><tr><th>날짜</th><th className="r">카드 입금</th><th className="r">현금 입금</th><th className="r">출금</th><th className="r">그날 말 잔액</th><th>내역</th></tr></thead>
                <tbody>
                  <tr><td colSpan={4} className="note">{dayKey.replace("-", "년 ")}월 시작 잔액</td><td className="r num"><b>{won(dayRows.open)}</b></td><td /></tr>
                  {dayRows.rows.map((d) => (
                    <tr key={d.date}>
                      <td className="num">{md(d.date)} ({"일월화수목금토"[new Date(`${d.date}T00:00:00Z`).getUTCDay()]})</td>
                      <td className="r num">{d.card ? won(d.card) : "-"}</td><td className="r num">{d.cash ? won(d.cash) : "-"}</td><td className="r num">{d.out ? won(d.out) : "-"}</td>
                      <td className="r num"><b className={d.bal < 0 ? "neg" : ""}>{won(d.bal)}</b></td>
                      <td>{d.es.map((e, i) => (
                        <div key={i}>{e.type === "card" ? "카드" : e.type === "cash" ? "현금" : e.type === "pay" ? "정산" : "비용"} · {e.label} {e.type === "card" || e.type === "cash" ? "+" : "−"}{won(e.amount)}{e.note ? <small className="sub"> ({e.note})</small> : null}</div>
                      ))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td>합계</td><td className="r num">{won(dayRows.rows.reduce((a, d) => a + d.card, 0))}</td><td className="r num">{won(dayRows.rows.reduce((a, d) => a + d.cash, 0))}</td><td className="r num">{won(dayRows.rows.reduce((a, d) => a + d.out, 0))}</td><td className="r num">{won(dayRows.rows[dayRows.rows.length - 1].bal)}</td><td /></tr></tfoot>
              </table></div>
            )}
            <p className="note">카드 입금은 결제일 + {CARD_SETTLE_BUSINESS_DAYS}영업일에 들어오는 수수료 차감 금액(여러 건이 같은 날이면 합산)입니다. 실제 통장에 찍힌 날짜·금액과 맞춰 보세요. 입금이 하루 늦거나 금액이 다르면 해당 건의 결제일이나 수수료율을 확인하면 됩니다.</p>
          </div>
          {bank.connected && (() => {
            const tx = bank.txns.filter((t) => t.date.startsWith(dayKey));
            const inSum = tx.filter((t) => t.inout === "in").reduce((a, t) => a + t.amount, 0), outSum = tx.filter((t) => t.inout === "out").reduce((a, t) => a + t.amount, 0);
            return (
              <div className="box"><h2>실제 입출금 내역 <small className="sub">{dayKey.replace("-", "년 ")}월 · 팝빌 · 입금 {won(inSum)} · 출금 {won(outSum)}</small></h2>
                {tx.length === 0 ? <p className="note" style={{ marginTop: 0 }}>이 달에 가져온 거래가 없습니다.</p> : (
                  <div className="scroll"><table style={{ minWidth: 560 }}>
                    <thead><tr><th>일시</th><th>적요</th><th className="r">입금</th><th className="r">출금</th><th className="r">거래 후 잔액</th></tr></thead>
                    <tbody>
                      {tx.map((t) => (
                        <tr key={t.id}>
                          <td className="num" style={{ whiteSpace: "nowrap" }}>{md(t.date)} {t.time.slice(0, 5)}</td>
                          <td>{t.content || "-"}</td>
                          <td className="r num">{t.inout === "in" ? won(t.amount) : "-"}</td>
                          <td className="r num">{t.inout === "out" ? won(t.amount) : "-"}</td>
                          <td className="r num">{won(t.afterBalance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
                <p className="note">위 "날짜별 입금·출금" 예상과 나란히 보면서 빠진 비용이나 늦게 들어온 카드 정산을 찾아보세요.</p>
              </div>
            );
          })()}
        </section>
      )}
      {!allView && tab === "recon" && (
        <section className="panel">
          <div className="box"><h2>결제 건 대사 <small className="sub">{yy}년 {Number(mm)}월 접수분</small></h2>
            <div className="inline">
              <button type="button" className="btn" disabled={reconBusy} onClick={checkRecon}>{reconBusy ? "확인하는 중…" : `${Number(mm)}월 결제 대사하기`}</button>
            </div>
            <p className="note">예약 DB의 결제 상태·금액을 포트원 결제 기록과 한 건씩 맞춰 보고, 어드민 예약과도 비교합니다. 읽기 전용이라 아무것도 바꾸지 않습니다. 결제일이 아니라 접수일 기준이며, 건수가 많으면 몇 초 걸립니다. 위쪽 월 선택(‹ ›)으로 달을 바꿉니다.</p>
            <p className="note">포트원 API는 카드 수수료와 은행 입금액을 건별로 제공하지 않아서, 수수료와 입금액 대사는 하지 않습니다. 수수료는 수입 탭의 요율로 계산합니다.</p>
          </div>
          {recon && (() => {
            const vis = recon.rows.filter((r) => !(hideTest && r.isTest));
            const hiddenTest = recon.rows.length - vis.length;
            const bad = vis.filter((r) => r.verdict === "mismatch");
            const order = { mismatch: 0, unpaid: 2, ok: 1 } as const;
            const rows = vis.slice().sort((a, b) => order[a.verdict] - order[b.verdict]);
            // 숨긴 테스트 거래를 뺀 합계를 다시 계산한다 (포트원은 취소 금액을 뺀 실제 결제액)
            const sum = {
              checked: vis.length,
              ok: vis.filter((r) => r.verdict === "ok").length,
              unpaid: vis.filter((r) => r.verdict === "unpaid").length,
              dbPaidTotal: vis.filter((r) => r.dbStatus === "paid").reduce((a, r) => a + r.dbAmount, 0),
              pgPaidTotal: vis.filter((r) => r.pgStatus === "PAID" || r.pgStatus === "PARTIAL_CANCELLED").reduce((a, r) => a + r.pgAmount - (r.pgCancelledAmount ?? 0), 0),
              adminPaidTotal: vis.filter((r) => r.dbStatus === "paid").reduce((a, r) => a + (r.adminPaid ?? 0), 0),
            };
            return (
              <>
                {reconMonth !== month && <div className="warnbox">아래 결과는 {reconMonth.replace("-", "년 ")}월 기준입니다. {Number(mm)}월은 다시 대사해 주세요.</div>}
                <div className={bad.length || recon.summary.failed ? "warnbox" : "okbox"}>
                  {bad.length
                    ? `확인이 필요한 결제가 ${bad.length}건 있습니다.`
                    : recon.summary.failed ? `${recon.summary.failed}건은 포트원 조회에 실패해 대사하지 못했습니다.` : `대사한 ${sum.checked}건 모두 일치합니다.`}
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, color: "var(--text2)", fontWeight: 600 }}>
                  <input type="checkbox" checked={hideTest} onChange={(e) => setHideTest(e.target.checked)} />
                  테스트 거래 숨기기 <span className="sub">[TEST] 이름 또는 1,000원 이하 결제{hiddenTest ? ` · 지금 ${hiddenTest}건 숨김` : ""}</span>
                </label>
                <div className="sum">
                  <div className="tile"><small>대사한 결제</small><b className="num">{sum.checked}건</b><span>일치 {sum.ok} · 미결제 {sum.unpaid}</span></div>
                  <div className="tile net"><small>확인 필요</small><b className="num">{bad.length}건</b><span>조회 실패 {recon.summary.failed}건</span></div>
                  <div className="tile"><small>포트원 결제 합계</small><b className="num">{won(sum.pgPaidTotal)}</b><span>취소 금액 제외</span></div>
                  <div className="tile"><small>예약 DB 결제 합계</small><b className="num">{won(sum.dbPaidTotal)}</b><span>어드민 기록 {won(sum.adminPaidTotal)}</span></div>
                </div>
                <div className="box"><h2>대사 결과</h2>
                  <div className="scroll"><table style={{ minWidth: 760 }}>
                    <thead><tr><th>접수일</th><th>예약번호</th><th>예약 상태</th><th className="r">예약 금액</th><th>포트원 상태</th><th className="r">포트원 금액</th><th>판정</th></tr></thead>
                    <tbody>
                      {rows.length === 0 && <tr><td colSpan={7} className="empty">이 달에 접수된 예약이 없습니다.</td></tr>}
                      {rows.map((r) => (
                        <tr key={r.bookingNo}>
                          <td className="num">{md(r.createdAt.slice(0, 10))}</td>
                          <td className="num">{r.bookingNo}</td>
                          <td>{{ pending: "결제 대기", paid: "결제 완료", failed: "결제 실패", cancelled: "취소" }[r.dbStatus] ?? r.dbStatus}</td>
                          <td className="r num">{won(r.dbAmount)}</td>
                          <td>{r.pgStatus}</td>
                          <td className="r num">{won(r.pgAmount)}</td>
                          <td>{r.verdict === "ok" ? <span className="pill good">일치</span> : r.verdict === "unpaid" ? <span className="pill mute">미결제</span> : <><span className="pill bad">확인 필요</span><br /><small className="sub" style={{ color: "var(--bad)" }}>{r.reason}</small></>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                </div>
                {recon.failed.length > 0 && (
                  <div className="box"><h2>포트원 조회에 실패한 예약</h2>
                    {recon.failed.map((f) => <p className="note" key={f.bookingNo} style={{ margin: "4px 0" }}>{f.bookingNo} · {f.message}</p>)}
                  </div>
                )}
              </>
            );
          })()}
        </section>
      )}
    </div>
  );
}

const CSS = `
.fin { --panel:#F8F6F7; --soft:#F9EFF4; --line:#ECE7E9; --ink:#1E1A1C; --text2:#6E646A; --muted:#8C8188;
  --accent:#B0567E; --accent-dark:#98416A; --rose-tile:#F7EDF2; --beige-tile:#F2F1EE; --beige-ink:#4E4A43; --blue-tile:#EDF0F4; --blue-ink:#3E4C5C;
  --good:#2B6A45; --good-bg:#E3F1E8; --warn:#8A5A00; --warn-bg:#FBEFD9; --bad:#A8416C; --card:#B0567E; --cash:#D9A441;
  display:flex; flex-direction:column; gap:18px; font-size:14px; line-height:1.6; }
.fin h1 { font-size:27px; margin:0; font-weight:800; letter-spacing:-0.7px; }
.fin .num { font-variant-numeric:tabular-nums; }
.fin .top { display:flex; flex-wrap:wrap; gap:12px; align-items:center; justify-content:space-between; }
.fin .month { display:flex; align-items:center; gap:4px; background:var(--panel); border-radius:14px; padding:4px; }
.fin .month button { width:34px; height:34px; border-radius:10px; color:var(--text2); }
.fin .month b { min-width:108px; text-align:center; font-weight:700; }
.fin button, .fin input, .fin select { font:inherit; color:inherit; }
.fin button { border:0; background:transparent; border-radius:10px; cursor:pointer; }
.fin button:hover { background:var(--soft); }
.fin button:focus-visible, .fin input:focus-visible, .fin select:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.fin .sum { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:12px; }
.fin .tile { border-radius:18px; padding:20px 22px; min-height:112px; min-width:0; background:var(--rose-tile); }
.fin .tile:nth-child(2) { background:var(--beige-tile); color:var(--beige-ink); }
.fin .tile:nth-child(4) { background:var(--blue-tile); color:var(--blue-ink); }
.fin .tile:nth-child(5) { background:var(--panel); }
.fin .tile small { font-size:13px; display:block; opacity:.8; font-weight:600; }
.fin .tile b { display:block; font-size:22px; margin-top:4px; font-weight:800; letter-spacing:-0.4px; }
.fin .tile span { font-size:12.5px; opacity:.75; }
.fin .tile.net { background:var(--accent); color:#fff; }
.fin .tile.net small, .fin .tile.net span { opacity:.88; }
.fin .tabs { display:flex; gap:6px; overflow-x:auto; }
.fin .tabs button { padding:10px 18px; border-radius:12px; font-size:14.5px; font-weight:600; color:var(--text2); white-space:nowrap; }
.fin .tabs button[aria-selected="true"] { background:var(--soft); color:var(--accent); }
.fin .panel { display:flex; flex-direction:column; gap:14px; }
.fin .box { background:var(--panel); border-radius:18px; padding:20px; min-width:0; }
.fin .box h2 { font-size:15.5px; margin:0 0 14px; font-weight:700; }
.fin .sub { color:var(--muted); font-weight:400; font-size:12.5px; }
.fin .row2 { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:14px; }
.fin .bar { display:flex; height:14px; border-radius:7px; overflow:hidden; background:var(--line); }
.fin .bar i { display:block; }
.fin .legend { display:flex; flex-wrap:wrap; gap:6px 18px; margin-top:12px; font-size:13px; color:var(--text2); }
.fin .legend b { color:var(--ink); }
.fin .legend span::before { content:""; display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:6px; background:var(--c); }
.fin .scroll { overflow-x:auto; }
.fin table { width:100%; border-collapse:collapse; font-size:13.5px; min-width:640px; }
.fin th { text-align:left; font-weight:600; color:var(--muted); padding:8px 12px; border-bottom:1px solid var(--line); white-space:nowrap; font-size:12.5px; }
.fin td { padding:11px 12px; border-bottom:1px solid var(--line); vertical-align:middle; }
.fin th.r, .fin td.r { text-align:right; }
.fin tfoot td { font-weight:800; border-bottom:0; color:var(--accent); }
.fin tfoot td:first-child { color:var(--ink); }
.fin .empty { color:var(--muted); }
.fin .pill { display:inline-block; padding:3px 11px; border-radius:99px; font-size:12px; font-weight:700; }
.fin .pill.good { background:var(--good-bg); color:var(--good); }
.fin .pill.warn { background:var(--warn-bg); color:var(--warn); }
.fin .pill.bad { background:var(--rose-tile); color:var(--bad); }
.fin .pill.mute { background:var(--panel); color:var(--muted); }
.fin .btn:disabled { opacity:.6; cursor:default; }
.fin .field { display:flex; flex-direction:column; gap:4px; min-width:0; }
.fin .field label { font-size:12.5px; color:var(--muted); font-weight:600; }
.fin .field input, .fin .field select { border:1px solid var(--line); background:#fff; border-radius:12px; padding:10px 12px; min-width:0; width:100%; }
.fin td input.cell { width:112px; text-align:right; border:1px solid var(--line); background:#fff; border-radius:10px; padding:6px 10px; }
.fin .form { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; align-items:end; }
.fin .btn { background:var(--accent); color:#fff; padding:11px 18px; font-weight:700; border-radius:12px; }
.fin .btn:hover { background:var(--accent-dark); }
.fin .del { color:var(--muted); padding:4px 8px; font-size:12.5px; }
.fin .del:hover { color:var(--bad); background:transparent; }
.fin .butlers { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:10px; }
.fin .bcard { border-radius:14px; padding:16px 18px; background:#fff; display:flex; flex-direction:column; gap:2px; }
.fin .bcard b { font-size:15.5px; }
.fin .bcard small { color:var(--muted); }
.fin .bcard .owe { margin-top:6px; font-size:18px; font-weight:800; color:var(--accent); }
.fin .bcard .owe.zero { color:var(--good); }
.fin .note { font-size:12.5px; color:var(--muted); margin:12px 0 0; }
.fin .neg { color:var(--bad) !important; }
.fin .meter { height:6px; border-radius:3px; background:var(--line); margin-top:6px; overflow:hidden; }
.fin .meter i { display:block; height:100%; background:var(--accent); border-radius:3px; }
.fin .inline { display:flex; flex-wrap:wrap; gap:12px; align-items:end; }
.fin .inline .field { width:170px; }
.fin .warnbox { background:var(--warn-bg); color:var(--warn); border-radius:12px; padding:10px 14px; font-weight:600; font-size:13.5px; }
.fin .okbox { background:var(--good-bg); color:var(--good); border-radius:12px; padding:10px 14px; font-weight:600; font-size:13.5px; }
.fin .rcp-field { grid-column:1 / -1; }
.fin .rcp { display:flex; flex-direction:column; gap:8px; }
.fin .rcp-attach { position:relative; align-self:flex-start; }
.fin .rcp-menu { position:absolute; left:0; top:calc(100% + 6px); z-index:20; background:#fff; border:1px solid var(--line); border-radius:14px; box-shadow:0 8px 24px rgba(30,20,26,.14); padding:6px; display:flex; flex-direction:column; min-width:200px; }
.fin .rcp-menu button { text-align:left; padding:12px 14px; font-size:14.5px; font-weight:600; border-radius:10px; white-space:nowrap; }
.fin .btn.ghost { background:#fff; color:var(--accent); border:1px solid var(--line); padding:10px 14px; }
.fin .btn.ghost:hover { background:var(--soft); }
.fin .rcp-list, .fin .rcp-files { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; }
.fin .rcp-list li, .fin .rcp-files li { display:flex; align-items:center; gap:10px; background:#fff; border-radius:12px; padding:6px 8px; min-width:0; }
.fin .rcp-list img, .fin .rcp-thumb img { width:44px; height:44px; object-fit:cover; border-radius:8px; display:block; }
.fin .rcp-files .rcp-thumb img { width:64px; height:64px; }
.fin .rcp-doc { width:44px; height:44px; border-radius:8px; background:var(--soft); color:var(--accent); font-weight:800; font-size:12px; display:flex; align-items:center; justify-content:center; flex:none; }
.fin .rcp-files .rcp-doc { width:64px; height:64px; }
.fin .rcp-thumb { flex:none; }
.fin .rcp-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:13px; }
.fin .rcp-name a { color:var(--ink); }
.fin .rcp-count { white-space:nowrap; font-size:12px; font-weight:700; color:var(--accent); background:var(--soft); border-radius:99px; padding:4px 11px; }
.fin .rcp-count.none { color:var(--warn); background:var(--warn-bg); }
.fin .rcp-overlay { position:fixed; inset:0; z-index:60; background:rgba(30,20,26,.5); display:flex; align-items:center; justify-content:center; padding:16px; }
.fin .rcp-sheet { width:100%; max-width:520px; max-height:calc(100dvh - 32px); overflow:auto; background:var(--panel); border-radius:20px; padding:clamp(16px,4vw,24px); box-sizing:border-box; white-space:normal; }
.fin .rcp-head { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:10px; }
.fin .rcp-head h2 { margin:0; }
.fin .rcp-add { display:flex; flex-direction:column; gap:8px; margin-top:14px; padding-top:14px; border-top:1px solid var(--line); }
.fin .rcp-add .rcp-go { align-self:flex-start; }
@media (max-width:699px) { .fin .rcp-overlay { align-items:flex-end; padding:0; } .fin .rcp-sheet { max-width:none; border-radius:20px 20px 0 0; max-height:88dvh; } }
@media (max-width:760px) { .fin .row2 { grid-template-columns:minmax(0,1fr); } }
`;
