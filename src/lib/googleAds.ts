import { summarizeAds, type AdsRow, type AdsSummary } from "@/lib/googleAdsStats";

// Google 광고 성과 조회(읽기만 한다). 광고 계정 사용자가 한 번 동의해 받은 갱신 토큰(refresh token)으로 접근 토큰을 받는다.
// 갱신 토큰 발급: node scripts/google-ads-refresh-token.mjs <OAuth 데스크톱 클라이언트 JSON>
// 환경변수: GOOGLE_ADS_CUSTOMER_ID(광고 계정 번호 10자리), GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET(비밀), GOOGLE_ADS_REFRESH_TOKEN(비밀)
// 광고 권한 범위에는 읽기 전용이 없어, 동의한 계정이 할 수 있는 일은 토큰도 할 수 있다. 이 코드는 조회(search)만 한다.
// 개발자 토큰은 2026-09-09부터 쓰지 않는다(접근 권한은 OAuth 클라이언트가 속한 Cloud 프로젝트에 붙는다).

const VERSION = "v26";

export interface AdsCampaign { name: string; status: string }

function env() {
  return {
    customerId: (process.env.GOOGLE_ADS_CUSTOMER_ID || "").replace(/[^0-9]/g, ""),
    clientId: (process.env.GOOGLE_ADS_CLIENT_ID || "").trim(),
    clientSecret: (process.env.GOOGLE_ADS_CLIENT_SECRET || "").trim(),
    refreshToken: (process.env.GOOGLE_ADS_REFRESH_TOKEN || "").trim(),
  };
}

function config() {
  const c = env();
  return c.customerId.length === 10 && c.clientId && c.clientSecret && c.refreshToken ? c : null;
}

export const googleAdsConfigured = () => config() !== null;

/** 일부만 넣었거나 형식이 잘못된 경우의 안내. 아무것도 안 넣었으면 null. */
export function googleAdsConfigProblem(): string | null {
  const c = env();
  if (!Object.values(c).some(Boolean) || config()) return null;
  if (c.customerId.length !== 10) return "GOOGLE_ADS_CUSTOMER_ID는 광고 계정 번호 10자리여야 합니다.";
  const missing = [!c.clientId && "GOOGLE_ADS_CLIENT_ID", !c.clientSecret && "GOOGLE_ADS_CLIENT_SECRET", !c.refreshToken && "GOOGLE_ADS_REFRESH_TOKEN"].filter(Boolean).join(", ");
  return `${missing}이(가) 비어 있습니다.`;
}

let tokenCache: { token: string; exp: number } | null = null;

async function accessToken(c: NonNullable<ReturnType<typeof config>>): Promise<string> {
  if (tokenCache && tokenCache.exp - 60_000 > Date.now()) return tokenCache.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`구글 인증 실패(${res.status}): ${(await res.text()).slice(0, 200)} — invalid_grant면 갱신 토큰을 다시 발급해 주세요.`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = { token: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

async function search<T>(query: string): Promise<T[]> {
  const cfg = config();
  if (!cfg) throw new Error("Google 광고 설정이 없습니다.");
  const token = await accessToken(cfg);
  const res = await fetch(`https://googleads.googleapis.com/${VERSION}/customers/${cfg.customerId}/googleAds:searchStream`, {
    method: "POST",
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const text = (await res.text()).slice(0, 400);
    if (res.status === 401 || res.status === 403) throw new Error(`Google 광고에 접근 권한이 없습니다. 광고 계정의 관리 → 액세스 및 보안에 갱신 토큰에 동의한 계정이 광고 계정 사용자이고, OAuth 클라이언트의 프로젝트에서 Google Ads API가 사용 설정돼 있는지 확인해 주세요. (${text})`);
    throw new Error(`Google 광고 API 오류(${res.status}): ${text}`);
  }
  const chunks = (await res.json()) as { results?: T[] }[];
  return chunks.flatMap((c) => c.results ?? []);
}

export type GoogleAdsData = AdsSummary & { status: AdsCampaign[] };

// 같은 기간을 여러 번 열어도 하루 조회 한도를 아끼도록 10분 동안 보관
const cache = new Map<string, { at: number; data: GoogleAdsData }>();
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS: Record<string, string> = { ENABLED: "게재 중", PAUSED: "일시중지" };

export async function googleAdsSummary(period: { start: string; end: string; prevStart: string; prevEnd: string }): Promise<GoogleAdsData> {
  if (![period.start, period.end, period.prevStart].every((d) => DATE.test(d))) throw new Error("기간을 확인해 주세요.");
  const key = `${period.prevStart}~${period.end}|${period.start}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.data;
  const [rows, campaigns] = await Promise.all([
    search<AdsRow>(`SELECT campaign.name, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign WHERE segments.date BETWEEN '${period.prevStart}' AND '${period.end}'`),
    // 노출이 없는 캠페인은 날짜별 조회에 안 나오므로 상태는 따로 읽는다
    search<{ campaign?: { name?: string; status?: string } }>("SELECT campaign.name, campaign.status FROM campaign WHERE campaign.status != 'REMOVED'"),
  ]);
  const data: GoogleAdsData = { ...summarizeAds(rows, period), status: campaigns.map((c) => ({ name: c.campaign?.name ?? "(이름 없음)", status: STATUS[c.campaign?.status ?? ""] ?? c.campaign?.status ?? "-" })) };
  cache.set(key, { at: Date.now(), data });
  return data;
}

export interface GoogleCampaignStatusRow { campaign?: { id?: string; name?: string; status?: string; primaryStatus?: string; primaryStatusReasons?: string[] } }

/** 광고 꺼짐 확인용(src/lib/adStatus.ts): 캠페인별 설정 상태와 실제 노출 상태(primary_status). 캐시하지 않는다. */
export function googleAdsCampaignStatus(): Promise<GoogleCampaignStatusRow[]> {
  return search<GoogleCampaignStatusRow>(
    "SELECT campaign.id, campaign.name, campaign.status, campaign.primary_status, campaign.primary_status_reasons FROM campaign WHERE campaign.status != 'REMOVED'"
  );
}
