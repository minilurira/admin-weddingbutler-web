import { prisma } from "@/lib/prisma";

// 광고 꺼짐·다시 켜짐·확인 실패 기록 (광고 메뉴 화면용). 광고 크론이 알림을 보낼 때만 FinanceSetting 'adStatusHistory'에 쌓는다.
const KEY = "adStatusHistory";
const MAX = 30;

export interface AdHistoryItem {
  at: string; // ISO
  tag: string; // 광고 꺼짐 | 광고 다시 켜짐 | 광고 확인 실패
  where: string; // 매체 이름
  body: string;
}

export async function readAdHistory(): Promise<AdHistoryItem[]> {
  try {
    const rows = await prisma.$queryRawUnsafe<{ value: string }[]>(`SELECT "value" FROM "FinanceSetting" WHERE "key" = $1`, KEY);
    const list = rows[0] ? (JSON.parse(rows[0].value) as AdHistoryItem[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** 새 항목이 앞에 오도록 만든 목록을 받아 최근 MAX건만 저장한다. 실패해도 크론은 계속한다. */
export async function writeAdHistory(list: AdHistoryItem[]): Promise<void> {
  await prisma
    .$executeRawUnsafe(
      `INSERT INTO "FinanceSetting" ("key", "value") VALUES ($1, $2) ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value"`,
      KEY,
      JSON.stringify(list.slice(0, MAX))
    )
    .catch((e) => console.error("[ad-history] 저장 실패", e));
}
