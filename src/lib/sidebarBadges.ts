import { prisma } from "@/lib/prisma";
import { ensureMessageLogTable } from "@/lib/messageLog";
import type { AdSnapshot } from "@/lib/adStatus";

export interface SidebarBadges {
  /** 최근 7일 발송 실패(알림톡·문자) 건수 */
  failedMessages: number;
  /** 광고 크론이 마지막으로 확인했을 때 꺼져 있던 매체 수 */
  adsOff: number;
}

/** 메뉴 옆 배지 숫자. 화면 이동마다 불리므로 가벼운 count 1번 + 설정값 1번만 읽는다. 실패하면 0으로 둔다. */
export async function sidebarBadges(): Promise<SidebarBadges> {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [failedMessages, adsOff] = await Promise.all([
    ensureMessageLogTable()
      .then(() => prisma.messageLog.count({ where: { status: "failed", createdAt: { gte: since } } }))
      .catch(() => 0),
    prisma
      .$queryRawUnsafe<{ value: string }[]>(`SELECT "value" FROM "FinanceSetting" WHERE "key" = $1`, "adStatusSnapshot")
      .then((rows) => {
        if (!rows[0]) return 0;
        const snap = JSON.parse(rows[0].value) as AdSnapshot;
        return Object.values(snap).filter((c) => c.on === false).length;
      })
      .catch(() => 0),
  ]);
  return { failedMessages, adsOff };
}
