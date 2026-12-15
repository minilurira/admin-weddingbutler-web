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
      randomUUID(), username.slice(0, 60), ok, h("x-forwarded-for").split(",")[0].trim() || "알 수 없음", h("user-agent").slice(0, 200),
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
