// 팝빌 계좌조회(EasyFinBank): 사업 계좌(기업은행)의 거래내역·잔액을 가져와 손익관리 "통장 잔액"에서 예상 잔액과 비교한다.
// 환경변수: POPBILL_LINK_ID, POPBILL_SECRET_KEY, POPBILL_CORP_NUM(팝빌 가입 사업자번호 10자리),
//           POPBILL_BANK_CODE(기관코드, 기업은행 0003), POPBILL_ACCOUNT_NUMBER(숫자만), POPBILL_IS_TEST(테스트 환경이면 true)
// 계좌는 팝빌에 등록(은행 빠른조회 아이디·비밀번호)하고 정액제를 신청해 둬야 한다. [팝빌 계좌 관리] 버튼이 팝빌 계좌 관리 화면을 연다.
// 흐름: 수집 요청(requestJob, 최대 90일) → 완료까지 상태 확인(getJobState) → 거래내역 받기(search). 잔액은 가장 최근 거래의 거래 후 잔액.
import { prisma } from "@/lib/prisma";
import { ensureFinanceTables } from "@/lib/finance";

const LINK_ID = "main";

const BANK_NAMES: Record<string, string> = {
  "0002": "산업은행", "0003": "기업은행", "0004": "국민은행", "0007": "수협", "0011": "농협", "0020": "우리은행", "0023": "SC제일은행",
  "0027": "씨티은행", "0031": "대구은행", "0032": "부산은행", "0034": "광주은행", "0035": "제주은행", "0037": "전북은행", "0039": "경남은행",
  "0045": "새마을금고", "0048": "신협", "0071": "우체국", "0081": "하나은행", "0088": "신한은행", "0089": "케이뱅크", "0090": "카카오뱅크", "0092": "토스뱅크",
};

export function popbillConfig() {
  const strip = (v: string | undefined) => (v || "").replace(/\s+/g, "");
  const linkId = strip(process.env.POPBILL_LINK_ID);
  const secretKey = strip(process.env.POPBILL_SECRET_KEY);
  const corpNum = strip(process.env.POPBILL_CORP_NUM).replace(/-/g, "");
  const bankCode = strip(process.env.POPBILL_BANK_CODE);
  const accountNumber = strip(process.env.POPBILL_ACCOUNT_NUMBER).replace(/-/g, "");
  const isTest = /^(1|true|y|yes)$/i.test(strip(process.env.POPBILL_IS_TEST));
  if (!linkId || !secretKey || !/^\d{10}$/.test(corpNum) || !/^\d{4}$/.test(bankCode) || !/^\d{6,20}$/.test(accountNumber)) return null;
  return { linkId, secretKey, corpNum, bankCode, accountNumber, isTest, key: `${bankCode}-${accountNumber}` };
}
type Cfg = NonNullable<ReturnType<typeof popbillConfig>>;

const mask = (n: string) => (n.length > 6 ? `${n.slice(0, 3)}${"*".repeat(n.length - 6)}${n.slice(-3)}` : n);

/* ---------- 팝빌 SDK (콜백 방식) → Promise ---------- */
interface PopbillError { code?: number; message?: string }
type Svc = Record<string, (...a: unknown[]) => void>;
let svcCache: { sig: string; svc: Svc } | null = null;
function service(cfg: Cfg): Svc {
  const sig = `${cfg.linkId}|${cfg.isTest}`;
  if (!svcCache || svcCache.sig !== sig) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const EasyFinBankService = require("popbill/lib/EasyFinBankService");
    svcCache = { sig, svc: new EasyFinBankService({ LinkID: cfg.linkId, SecretKey: cfg.secretKey, IsTest: cfg.isTest, IPRestrictOnOff: true, UseStaticIP: false, UseLocalTimeYN: true, defaultErrorHandler: () => {} }) };
  }
  return svcCache.svc;
}
function call<T>(cfg: Cfg, method: string, ...args: unknown[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    service(cfg)[method](...args, (r: T) => resolve(r), (e: PopbillError) => reject(new Error(`팝빌 오류${e?.code ? ` ${e.code}` : ""}: ${e?.message ?? "알 수 없는 오류"}`)));
  });
}

const kstNow = () => new Date(Date.now() + 9 * 3600 * 1000);
const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
const num = (v: unknown) => Math.round(Number(String(v ?? "0").replace(/[^0-9.-]/g, "")) || 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 팝빌 계좌 관리 화면 주소(30초 유효). 계좌 등록·빠른조회 비밀번호 변경·정액제 신청을 여기서 한다. */
export async function bankManageUrl(): Promise<string> {
  const cfg = popbillConfig();
  if (!cfg) throw new Error("팝빌 환경변수가 설정되지 않았습니다.");
  return call<string>(cfg, "getBankAccountMgtURL", cfg.corpNum, "");
}

interface PbTxn { tid?: string; trdate?: string; trdt?: string; accIn?: string; accOut?: string; balance?: string; remark1?: string; remark2?: string; remark3?: string; remark4?: string }

/** 한 기간(최대 90일)을 수집하고 거래를 모두 받는다. */
async function collect(cfg: Cfg, from: string, to: string, deadline: number): Promise<PbTxn[]> {
  const jobId = await call<string>(cfg, "requestJob", cfg.corpNum, cfg.bankCode, cfg.accountNumber, from, to, "");
  for (;;) {
    const st = await call<{ jobState?: number | string; errorCode?: number | string; errorReason?: string }>(cfg, "getJobState", cfg.corpNum, jobId, "");
    if (String(st.jobState) === "3") {
      if (String(st.errorCode) !== "1") throw new Error(`계좌 수집 실패: ${st.errorReason || st.errorCode}`);
      break;
    }
    if (Date.now() > deadline) throw new Error("팝빌 수집이 오래 걸리고 있어요. 잠시 후 [지금 불러오기]를 다시 눌러 주세요.");
    await sleep(1500);
  }
  const out: PbTxn[] = [];
  for (let page = 1; page <= 50; page++) {
    const r = await call<{ list?: PbTxn[]; pageCount?: number }>(cfg, "search", cfg.corpNum, jobId, ["I", "O"], "", page, 1000, "A", "");
    out.push(...(r.list ?? []));
    if (!r.pageCount || page >= r.pageCount) break;
  }
  return out;
}

/**
 * 거래내역과 잔액을 가져와 저장한다. 마지막으로 받은 날의 3일 전부터(처음이면 89일 전부터) 오늘까지.
 * 다른 계좌(예전 오픈뱅킹 테스트 계좌 등)에서 받은 내역은 지운다.
 */
export async function syncBank(): Promise<{ ok: boolean; message: string; added: number }> {
  const cfg = popbillConfig();
  if (!cfg) return { ok: false, message: "팝빌 환경변수가 설정되지 않았습니다.", added: 0 };
  await ensureFinanceTables();
  const base = { userSeqNo: "", accessToken: "", refreshToken: "", expiresAt: new Date("2099-12-31T00:00:00Z"), accounts: "[]", fintechUseNum: cfg.key, bankName: BANK_NAMES[cfg.bankCode] ?? cfg.bankCode, accountMasked: mask(cfg.accountNumber), isTest: cfg.isTest };
  const link = await prisma.bankLink.findUnique({ where: { id: LINK_ID } });
  if (!link || link.fintechUseNum !== cfg.key) {
    await prisma.bankTxn.deleteMany({ where: { fintechUseNum: { not: cfg.key } } });
    await prisma.bankLink.upsert({ where: { id: LINK_ID }, create: { id: LINK_ID, ...base }, update: { ...base, balance: null, balanceAt: null, lastError: "" } });
  }
  try {
    const deadline = Date.now() + 45_000;
    const last = await prisma.bankTxn.findFirst({ where: { fintechUseNum: cfg.key }, orderBy: { date: "desc" }, select: { date: true } });
    const now = kstNow();
    const from = last ? new Date(`${last.date}T00:00:00Z`) : new Date(now.getTime() - 89 * 86400 * 1000);
    if (last) from.setUTCDate(from.getUTCDate() - 3);
    const minFrom = new Date(now.getTime() - 89 * 86400 * 1000); // 팝빌은 한 번에 90일까지
    const list = await collect(cfg, ymd(from < minFrom ? minFrom : from), ymd(now), deadline);
    const rows = list.flatMap((t) => {
      const dt = String(t.trdt ?? "");
      const d = String(t.trdate ?? dt.slice(0, 8));
      if (!/^\d{8}$/.test(d) || !t.tid) return [];
      const inAmt = num(t.accIn), outAmt = num(t.accOut);
      return [{
        id: String(t.tid).slice(0, 64),
        fintechUseNum: cfg.key,
        date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`,
        time: /^\d{14}$/.test(dt) ? `${dt.slice(8, 10)}:${dt.slice(10, 12)}:${dt.slice(12, 14)}` : "",
        inout: inAmt > 0 ? "in" : "out",
        amount: inAmt > 0 ? inAmt : outAmt,
        afterBalance: num(t.balance),
        content: [t.remark1, t.remark2].filter(Boolean).join(" ").slice(0, 80),
        tranType: String(t.remark3 ?? "").slice(0, 40),
      }];
    });
    const added = rows.length ? (await prisma.bankTxn.createMany({ data: rows, skipDuplicates: true })).count : 0;
    // 팝빌은 오래된 순(A)으로 주므로 이번 수집의 마지막 건이 가장 최근 잔액. 이번 기간에 거래가 없으면 저장된 마지막 거래의 잔액
    const latest = rows.length ? rows[rows.length - 1] : await prisma.bankTxn.findFirst({ where: { fintechUseNum: cfg.key }, orderBy: [{ date: "desc" }, { time: "desc" }] });
    await prisma.bankLink.update({ where: { id: LINK_ID }, data: { balance: latest ? latest.afterBalance : null, balanceAt: new Date(), lastSyncAt: new Date(), lastError: "" } });
    return { ok: true, message: `잔액과 내역을 불러왔습니다. 새 거래 ${added}건.`, added };
  } catch (e) {
    const message = e instanceof Error ? e.message : "계좌를 불러오지 못했습니다.";
    await prisma.bankLink.update({ where: { id: LINK_ID }, data: { lastError: message.slice(0, 300), lastSyncAt: new Date() } }).catch(() => {});
    return { ok: false, message, added: 0 };
  }
}

export interface BankView {
  configured: boolean;
  isTest: boolean;
  connected: boolean;
  bankName: string;
  accountMasked: string;
  balance: number | null;
  balanceAt: string | null;
  lastSyncAt: string | null;
  lastError: string;
  txns: { id: string; date: string; time: string; inout: "in" | "out"; amount: number; afterBalance: number; content: string }[];
}

/** 손익관리 화면용. 테이블은 loadFinanceData 가 이미 만들어 둔 뒤 부른다. */
export async function loadBankView(): Promise<BankView> {
  const cfg = popbillConfig();
  const link = await prisma.bankLink.findUnique({ where: { id: LINK_ID } });
  const current = !!cfg && !!link && link.fintechUseNum === cfg.key;
  const txns = current ? await prisma.bankTxn.findMany({ where: { fintechUseNum: cfg!.key }, orderBy: [{ date: "asc" }, { time: "asc" }] }) : [];
  return {
    configured: !!cfg,
    isTest: cfg?.isTest ?? false,
    connected: current,
    bankName: cfg ? BANK_NAMES[cfg.bankCode] ?? cfg.bankCode : "",
    accountMasked: cfg ? mask(cfg.accountNumber) : "",
    balance: current ? link!.balance : null,
    balanceAt: current ? link!.balanceAt?.toISOString() ?? null : null,
    lastSyncAt: current ? link!.lastSyncAt?.toISOString() ?? null : null,
    lastError: current ? link!.lastError : "",
    txns: txns.map((t) => ({ id: t.id, date: t.date, time: t.time, inout: t.inout === "in" ? "in" : "out", amount: t.amount, afterBalance: t.afterBalance, content: t.content })),
  };
}
