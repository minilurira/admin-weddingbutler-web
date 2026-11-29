import { createSign } from "crypto";

// 구글 서비스 계정 액세스 토큰. SDK 없이 Node 내장 crypto로 JWT를 서명한다 (GA4·Google 광고가 함께 쓴다).

export interface ServiceAccount {
  client_email: string;
  private_key: string;
}

/** 환경변수에 넣은 키 파일 내용(그대로 또는 base64)을 읽는다. 못 읽으면 null. */
export function parseServiceAccount(raw: string): ServiceAccount | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const json = value.startsWith("{") ? value : Buffer.from(value, "base64").toString("utf8");
    const parsed = JSON.parse(json) as ServiceAccount;
    if (!parsed.client_email || !parsed.private_key) return null;
    return { client_email: parsed.client_email, private_key: parsed.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

const b64url = (input: string | Buffer) => Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

const cache = new Map<string, { token: string; exp: number }>();

export async function serviceAccountToken(account: ServiceAccount, scope: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const key = `${account.client_email}|${scope}`;
  const hit = cache.get(key);
  if (hit && hit.exp - 60 > now) return hit.token;
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({ iss: account.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  const jwt = `${header}.${claim}.${b64url(signer.sign(account.private_key))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  if (!res.ok) throw new Error(`구글 인증 실패(${res.status}): ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cache.set(key, { token: data.access_token, exp: now + data.expires_in });
  return data.access_token;
}
