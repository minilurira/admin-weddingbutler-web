import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/errorLog";
import type { LoginRow } from "@/lib/intrusion";

// 어드민 로그인 기록(성공·실패). 90일 보관. 기록에 실패해도 로그인은 막지 않는다.

const DDL = [
  `CREATE TABLE IF NOT EXISTS "LoginLog" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "username" TEXT NOT NULL,
      "ok" BOOLEAN NOT NULL,
      "ip" TEXT NOT NULL DEFAULT '',
      "ua" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
  )`,
  `CREATE INDEX IF NOT EXISTS "LoginLog_createdAt_idx" ON "LoginLog"("createdAt")`,
];

async function ensure() {
  for (const stmt of DDL) await prisma.$executeRawUnsafe(stmt);
}

export async function recordLogin(username: string, ok: boolean, headers: Record<string, unknown> | undefined) {
  try {
    await ensure();
    const h = (k: string) => String(headers?.[k] ?? "");
    await prisma.$executeRawUnsafe(
      `INSERT INTO "LoginLog" ("id", "username", "ok", "ip", "ua") VALUES ($1, $2, $3, $4, $5)`,
      randomUUID(), username.slice(0, 60), ok, clientIp(headers), h("user-agent").slice(0, 200),
    );
    await prisma.$executeRawUnsafe(`DELETE FROM "LoginLog" WHERE "createdAt" < (NOW() AT TIME ZONE 'UTC') - INTERVAL '90 days'`);
  } catch (e) {
    logError("[loginLog] record failed", e);
  }
}

export async function listLogins(): Promise<LoginRow[]> {
  await ensure();
  const rows = await prisma.$queryRawUnsafe<LoginRow[]>(`SELECT "username", "ok", "ip", "ua", "createdAt" FROM "LoginLog" ORDER BY "createdAt" DESC LIMIT 1000`);
  return rows.reverse();
}

/** 인증번호 요청 기록(최근 30일). 로그인 기록과 달리 예전부터 남아 있다. */
export async function otpStats() {
  const rows = await prisma.lookupOtp.findMany({ where: { createdAt: { gte: new Date(Date.now() - 30 * 24 * 3600 * 1000) } }, select: { phone: true, attempts: true, createdAt: true } });
  const resets = rows.filter((r) => r.phone.startsWith("admin-reset:")).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const by = new Map<string, { sends: number; wrong: number }>();
  for (const r of rows.filter((x) => !x.phone.startsWith("admin-reset:"))) {
    const v = by.get(r.phone) ?? { sends: 0, wrong: 0 };
    by.set(r.phone, { sends: v.sends + 1, wrong: v.wrong + r.attempts });
  }
  const heavy = Array.from(by, ([phone, v]) => ({ phone: `****${phone.slice(-4)}`, ...v })).filter((x) => x.sends >= 10 || x.wrong >= 5);
  return { total: rows.length - resets.length, resets: resets.map((r) => ({ id: r.phone.slice("admin-reset:".length), wrong: r.attempts, at: r.createdAt })), heavy };
}

// 로그인 잠금: 15분 안에 같은 아이디로 10번, 또는 같은 IP에서 30번 틀리면 15분 동안 로그인을 막는다.
// 아이디 잠금은 그 뒤 로그인 성공이나 비밀번호 재설정(문자 인증)이 있으면 바로 풀린다.
// LoginLog.createdAt은 시간대 없는 UTC 시각이라 비교 기준도 UTC로 바꿔 넘긴다.
// 기록 표를 못 읽으면 막지 않는다(대표님이 로그인 못 하는 쪽이 더 큰 문제라서).
export const LOCK_MINUTES = 15;
export const LOCK_USER_FAILS = 10;
export const LOCK_IP_FAILS = 30;

export function clientIp(headers: Record<string, unknown> | undefined): string {
  return String(headers?.["x-forwarded-for"] ?? "").split(",")[0].trim() || "알 수 없음";
}

export async function isLoginLocked(username: string, ip: string): Promise<boolean> {
  try {
    await ensure();
    const since = new Date(Date.now() - LOCK_MINUTES * 60 * 1000);
    const name = username.slice(0, 60).trim().toLowerCase();
    const reset = await prisma.lookupOtp.findFirst({
      where: { phone: `admin-reset:${name}`, verifiedAt: { not: null } },
      orderBy: { verifiedAt: "desc" },
      select: { verifiedAt: true },
    });
    const userSince = reset?.verifiedAt && reset.verifiedAt > since ? reset.verifiedAt : since;
    const [u] = await prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT COUNT(*)::int AS n FROM "LoginLog" l
        WHERE lower(l."username") = $1 AND l."ok" = false AND l."createdAt" > ($2::timestamptz AT TIME ZONE 'UTC')
          AND NOT EXISTS (SELECT 1 FROM "LoginLog" s WHERE lower(s."username") = $1 AND s."ok" = true AND s."createdAt" > l."createdAt")`,
      name, userSince.toISOString(),
    );
    if ((u?.n ?? 0) >= LOCK_USER_FAILS) return true;
    if (ip && ip !== "알 수 없음") {
      const [i] = await prisma.$queryRawUnsafe<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM "LoginLog" WHERE "ip" = $1 AND "ok" = false AND "createdAt" > ($2::timestamptz AT TIME ZONE 'UTC')`,
        ip, since.toISOString(),
      );
      if ((i?.n ?? 0) >= LOCK_IP_FAILS) return true;
    }
    return false;
  } catch (e) {
    logError("[loginLog] lock check failed", e);
    return false;
  }
}
