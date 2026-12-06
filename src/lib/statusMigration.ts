import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/errorLog";

// 2026-12-06: 예약 상태 "협의중"을 없앴다. 남아 있는 협의중 예약을 신규요청으로 옮긴다.
// 서버 인스턴스마다 한 번만 돈다(이미 옮겨졌으면 0건이라 가볍다).
let done = false;

export async function migrateHoldStatus(): Promise<void> {
  if (done) return;
  done = true;
  try {
    await prisma.reservation.updateMany({ where: { status: "협의중" }, data: { status: "신규요청" } });
  } catch (err) {
    done = false;
    logError("[statusMigration] 협의중 → 신규요청 변경 실패", err);
  }
}
