import { searchAdConfig, searchAdGet } from "@/lib/naverSearchAd";
import { googleAdsConfigured, googleAdsConfigProblem, googleAdsCampaignStatus } from "@/lib/googleAds";

// 광고 매체별 활성 상태. 유입·검색 화면의 "광고 상태" 카드와 광고 꺼짐 확인 크론(/api/cron/ad-status)이 쓴다.
// DB는 쓰지 않고 각 매체 API만 부른다. 키(Vercel 환경변수)가 없는 매체는 "미연결"로 둔다.
//   네이버 검색광고: NAVER_SEARCHAD_CUSTOMER_ID / NAVER_SEARCHAD_API_KEY / NAVER_SEARCHAD_SECRET (키워드 검색량과 같은 키)
//   구글 검색광고:  Google 광고 성과 카드와 같은 설정(src/lib/googleAds.ts)
//   인스타(메타):   META_ADS_ACCESS_TOKEN(시스템 사용자 토큰) / META_AD_ACCOUNT_ID (+ 버전 고정은 META_GRAPH_VERSION)
//   당근:          DAANGN_ADS_API_KEY / DAANGN_ADS_ADVERTISER_ID (광고 OpenAPI)

export type AdChannelKey = "naver" | "google" | "meta" | "daangn";
export type AdState = "on" | "off" | "unconfigured" | "pending" | "error";

export interface AdCampaign {
  id: string;
  name: string;
  on: boolean;
  /** 사람이 읽는 상태. 예: "노출 중", "일시중지", "예산 소진" */
  status: string;
}

export interface AdChannelStatus {
  key: AdChannelKey;
  label: string;
  state: AdState;
  /** 한 줄 요약. 예: "캠페인 2개 중 1개 노출 중", "비즈머니 0원" */
  summary: string;
  campaigns: AdCampaign[];
  /** 매체 전체를 멈추게 하는 이유(계정 정지·잔액 0원 등). 없으면 null */
  accountProblem: string | null;
  /** 참고 정보. 예: "비즈머니 125,000원" */
  extra?: string;
  error?: string;
}

export const AD_CHANNELS: { key: AdChannelKey; label: string }[] = [
  { key: "naver", label: "네이버 검색광고" },
  { key: "google", label: "구글 검색광고" },
  { key: "meta", label: "인스타(메타)" },
  { key: "daangn", label: "당근" },
];

const env = (k: string) => (process.env[k] || "").trim();
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

function finish(key: AdChannelKey, campaigns: AdCampaign[], accountProblem: string | null, extra?: string): AdChannelStatus {
  const label = AD_CHANNELS.find((c) => c.key === key)!.label;
  const onCount = campaigns.filter((c) => c.on).length;
  const state: AdState = !accountProblem && onCount > 0 ? "on" : "off";
  const summary = accountProblem
    ? accountProblem
    : campaigns.length === 0
      ? "캠페인 없음"
      : onCount === 0
        ? campaigns.every((c) => c.status.includes("예산 소진"))
          ? "예산 소진으로 광고 멈춤"
          : `캠페인 ${campaigns.length}개 모두 꺼짐`
        : `캠페인 ${campaigns.length}개 중 ${onCount}개 노출 중`;
  return { key, label, state, summary, campaigns, accountProblem, extra };
}

function empty(key: AdChannelKey, state: AdState, summary: string, error?: string): AdChannelStatus {
  const label = AD_CHANNELS.find((c) => c.key === key)!.label;
  return { key, label, state, summary, campaigns: [], accountProblem: null, error };
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

// ───────── 네이버 검색광고 ─────────

const NAVER_REASON: Record<string, string> = {
  ELIGIBLE: "노출 중",
  CAMPAIGN_PAUSED: "일시중지",
  CAMPAIGN_DELETED: "삭제됨",
  CAMPAIGN_LIMITED_BY_BUDGET: "하루 예산 소진",
  CAMPAIGN_PENDING: "노출 대기",
  CAMPAIGN_ENDED: "기간 종료",
  CAMPAIGN_NOT_STARTED: "시작 전",
  BIZMONEY_LOW: "비즈머니 부족",
  BIZMONEY_ZERO: "비즈머니 0원",
  ACCOUNT_LOCKED: "계정 잠김",
};

interface NaverCampaign { nccCampaignId: string; name: string; userLock?: boolean; status?: string; statusReason?: string; delFlag?: boolean }

async function naverStatus(): Promise<AdChannelStatus> {
  const cfg = searchAdConfig();
  if (!cfg) return empty("naver", "unconfigured", "키 미등록");
  try {
    const [list, money] = await Promise.all([
      searchAdGet<NaverCampaign[]>(cfg, "/ncc/campaigns"),
      searchAdGet<{ bizmoney?: number }>(cfg, "/billing/bizmoney").catch(() => null),
    ]);
    const campaigns = list
      .filter((c) => !c.delFlag && c.status !== "DELETED")
      .map((c) => {
        // 하루 예산 소진도 광고가 안 나가는 상태라 "꺼짐"으로 본다(사용자 결정). 다음 날 다시 노출되면 "다시 켜짐"으로 알린다.
        const budget = /BUDGET/.test(c.statusReason ?? "");
        const on = !c.userLock && !budget && c.status === "ELIGIBLE";
        const status = c.userLock ? "직접 끔" : budget ? "하루 예산 소진" : on ? "노출 중" : NAVER_REASON[c.statusReason ?? ""] ?? c.statusReason ?? c.status ?? "알 수 없음";
        return { id: c.nccCampaignId, name: c.name, on, status };
      });
    const bizmoney = typeof money?.bizmoney === "number" ? money.bizmoney : null;
    const problem = bizmoney !== null && bizmoney <= 0 ? "비즈머니 0원 (광고 멈춤)" : null;
    return finish("naver", campaigns, problem, bizmoney !== null ? `비즈머니 ${won(bizmoney)}` : undefined);
  } catch (e) {
    return empty("naver", "error", "조회 실패", errText(e));
  }
}

// ───────── 구글 검색광고 ─────────

const GOOGLE_PRIMARY: Record<string, string> = {
  ELIGIBLE: "노출 중",
  LIMITED: "노출 중(제한됨)",
  LEARNING: "노출 중(학습 중)",
  PAUSED: "일시중지",
  PENDING: "검토·시작 대기",
  NOT_ELIGIBLE: "노출 불가",
  ENDED: "기간 종료",
  MISCONFIGURED: "설정 오류",
  REMOVED: "삭제됨",
};
const GOOGLE_REASON: Record<string, string> = {
  CAMPAIGN_PAUSED: "캠페인 일시중지",
  CAMPAIGN_ENDED: "기간 종료",
  CAMPAIGN_PENDING: "시작 대기",
  BUDGET_CONSTRAINED: "예산 제한",
  BUDGET_EXHAUSTED: "예산 소진",
  HAS_ADS_DISAPPROVED: "광고 비승인",
  HAS_ADS_LIMITED_BY_POLICY: "정책 제한",
  NOT_ELIGIBLE: "노출 불가",
  PAUSED: "일시중지",
};
const GOOGLE_ON = new Set(["ELIGIBLE", "LIMITED", "LEARNING"]);

async function googleStatus(): Promise<AdChannelStatus> {
  if (!googleAdsConfigured()) return empty("google", googleAdsConfigProblem() ? "error" : "unconfigured", googleAdsConfigProblem() ? "설정 확인 필요" : "키 미등록", googleAdsConfigProblem() ?? undefined);
  try {
    const rows = await googleAdsCampaignStatus();
    const campaigns = rows.map(({ campaign: c = {} }) => {
      const primary = c.primaryStatus ?? "";
      // 예산 소진(BUDGET_EXHAUSTED)이면 노출이 멈추므로 꺼짐으로 본다
      const exhausted = (c.primaryStatusReasons ?? []).includes("BUDGET_EXHAUSTED");
      const on = c.status === "ENABLED" && !exhausted && (!primary || GOOGLE_ON.has(primary));
      const reasons = (c.primaryStatusReasons ?? []).map((r) => GOOGLE_REASON[r]).filter(Boolean);
      const status = on ? GOOGLE_PRIMARY[primary] ?? "노출 중" : c.status === "ENABLED" && exhausted ? "예산 소진" : c.status === "PAUSED" ? "일시중지" : [GOOGLE_PRIMARY[primary] ?? primary, ...reasons].filter(Boolean).join(" · ") || "알 수 없음";
      return { id: String(c.id ?? ""), name: c.name ?? "(이름 없음)", on, status };
    });
    return finish("google", campaigns, null);
  } catch (e) {
    return empty("google", "error", "조회 실패", errText(e));
  }
}

// ───────── 인스타(메타) ─────────

const META_ACCOUNT: Record<number, string> = {
  2: "광고 계정 비활성(정지)",
  3: "결제 미처리 (광고 멈춤)",
  7: "광고 계정 위험 검토 중",
  8: "정산 대기",
  100: "광고 계정 해지 대기",
  101: "광고 계정 해지됨",
};
const META_EFFECTIVE: Record<string, string> = {
  ACTIVE: "노출 중",
  PAUSED: "일시중지",
  CAMPAIGN_PAUSED: "일시중지",
  ADSET_PAUSED: "광고 세트 꺼짐",
  IN_PROCESS: "처리 중",
  WITH_ISSUES: "문제 있음",
  PENDING_REVIEW: "검토 중",
  DISAPPROVED: "비승인",
  PENDING_BILLING_INFO: "결제 정보 필요",
  ARCHIVED: "보관됨",
};

/** 메타 Graph API 호출 도구. 키가 없으면 null. 광고 성과 조회(src/lib/adPerformance.ts)도 쓴다. */
export function metaApi() {
  const token = env("META_ADS_ACCESS_TOKEN");
  const raw = env("META_AD_ACCOUNT_ID").replace(/^act_/, "").replace(/\D/g, "");
  if (!token || !raw) return null;
  const version = env("META_GRAPH_VERSION") || "v24.0";
  const base = `https://graph.facebook.com/${version}/act_${raw}`;
  // 토큰은 주소가 아니라 헤더로 보낸다(로그에 남지 않게)
  const get = async <T,>(url: string): Promise<T> => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const body = (await res.json()) as T & { error?: { message?: string } };
    if (!res.ok || body.error) throw new Error(`메타 API 오류(${res.status}): ${body.error?.message ?? ""}`.slice(0, 300));
    return body;
  };
  return { base, get };
}

async function metaStatus(): Promise<AdChannelStatus> {
  const api = metaApi();
  if (!api) return empty("meta", "unconfigured", "키 미등록");
  const { base, get } = api;
  try {
    const [account, list] = await Promise.all([
      get<{ account_status?: number; amount_spent?: string; spend_cap?: string; currency?: string }>(`${base}?fields=account_status,amount_spent,spend_cap,currency`),
      get<{ data?: { id: string; name: string; effective_status?: string }[] }>(`${base}/campaigns?fields=name,effective_status&limit=100`),
    ]);
    const campaigns = (list.data ?? [])
      .filter((c) => c.effective_status !== "DELETED" && c.effective_status !== "ARCHIVED")
      .map((c) => {
        const s = c.effective_status ?? "";
        return { id: c.id, name: c.name, on: s === "ACTIVE", status: META_EFFECTIVE[s] ?? s ?? "알 수 없음" };
      });
    let problem = account.account_status && account.account_status !== 1 && account.account_status !== 9 ? META_ACCOUNT[account.account_status] ?? `광고 계정 상태 ${account.account_status}` : null;
    // 계정 지출 한도에 닿으면 광고가 멈춘다 (금액은 최소 단위 문자열, 원화는 그대로 원)
    const cap = Number(account.spend_cap || 0);
    if (!problem && cap > 0 && Number(account.amount_spent || 0) >= cap) problem = "계정 지출 한도 도달 (광고 멈춤)";
    return finish("meta", campaigns, problem, account.account_status === 9 ? "결제 유예 기간" : undefined);
  } catch (e) {
    return empty("meta", "error", "조회 실패", errText(e));
  }
}

// ───────── 당근 ─────────

// 당근 광고 OpenAPI: GET https://ads-openapi.kr.karrotmarket.com/v1/campaigns?pageNumber=1&pageSize=100
// 헤더 X-API-KEY(키) + X-ADVERTISER-ID(광고주 ID). 응답 { campaigns: CampaignResponseV1[], pagination }.
// 캠페인(CampaignResponseV1): id, title, liveStatus(ON/OFF/DELETED), status(NORMAL/UNAVAILABLE/OFF/DELETED/BUDGET_EXCEEDED)
interface DaangnCampaign { id?: string; title?: string; liveStatus?: string; status?: string }
const DAANGN_STATUS: Record<string, string> = { NORMAL: "노출 중", UNAVAILABLE: "노출 불가", OFF: "꺼짐", BUDGET_EXCEEDED: "예산 소진", DELETED: "삭제됨" };

/** 당근 광고 API 인증 헤더. 둘 중 하나라도 없으면 null */
export function daangnApi() {
  const key = env("DAANGN_ADS_API_KEY");
  const advertiser = env("DAANGN_ADS_ADVERTISER_ID").replace(/\D/g, "");
  return key && advertiser ? { headers: { "X-API-KEY": key, "X-ADVERTISER-ID": advertiser } } : null;
}

async function daangnStatus(): Promise<AdChannelStatus> {
  const key = env("DAANGN_ADS_API_KEY");
  const advertiser = env("DAANGN_ADS_ADVERTISER_ID").replace(/\D/g, "");
  if (!key && !advertiser) return empty("daangn", "unconfigured", "키 미등록");
  if (!key || !advertiser) return empty("daangn", "error", "설정 확인 필요", `${!key ? "DAANGN_ADS_API_KEY" : "DAANGN_ADS_ADVERTISER_ID"}가 비어 있습니다.`);
  try {
    const all: DaangnCampaign[] = [];
    for (let page = 1; page <= 5; page++) {
      const qs = new URLSearchParams({ pageNumber: String(page), pageSize: "100" });
      qs.append("liveStatuses", "ON");
      qs.append("liveStatuses", "OFF");
      const res = await fetch(`https://ads-openapi.kr.karrotmarket.com/v1/campaigns?${qs}`, {
        headers: { "X-API-KEY": key, "X-ADVERTISER-ID": advertiser },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 401 || res.status === 403) {
        // 본문이 비어 오는 경우가 있어, 원인을 짐작할 수 있는 응답 헤더도 같이 보여 준다(키 값은 넣지 않는다)
        const hint = ["www-authenticate", "x-error-code", "x-error-message", "x-request-id", "server"]
          .map((h) => (res.headers.get(h) ? `${h}=${res.headers.get(h)}` : ""))
          .filter(Boolean)
          .join(", ");
        const body = (await res.text()).slice(0, 200);
        throw new Error(
          `당근 광고 API 인증 실패(${res.status}): 키 값, 광고주 ID(키를 발급한 계정의 것인지), 키의 허용 IP·승인 상태를 확인해 주세요. 키 ${key.length}자 · 광고주 ID ${advertiser}${body ? ` · 응답: ${body}` : ""}${hint ? ` · ${hint}` : ""}`
        );
      }
      if (!res.ok) throw new Error(`당근 광고 API 오류(${res.status}): ${(await res.text()).slice(0, 200)}`);
      const body = (await res.json()) as { campaigns?: DaangnCampaign[] };
      const list = body.campaigns ?? [];
      all.push(...list);
      if (list.length < 100) break;
    }
    const campaigns = all
      .filter((c) => c.liveStatus !== "DELETED" && c.status !== "DELETED")
      .map((c) => {
        // 예산 소진(BUDGET_EXCEEDED)도 광고가 안 나가므로 꺼짐으로 본다
        const on = c.liveStatus === "ON" && (c.status === "NORMAL" || !c.status);
        const status = c.liveStatus === "OFF" ? "꺼짐" : DAANGN_STATUS[c.status ?? ""] ?? c.status ?? c.liveStatus ?? "알 수 없음";
        return { id: String(c.id ?? ""), name: c.title || "(이름 없음)", on, status };
      });
    return finish("daangn", campaigns, null);
  } catch (e) {
    return empty("daangn", "error", "조회 실패", errText(e));
  }
}

// ───────── 전체 ─────────

let cache: { at: number; data: AdChannelStatus[] } | null = null;
const TTL = 5 * 60_000;

/** 네 매체 상태를 한꺼번에. fresh=false면 5분 안의 결과를 다시 쓴다(화면용). 크론은 fresh=true */
export async function adStatuses(fresh = false): Promise<AdChannelStatus[]> {
  if (!fresh && cache && Date.now() - cache.at < TTL) return cache.data;
  const data = await Promise.all([naverStatus(), googleStatus(), metaStatus(), daangnStatus()]);
  cache = { at: Date.now(), data };
  return data;
}

/** 화면에 "몇 시 확인"으로 보여 줄, 마지막으로 불러온 시각 */
export const adStatusCheckedAt = () => new Date(cache?.at ?? Date.now());

/** 크론이 저장해 두는 직전 상태: 매체별로 켜짐 여부, 켜져 있던 캠페인 이름, 조회 실패 중인지 */
export interface AdSnapshot {
  [key: string]: { on: boolean | null; campaigns: string[]; error?: boolean };
}

/** 이번 결과로 새 스냅숏을 만든다. 조회 실패는 켜짐 여부를 모르므로 직전 값을 그대로 두고 error만 표시한다. */
export function snapshotOf(prev: AdSnapshot | null, list: AdChannelStatus[]): AdSnapshot {
  const out: AdSnapshot = {};
  for (const c of list) {
    if (c.state === "on" || c.state === "off") out[c.key] = { on: c.state === "on", campaigns: c.campaigns.filter((x) => x.on).map((x) => x.name) };
    else if (c.state === "error") out[c.key] = { on: prev?.[c.key]?.on ?? null, campaigns: prev?.[c.key]?.campaigns ?? [], error: true };
  }
  return out;
}

export interface AdChange { channel: AdChannelStatus; kind: "off" | "on" | "campaignOff" | "error"; campaigns: AdCampaign[] }

/** 직전 상태와 비교해 알릴 변화를 찾는다. 처음 확인(직전 값 없음)일 때는 꺼져 있으면 알린다. */
export function diffAds(prev: AdSnapshot | null, list: AdChannelStatus[]): AdChange[] {
  const changes: AdChange[] = [];
  for (const c of list) {
    const before = prev?.[c.key];
    if (c.state === "error") {
      if (!before?.error) changes.push({ channel: c, kind: "error", campaigns: [] });
      continue;
    }
    if (c.state !== "on" && c.state !== "off") continue;
    if (c.state === "off") {
      if (!before || before.on !== false) changes.push({ channel: c, kind: "off", campaigns: c.campaigns });
      continue;
    }
    if (before && before.on === false) {
      changes.push({ channel: c, kind: "on", campaigns: c.campaigns.filter((x) => x.on) });
      continue;
    }
    // 매체는 켜져 있지만 켜져 있던 캠페인 일부가 꺼진 경우
    const turnedOff = before ? c.campaigns.filter((x) => !x.on && before.campaigns.includes(x.name)) : [];
    if (turnedOff.length) changes.push({ channel: c, kind: "campaignOff", campaigns: turnedOff });
  }
  return changes;
}

/** 오류 알림방에 보낼 메시지 내용 */
export function changeMessage(ch: AdChange) {
  const c = ch.channel;
  const lines = (list: AdCampaign[]) => list.slice(0, 10).map((x) => `• ${x.name}: ${x.status}`);
  if (ch.kind === "error")
    return { tag: "광고 확인 실패", emoji: "⚠️", style: "yellow" as const, where: c.label, body: [`광고 상태를 불러오지 못해 꺼짐 여부를 확인할 수 없어요.`, c.error ?? ""].filter(Boolean).join("\n") };
  if (ch.kind === "on")
    return { tag: "광고 다시 켜짐", emoji: "✅", style: "blue" as const, where: c.label, body: [c.summary, ...lines(ch.campaigns), c.extra ?? ""].filter(Boolean).join("\n") };
  if (ch.kind === "campaignOff")
    return { tag: "광고 꺼짐", emoji: "📢", style: "yellow" as const, where: c.label, body: ["켜져 있던 캠페인이 꺼졌어요.", ...lines(ch.campaigns), `현재: ${c.summary}`].join("\n") };
  return { tag: "광고 꺼짐", emoji: "📢", style: "yellow" as const, where: c.label, body: [c.summary, ...lines(ch.campaigns), c.extra ?? ""].filter(Boolean).join("\n") };
}
