// 금융결제원 오픈뱅킹 API: 사업 계좌(개인사업자, 대표 명의)의 잔액·거래내역을 가져와 손익관리 "통장 잔액"에서 예상 잔액과 비교한다.
// 환경변수: OPENBANKING_CLIENT_ID, OPENBANKING_CLIENT_SECRET, OPENBANKING_ORG_CODE(이용기관코드 M+9자리),
//           OPENBANKING_API_URL(테스트 https://testapi.openbanking.or.kr / 운영 https://openapi.openbanking.or.kr),
//           OPENBANKING_REDIRECT_URI(선택, 기본 {ADMIN_URL}/api/openbanking/callback — 개발자 사이트에 등록한 Callback URL과 같아야 한다)
// 조회만 쓴다(scope "login inquiry"). 토큰은 NEXTAUTH_SECRET 로 AES-GCM 암호화해 BankLink 에 저장한다.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { ensureFinanceTables } from "@/lib/finance";

const LINK_ID = "main";
const SCOPE = "login inquiry";

export interface BankAccount {
  fintechUseNum: string;
  bankName: string;
  accountMasked: string;
  alias: string;
}

export function openbankingConfig() {
  const clientId = process.env.OPENBANKING_CLIENT_ID || "";
  const clientSecret = process.env.OPENBANKING_CLIENT_SECRET || "";
  const orgCode = (process.env.OPENBANKING_ORG_CODE || "").trim();
  const apiUrl = (process.env.OPENBANKING_API_URL || "https://testapi.openbanking.or.kr").replace(/\/$/, "");
  const admin = (process.env.ADMIN_URL || "https://admin.weddingbutler.co.kr").replace(/\/$/, "");
  const redirectUri = process.env.OPENBANKING_REDIRECT_URI || `${admin}/api/openbanking/callback`;
  if (!clientId || !clientSecret || !/^M\d{9}$/.test(orgCode)) return null;
  return { clientId, clientSecret, orgCode, apiUrl, redirectUri, isTest: apiUrl.includes("testapi") };
}

/* ---------- 토큰 암호화 ---------- */
function key() {
  return createHash("sha256").update(`${process.env.NEXTAUTH_SECRET || ""}:openbanking`).digest();
}
function seal(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64")}.${c.getAuthTag().toString("base64")}.${enc.toString("base64")}`;
}
function open(sealed: string) {
  const [v, iv, tag, enc] = sealed.split(".");
  if (v !== "v1") throw new Error("토큰 형식이 올바르지 않습니다.");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64")), d.final()]).toString("utf8");
}

/* ---------- 공통 ---------- */
const kstNow = () => new Date(Date.now() + 9 * 3600 * 1000);
/** 거래 시각 YYYYMMDDhhmmss (한국시간) */
const tranDtime = () => kstNow().toISOString().replace(/[-:T]/g, "").slice(0, 14);
const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
/** 은행거래고유번호: 이용기관코드(10) + "U" + 9자리(하루 안에서 겹치지 않게) */
function bankTranId(orgCode: string) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const b = randomBytes(9);
  return `${orgCode}U${Array.from(b, (x) => chars[x % chars.length]).join("")}`;
}

async function obFetch(path: string, init: RequestInit & { token?: string } = {}) {
  const cfg = openbankingConfig();
  if (!cfg) throw new Error("오픈뱅킹 환경변수가 설정되지 않았습니다.");
  const res = await fetch(`${cfg.apiUrl}${path}`, {
    ...init,
    cache: "no-store",
    headers: { ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...init.headers },
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text); } catch { /* HTML 오류 페이지 등 */ }
  if (!res.ok) throw new Error(`오픈뱅킹 요청 실패 (${res.status}) ${String(data.rsp_message ?? data.error_description ?? text).slice(0, 160)}`);
  // 토큰 발급 응답에는 rsp_code 가 없다. API 응답은 A0000 이 성공
  if (data.rsp_code !== undefined && data.rsp_code !== "A0000") throw new Error(`오픈뱅킹 오류 ${data.rsp_code}: ${String(data.rsp_message ?? "").slice(0, 160)}`);
  return data;
}

async function tokenRequest(params: Record<string, string>) {
  const cfg = openbankingConfig()!;
  const body = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...params });
  const data = await obFetch("/oauth/2.0/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
    body: body.toString(),
  });
  if (!data.access_token) throw new Error(`토큰을 받지 못했습니다. ${String(data.rsp_message ?? "")}`);
  return {
    accessToken: String(data.access_token),
    refreshToken: String(data.refresh_token ?? ""),
    userSeqNo: String(data.user_seq_no ?? ""),
    expiresAt: new Date(Date.now() + (Number(data.expires_in) || 90 * 86400) * 1000),
  };
}

/** 사용자 인증 화면 주소 (계좌 주인이 금융결제원 화면에서 조회 동의) */
export function authorizeUrl(state: string) {
  const cfg = openbankingConfig();
  if (!cfg) throw new Error("오픈뱅킹 환경변수가 설정되지 않았습니다.");
  const q = new URLSearchParams({ response_type: "code", client_id: cfg.clientId, redirect_uri: cfg.redirectUri, scope: SCOPE, state, auth_type: "0" });
  return `${cfg.apiUrl}/oauth/2.0/authorize?${q.toString()}`;
}

async function listAccounts(token: string, userSeqNo: string): Promise<BankAccount[]> {
  const data = await obFetch(`/v2.0/user/me?user_seq_no=${encodeURIComponent(userSeqNo)}`, { token });
  const list = Array.isArray(data.res_list) ? (data.res_list as Record<string, unknown>[]) : [];
  return list.map((a) => ({
    fintechUseNum: String(a.fintech_use_num ?? ""),
    bankName: String(a.bank_name ?? ""),
    accountMasked: String(a.account_num_masked ?? ""),
    alias: String(a.account_alias ?? ""),
  })).filter((a) => a.fintechUseNum);
}

/** 인증 코드로 토큰을 받고 계좌 목록을 저장한다. 계좌가 하나뿐이거나 기존에 고른 계좌가 있으면 그대로 쓴다. */
export async function completeAuthorization(code: string) {
  const cfg = openbankingConfig();
  if (!cfg) throw new Error("오픈뱅킹 환경변수가 설정되지 않았습니다.");
  await ensureFinanceTables();
  const t = await tokenRequest({ code, redirect_uri: cfg.redirectUri, grant_type: "authorization_code" });
  const accounts = await listAccounts(t.accessToken, t.userSeqNo);
  const prev = await prisma.bankLink.findUnique({ where: { id: LINK_ID } });
  const pick = accounts.find((a) => a.fintechUseNum === prev?.fintechUseNum) ?? accounts[0];
  const data = {
    accessToken: seal(t.accessToken),
    refreshToken: seal(t.refreshToken),
    userSeqNo: t.userSeqNo,
    expiresAt: t.expiresAt,
    accounts: JSON.stringify(accounts),
    fintechUseNum: pick?.fintechUseNum ?? "",
    bankName: pick?.bankName ?? "",
    accountMasked: pick?.accountMasked ?? "",
    isTest: cfg.isTest,
    lastError: "",
  };
  await prisma.bankLink.upsert({ where: { id: LINK_ID }, create: { id: LINK_ID, ...data }, update: data });
}

export async function selectAccount(fintechUseNum: string) {
  const link = await prisma.bankLink.findUnique({ where: { id: LINK_ID } });
  if (!link) throw new Error("연결된 계좌가 없습니다.");
  const acc = parseAccounts(link.accounts).find((a) => a.fintechUseNum === fintechUseNum);
  if (!acc) throw new Error("계좌를 찾을 수 없습니다.");
  await prisma.bankLink.update({ where: { id: LINK_ID }, data: { fintechUseNum: acc.fintechUseNum, bankName: acc.bankName, accountMasked: acc.accountMasked, balance: null, balanceAt: null } });
}

export async function disconnect() {
  await prisma.bankLink.deleteMany({ where: { id: LINK_ID } });
}

export function parseAccounts(raw: string): BankAccount[] {
  try {
    const a = JSON.parse(raw);
    return Array.isArray(a) ? a.filter((x) => x && typeof x.fintechUseNum === "string") : [];
  } catch {
    return [];
  }
}

/** 거래 한 건의 고유 id: 계좌·일시·입출금·금액·거래 후 잔액 */
function txnId(fin: string, t: { date: string; time: string; inout: string; amount: number; afterBalance: number }) {
  return createHash("sha1").update([fin, t.date, t.time, t.inout, t.amount, t.afterBalance].join("|")).digest("hex").slice(0, 32);
}
const num = (v: unknown) => Math.round(Number(String(v ?? "0").replace(/[^0-9.-]/g, "")) || 0);
const dash = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d);

/**
 * 잔액과 거래내역을 가져와 저장한다. 토큰 만료 10일 전부터는 먼저 갱신을 시도한다.
 * 거래내역은 마지막으로 받은 날의 3일 전부터(처음이면 1년 전부터) 오늘까지. DB 쿼리는 몇 번만 쓴다.
 */
export async function syncBank(): Promise<{ ok: boolean; message: string; added: number }> {
  const cfg = openbankingConfig();
  if (!cfg) return { ok: false, message: "오픈뱅킹 환경변수가 설정되지 않았습니다.", added: 0 };
  await ensureFinanceTables();
  const link = await prisma.bankLink.findUnique({ where: { id: LINK_ID } });
  if (!link) return { ok: false, message: "연결된 계좌가 없습니다. [계좌 연결]을 먼저 해 주세요.", added: 0 };
  if (!link.fintechUseNum) return { ok: false, message: "조회할 계좌를 골라 주세요.", added: 0 };
  try {
    let token = open(link.accessToken);
    if (link.expiresAt.getTime() - Date.now() < 10 * 86400 * 1000) {
      try {
        const t = await tokenRequest({ refresh_token: open(link.refreshToken), scope: SCOPE, grant_type: "refresh_token" });
        token = t.accessToken;
        await prisma.bankLink.update({ where: { id: LINK_ID }, data: { accessToken: seal(t.accessToken), refreshToken: seal(t.refreshToken || open(link.refreshToken)), expiresAt: t.expiresAt } });
      } catch (e) {
        if (link.expiresAt.getTime() < Date.now()) throw new Error(`계좌 조회 동의가 만료됐습니다. [다시 연결]을 눌러 주세요. (${e instanceof Error ? e.message : ""})`);
      }
    }
    const fin = link.fintechUseNum;
    const bal = await obFetch(`/v2.0/account/balance/fin_num?${new URLSearchParams({ bank_tran_id: bankTranId(cfg.orgCode), fintech_use_num: fin, tran_dtime: tranDtime() })}`, { token });
    const balance = num(bal.balance_amt);

    const last = await prisma.bankTxn.findFirst({ where: { fintechUseNum: fin }, orderBy: { date: "desc" }, select: { date: true } });
    const now = kstNow();
    const from = last ? new Date(`${last.date}T00:00:00Z`) : new Date(now.getTime() - 365 * 86400 * 1000);
    if (last) from.setUTCDate(from.getUTCDate() - 3);
    const rows: { id: string; fintechUseNum: string; date: string; time: string; inout: string; amount: number; afterBalance: number; content: string; tranType: string }[] = [];
    let trace = "";
    for (let page = 0; page < 30; page++) {
      const q = new URLSearchParams({
        bank_tran_id: bankTranId(cfg.orgCode), fintech_use_num: fin, inquiry_type: "A", inquiry_base: "D",
        from_date: ymd(from), to_date: ymd(now), sort_order: "A", tran_dtime: tranDtime(),
      });
      if (trace) q.set("befor_inquiry_trace_info", trace);
      const data = await obFetch(`/v2.0/account/transaction_list/fin_num?${q}`, { token });
      const list = Array.isArray(data.res_list) ? (data.res_list as Record<string, unknown>[]) : [];
      for (const r of list) {
        const t = {
          date: dash(String(r.tran_date ?? "")),
          time: String(r.tran_time ?? "").replace(/(\d{2})(\d{2})(\d{2})/, "$1:$2:$3"),
          inout: String(r.inout_type ?? "").includes("입") ? "in" : "out",
          amount: num(r.tran_amt),
          afterBalance: num(r.after_balance_amt),
        };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date)) continue;
        rows.push({ id: txnId(fin, t), fintechUseNum: fin, ...t, content: String(r.print_content ?? "").slice(0, 80), tranType: String(r.tran_type ?? "").slice(0, 40) });
      }
      if (data.next_page_yn !== "Y" || !data.befor_inquiry_trace_info) break;
      trace = String(data.befor_inquiry_trace_info);
    }
    const added = rows.length ? (await prisma.bankTxn.createMany({ data: rows, skipDuplicates: true })).count : 0;
    await prisma.bankLink.update({ where: { id: LINK_ID }, data: { balance, balanceAt: new Date(), lastSyncAt: new Date(), lastError: "" } });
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
  accounts: BankAccount[];
  fintechUseNum: string;
  balance: number | null;
  balanceAt: string | null;
  lastSyncAt: string | null;
  lastError: string;
  expiresAt: string | null;
  txns: { id: string; date: string; time: string; inout: "in" | "out"; amount: number; afterBalance: number; content: string }[];
}

/** 손익관리 화면용. 테이블은 loadFinanceData 가 이미 만들어 둔 뒤 부른다. */
export async function loadBankView(): Promise<BankView> {
  const cfg = openbankingConfig();
  const link = await prisma.bankLink.findUnique({ where: { id: LINK_ID } });
  const txns = link?.fintechUseNum
    ? await prisma.bankTxn.findMany({ where: { fintechUseNum: link.fintechUseNum }, orderBy: [{ date: "asc" }, { time: "asc" }] })
    : [];
  return {
    configured: !!cfg,
    isTest: link ? link.isTest : !!cfg?.isTest,
    connected: !!link,
    bankName: link?.bankName ?? "",
    accountMasked: link?.accountMasked ?? "",
    accounts: link ? parseAccounts(link.accounts) : [],
    fintechUseNum: link?.fintechUseNum ?? "",
    balance: link?.balance ?? null,
    balanceAt: link?.balanceAt?.toISOString() ?? null,
    lastSyncAt: link?.lastSyncAt?.toISOString() ?? null,
    lastError: link?.lastError ?? "",
    expiresAt: link?.expiresAt.toISOString() ?? null,
    txns: txns.map((t) => ({ id: t.id, date: t.date, time: t.time, inout: t.inout === "in" ? "in" : "out", amount: t.amount, afterBalance: t.afterBalance, content: t.content })),
  };
}
