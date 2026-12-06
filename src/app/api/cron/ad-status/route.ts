import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adStatuses, diffAds, snapshotOf, changeMessage, type AdSnapshot } from "@/lib/adStatus";
import { sendErrorRoomMessage } from "@/lib/errorLog";
import { readAdHistory, writeAdHistory, type AdHistoryItem } from "@/lib/adHistory";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 광고 꺼짐 확인. 1시간마다 GitHub Actions(.github/workflows/ad-status.yml)와 하루 한 번 Vercel Cron이 부른다.
// 매체별 상태를 직전 확인 결과(FinanceSetting 'adStatusSnapshot')와 비교해, 꺼졌거나 다시 켜졌거나 확인이 안 되면
// 카카오워크 오류알림 방에 알린다. DB는 실행마다 읽기 1번, 바뀐 게 있을 때만 쓰기 1번.
const KEY = "adStatusSnapshot";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET not set" }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const list = await adStatuses(true);

  let prev: AdSnapshot | null = null;
  try {
    const rows = await prisma.$queryRawUnsafe<{ value: string }[]>(`SELECT "value" FROM "FinanceSetting" WHERE "key" = $1`, KEY);
    prev = rows[0] ? (JSON.parse(rows[0].value) as AdSnapshot) : null;
  } catch {
    prev = null;
  }

  const changes = diffAds(prev, list);
  // 광고 메뉴의 "최근 꺼짐·켜짐 기록"용. 바뀐 게 있을 때만 읽고 쓴다 (최근 30건)
  const history: AdHistoryItem[] = changes.length ? await readAdHistory() : [];
  const next = snapshotOf(prev, list);
  const sent: string[] = [];
  for (const ch of changes) {
    const m = changeMessage(ch);
    const ok = await sendErrorRoomMessage({ ...m, link: { label: "광고 상태 보기", url: "https://admin.weddingbutler.co.kr/ads" } });
    sent.push(`${m.tag} · ${m.where}${ok ? "" : " (보내기 실패)"}`);
    history.unshift({ at: new Date().toISOString(), tag: m.tag, where: m.where, body: m.body.slice(0, 300) });
    // 못 보냈으면 그 매체는 직전 상태로 두어 다음 확인 때 다시 보낸다
    if (!ok) {
      if (prev?.[ch.channel.key]) next[ch.channel.key] = prev[ch.channel.key];
      else delete next[ch.channel.key];
    }
  }

  if (JSON.stringify(next) !== JSON.stringify(prev)) {
    await prisma
      .$executeRawUnsafe(
        `INSERT INTO "FinanceSetting" ("key", "value") VALUES ($1, $2) ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value"`,
        KEY,
        JSON.stringify(next)
      )
      .catch((e) => console.error("[ad-status] 상태 저장 실패", e));
  }

  if (history.length) await writeAdHistory(history);

  return NextResponse.json({
    checkedAt: new Date().toISOString(),
    channels: list.map((c) => ({ key: c.key, state: c.state, summary: c.summary })),
    sent,
  });
}
