import { prisma } from "@/lib/prisma";
import { ensureGuestbookTables } from "@/lib/guestbook";
import { isBothSidesPlan } from "@/lib/records";
import { isWeddingPast } from "@/lib/format";

// 축의기록·방명록 메뉴(/records, 2026-12-06): 확정 예약마다 축의 기록·영상·방명록·감사 인사 진행 상태를 한눈에 본다.

export type RecordsTab = "upcoming" | "done" | "all";

export interface RecordsRow {
  id: string;
  date: string; // YYYY-MM-DD
  time: string;
  customer: string;
  couple: string;
  venue: string;
  plan: string;
  side: string;
  past: boolean;
  /** 축의 기록: 없음 | draft | live | published | revoked */
  record: string;
  videos: { done: number; need: number };
  guestbook: { exists: boolean; entries: number; setupNoticeAt: string | null; thanksSentAt: string | null };
}

const PAST_DAYS = 120;

export async function recordsOverview(tab: RecordsTab): Promise<RecordsRow[]> {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const from = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(Date.now() - PAST_DAYS * 86400000));
  const where =
    tab === "upcoming" ? { status: "확정", confirmDate: { gte: today } }
    : tab === "done" ? { status: "확정", confirmDate: { gte: from, lte: today } }
    : { status: "확정", confirmDate: { gte: from } };
  const reservations = await prisma.reservation.findMany({
    where,
    orderBy: [{ confirmDate: tab === "upcoming" ? "asc" : "desc" }, { confirmTime: "asc" }],
    take: 200,
    include: { recordLink: { select: { status: true, videoUrl: true, videoUrl2: true } } },
  });
  const ids = reservations.map((r) => r.id);
  await ensureGuestbookTables();
  const books = ids.length
    ? await prisma.guestbook.findMany({ where: { reservationId: { in: ids } }, select: { reservationId: true, setupNoticeAt: true, thanksSentAt: true, _count: { select: { entries: true } } } })
    : [];
  const bookMap = new Map(books.map((b) => [b.reservationId, b]));
  const now = new Date();

  const rows = reservations.map((r) => {
    const both = isBothSidesPlan(r.confirmPlan);
    const link = r.recordLink;
    const done = link ? [link.videoUrl, ...(both ? [link.videoUrl2] : [])].filter((v) => v.trim()).length : 0;
    const b = bookMap.get(r.id);
    return {
      id: r.id,
      date: r.confirmDate,
      time: r.confirmTime,
      customer: r.customer,
      couple: r.couple,
      venue: r.confirmVenue || r.venueLabel,
      plan: r.confirmPlan,
      side: r.side,
      past: isWeddingPast(r.confirmDate, r.confirmTime, now),
      record: link?.status ?? "없음",
      videos: { done, need: both ? 2 : 1 },
      guestbook: { exists: Boolean(b), entries: b?._count.entries ?? 0, setupNoticeAt: b?.setupNoticeAt?.toISOString() ?? null, thanksSentAt: b?.thanksSentAt?.toISOString() ?? null },
    };
  });
  // "예식 후" 탭은 오늘 예식 중 아직 시작 전인 건을 뺀다
  return tab === "done" ? rows.filter((x) => x.past) : rows;
}
