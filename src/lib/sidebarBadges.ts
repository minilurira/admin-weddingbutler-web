import { prisma } from "@/lib/prisma";
import { ensureMessageLogTable } from "@/lib/messageLog";
import type { AdSnapshot } from "@/lib/adStatus";

export interface SidebarBadges {
  /** 최근 7일 발송 실패(알림톡·문자) 중 아직 내역 화면에서 확인하지 않은 건수 */
  failedMessages: number;
  /** 광고 크론이 마지막으로 확인했을 때 꺼져 있던 매체 수 */
  adsOff: number;
}

// 확인한 실패는 시각이 아니라 id로 기억한다. 카카오 최종 결과는 나중에 "실패"로 바뀔 수 있어서다.
const SEEN_KEY = "messagesSeenFailures";

const recentFailed = () => ({ status: "failed", createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } });

async function seenFailureIds() {
  const rows = await prisma.$queryRawUnsafe<{ value: string }[]>(`SELECT "value" FROM "FinanceSetting" WHERE "key" = $1`, SEEN_KEY);
  return rows[0] ? (JSON.parse(rows[0].value) as string[]) : [];
}

/** 알림톡·문자 내역을 열면 지금까지의 실패를 확인한 것으로 친다(관리자 공통). 실패해도 화면은 그대로 뜬다. */
export async function markFailuresSeen() {
  try {
    await ensureMessageLogTable();
    const rows = await prisma.messageLog.findMany({ where: recentFailed(), select: { id: true } });
    await prisma.$executeRawUnsafe(
      `INSERT INTO "FinanceSetting" ("key", "value") VALUES ($1, $2) ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value"`,
      SEEN_KEY,
      JSON.stringify(rows.map((r) => r.id)),
    );
  } catch (e) {
    console.error("markFailuresSeen failed", e);
  }
}

/** 메뉴 옆 배지 숫자. 화면 이동마다 불리므로 가벼운 조회만 한다. 실패하면 0으로 둔다. */
export async function sidebarBadges(): Promise<SidebarBadges> {
  const [failedMessages, adsOff] = await Promise.all([
    ensureMessageLogTable()
      .then(async () => prisma.messageLog.count({ where: { ...recentFailed(), id: { notIn: await seenFailureIds().catch(() => []) } } }))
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
