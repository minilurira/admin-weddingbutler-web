import crypto from "crypto";
import { logError } from "@/lib/errorLog";

// 민감한 칸(버틀러 계좌번호, 현금영수증 번호)을 DB에 넣기 전에 AES-256-GCM으로 암호화한다.
// 저장 형식: "enc:v1:<iv>.<tag>.<암호문>" (base64url). 이 표시가 없는 값은 예전 평문으로 보고 그대로 읽는다.
// 키: 환경변수 FIELD_ENCRYPTION_KEY (32바이트를 base64 또는 hex 64자로). 키를 잃어버리면 암호화된 값은 되살릴 수 없다.
// 키가 없으면 평문으로 저장하고 오류 알림방에 알린다(기능은 멈추지 않는다).

const PREFIX = "enc:v1:";
export const UNREADABLE = "(확인 필요)";

let cached: Buffer | null | undefined;
let warnedMissing = false;
const warnedReveal = new Set<string>();

function key(): Buffer | null {
  if (cached !== undefined) return cached;
  const raw = (process.env.FIELD_ENCRYPTION_KEY ?? "").trim();
  let k: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) k = Buffer.from(raw, "hex");
  else if (raw) {
    const b = Buffer.from(raw, "base64");
    if (b.length === 32) k = b;
  }
  if (raw && !k) logError("[fieldCrypto] FIELD_ENCRYPTION_KEY must be 32 bytes (base64 or 64 hex chars) — storing plain text.");
  cached = k;
  return k;
}

export const isEncrypted = (v: string) => v.startsWith(PREFIX);

/** 빈 값은 그대로. 키가 없으면 평문 그대로 돌려준다. */
export function encryptField(plain: string): string {
  if (!plain || isEncrypted(plain)) return plain;
  const k = key();
  if (!k) {
    if (!warnedMissing) {
      warnedMissing = true;
      logError("[fieldCrypto] FIELD_ENCRYPTION_KEY is not set — account/receipt numbers are stored as plain text.");
    }
    return plain;
  }
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `${PREFIX}${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${enc.toString("base64url")}`;
}

/** 평문이면 그대로, 암호문이면 풀어서. 풀 수 없으면(키 없음·다른 키) null. */
export function tryDecryptField(stored: string): string | null {
  if (!stored || !isEncrypted(stored)) return stored;
  const k = key();
  if (!k) return null;
  try {
    const [iv, tag, data] = stored.slice(PREFIX.length).split(".");
    const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** 화면 표시용: 풀 수 없으면 "(확인 필요)"를 보여 주고 오류 알림방에 알린다. */
export function revealField(stored: string, where: string): string {
  const v = tryDecryptField(stored);
  if (v !== null) return v;
  if (!warnedReveal.has(where)) {
    warnedReveal.add(where);
    logError(`[fieldCrypto] cannot decrypt ${where} — FIELD_ENCRYPTION_KEY missing or changed.`);
  }
  return UNREADABLE;
}
