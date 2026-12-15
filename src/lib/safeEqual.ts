import crypto from "crypto";

/** 비밀 키 비교. 걸리는 시간으로 키를 짐작할 수 없게 같은 길이(해시)로 바꿔 비교한다. 길이가 달라도 오류 없이 false. */
export function safeEqual(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}
