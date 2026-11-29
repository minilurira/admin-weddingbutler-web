import { headers } from "next/headers";

// 키 파일 없이 구글 서비스 계정 토큰을 받는다(워크로드 아이덴티티 제휴).
// Vercel 함수가 받은 OIDC 신원 토큰 → 구글 STS에서 교환 → 서비스 계정을 대신해 쓰는(impersonate) 액세스 토큰.
// 조직 정책이 서비스 계정 키 생성을 막고 있어 이 방식을 쓴다. 저장하는 비밀 값은 없다.

/** Vercel 함수는 요청 헤더로, 로컬(vercel env pull)은 환경변수로 토큰을 받는다. */
function vercelToken(): string {
  return headers().get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN || "";
}

async function postJson<T>(step: string, url: string, body: unknown, token?: string): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${step} 실패(${res.status}): ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

/** provider: "projects/번호/locations/global/workloadIdentityPools/풀/providers/제공업체" */
export async function impersonatedToken(provider: string, serviceAccountEmail: string, scope: string): Promise<string> {
  const subjectToken = vercelToken();
  if (!subjectToken) throw new Error("Vercel 신원 토큰이 없습니다. Vercel 프로젝트의 Settings → Security에서 OIDC federation이 켜져 있는지 확인해 주세요.");
  const sts = await postJson<{ access_token: string }>("구글 신원 교환(워크로드 아이덴티티 풀·제공업체 설정 확인)", "https://sts.googleapis.com/v1/token", {
    grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
    audience: `//iam.googleapis.com/${provider}`,
    scope: "https://www.googleapis.com/auth/cloud-platform",
    requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
    subjectToken,
    subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
  });
  const sa = await postJson<{ accessToken: string }>(
    "서비스 계정 토큰 발급(서비스 계정의 Workload Identity 사용자 권한·IAM Credentials API 확인)",
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(serviceAccountEmail)}:generateAccessToken`,
    { scope: [scope] },
    sts.access_token,
  );
  return sa.accessToken;
}
