import { parseServiceAccount, serviceAccountToken } from "@/lib/googleAuth";
import { summarizeAds, type AdsRow, type AdsSummary } from "@/lib/googleAdsStats";

// Google 광고 성과 조회(읽기 전용). 서비스 계정을 Google 광고 계정의 "읽기 전용" 사용자로 추가해 둔다.
// 환경변수: GOOGLE_ADS_CUSTOMER_ID(광고 계정 번호 10자리, - 는 있어도 됨), GOOGLE_ADS_SERVICE_ACCOUNT_JSON(키 파일 내용 전체)
// 개발자 토큰은 2026-09-09부터 쓰지 않는다(접근 권한은 서비스 계정이 속한 Cloud 프로젝트에 붙는다).

const VERSION = "v26";

export interface AdsCampaign { name: string; status: string }

function config() {
  const customerId = (process.env.GOOGLE_ADS_CUSTOMER_ID || "").replace(/[^0-9]/g, "");
  const account = parseServiceAccount(process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON || "");
  return customerId.length === 10 && account ? { customerId, account } : null;
}

export const googleAdsConfigured = () => config() !== null;

/** 값은 넣었는데 형식이 잘못된 경우의 안내. 아무것도 안 넣었으면 null. */
export function googleAdsConfigProblem(): string | null {
  const id = (process.env.GOOGLE_ADS_CUSTOMER_ID || "").trim();
  const key = (process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON || "").trim();
  if ((!id && !key) || config()) return null;
  if (id.replace(/[^0-9]/g, "").length !== 10) return "GOOGLE_ADS_CUSTOMER_ID는 광고 계정 번호 10자리여야 합니다.";
  return "GOOGLE_ADS_SERVICE_ACCOUNT_JSON을 읽지 못했습니다. 키 파일 내용 전체({ 부터 } 까지)를 넣었는지 확인해 주세요.";
}

async function search<T>(query: string): Promise<T[]> {
  const cfg = config();
  if (!cfg) throw new Error("Google 광고 설정이 없습니다.");
  const token = await serviceAccountToken(cfg.account, "https://www.googleapis.com/auth/adwords");
  const res = await fetch(`https://googleads.googleapis.com/${VERSION}/customers/${cfg.customerId}/googleAds:searchStream`, {
    method: "POST",
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const text = (await res.text()).slice(0, 400);
    if (res.status === 401 || res.status === 403) throw new Error(`Google 광고에 접근 권한이 없습니다. 광고 계정의 관리 → 액세스 및 보안에 서비스 계정(${cfg.account.client_email})이 추가돼 있고, 키가 Google Ads API를 사용 설정한 프로젝트의 것인지 확인해 주세요. (${text})`);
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
