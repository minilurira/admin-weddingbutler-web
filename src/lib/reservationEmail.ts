import { prisma } from "@/lib/prisma";

/**
 * 고객이 홈페이지 예약 때 입력한 이메일. 유입 경로(reservationSource.ts)처럼 Reservation 테이블을
 * 바꾸지 않고 별도 테이블에 둔다(운영 DB에는 마이그레이션이 자동 적용되지 않으므로 처음 쓸 때 한 번 만든다).
 */
let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= prisma
    .$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "ReservationEmail" ("reservationId" TEXT PRIMARY KEY, "email" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
    .then(() => undefined)
    .catch((e) => { ready = null; throw e; });
  return ready;
}

export async function saveReservationEmail(id: string, email: string): Promise<void> {
  const e = email.trim().slice(0, 200);
  if (!e) return;
  await ensure();
  await prisma.$executeRawUnsafe(`INSERT INTO "ReservationEmail" ("reservationId", "email") VALUES ($1, $2) ON CONFLICT ("reservationId") DO UPDATE SET "email" = EXCLUDED."email"`, id, e);
}

export async function getReservationEmail(id: string): Promise<string> {
  try {
    await ensure();
    const rows = await prisma.$queryRawUnsafe<{ email: string }[]>(`SELECT "email" FROM "ReservationEmail" WHERE "reservationId" = $1`, id);
    return rows[0]?.email ?? "";
  } catch {
    return ""; // 이메일 표시는 보조 정보라 실패해도 예약 화면은 그대로 보여 준다
  }
}
