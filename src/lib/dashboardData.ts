import { prisma } from "@/lib/prisma";
import { ensureGuestbookTables } from "@/lib/guestbook";
import { ensureMessageLogTable } from "@/lib/messageLog";
import { kstMonthStart } from "@/lib/monthStats";
import { reservationTotal } from "@/lib/view";
import { isWeddingPast } from "@/lib/format";
import { isBothSidesPlan } from "@/lib/records";
import { isClaimUid } from "@/lib/paymentLink";
import { AD_CHANNELS } from "@/lib/adStatus";
import type { AdSnapshot } from "@/lib/adStatus";

// 대시보드 개편(2026-12-06) 데이터. DB 연결 수 제한이 있어 꼭 필요한 것만 묶어 읽는다.


const kstYmd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
const addDaysYmd = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export interface UpcomingWedding {
  id: string;
  date: string;
  time: string;
  customer: string;
  couple: string;
  plan: string;
  side: string;
  venue: string;
  assigned: number;
  need: number;
  guestbook: boolean;
  /** 7일 전 안내: delivered | sent | failed | none */
  remind: string;
}

export interface DashboardData {
  today: string;
  newCount: number;
  confirmedUpcoming: number;
  short: { count: number; firstId: string | null; firstDate: string | null };
  week: UpcomingWedding[];
  month: { paidCount: number; paidAmount: number; prevPaidCount: number; prevPaidAmount: number; weddings: number; weddingAmount: number; staff: number };
  after: { videos: number; thanks: number; claims: number };
  ads: { key: string; label: string; state: "on" | "off" | "error" | "unknown" }[];
}

export async function loadDashboard(): Promise<DashboardData> {
  const now = new Date();
  const today = kstYmd(now);
  const weekEnd = addDaysYmd(today, 13) // 다가오는 예식: 오늘 포함 14일(2주);
  const monthPrefix = today.slice(0, 7);
  const monthStart = kstMonthStart(now);
  // 지난 달 같은 날짜·시각까지 (지난 달이 짧으면 말일까지)
  const prevMonthStart = kstMonthStart(new Date(monthStart.getTime() - 86400000));
  const prevSameMoment = new Date(Math.min(prevMonthStart.getTime() + (now.getTime() - monthStart.getTime()), monthStart.getTime()));
  const after30 = addDaysYmd(today, -30);

  const [newCount, upcoming, paidThis, paidPrev, monthWeddings, staff, recent] = await Promise.all([
    prisma.reservation.count({ where: { status: { in: ["신규요청", "협의중"] } } }),
    prisma.reservation.findMany({
      where: { status: "확정", confirmDate: { gte: today } },
      orderBy: [{ confirmDate: "asc" }, { confirmTime: "asc" }],
      select: { id: true, confirmDate: true, confirmTime: true, customer: true, couple: true, confirmPlan: true, side: true, confirmVenue: true, venueLabel: true, confirmButlers: true },
    }),
    prisma.reservation.findMany({ where: { status: "확정", requestedAt: { gte: monthStart } } }),
    prisma.reservation.findMany({ where: { status: "확정", requestedAt: { gte: prevMonthStart, lt: prevSameMoment } } }),
    prisma.reservation.findMany({ where: { status: "확정", confirmDate: { gte: `${monthPrefix}-01`, lte: `${monthPrefix}-31` } } }),
    prisma.butlerShift.count({ where: { date: { gte: `${monthPrefix}-01`, lte: `${monthPrefix}-31` } } }),
    prisma.reservation.findMany({
      where: { status: "확정", confirmDate: { gte: after30, lte: today } },
      select: { id: true, confirmDate: true, confirmTime: true, confirmPlan: true, recordLink: { select: { status: true, videoUrl: true, videoUrl2: true } }, paymentLinks: { where: { status: "sent", expiresAt: { gt: now } }, select: { merchantUid: true } } },
    }),
  ]);

  const future = upcoming.filter((r) => !isWeddingPast(r.confirmDate, r.confirmTime, now));
  const ids = future.map((r) => r.id);
  const shiftCounts = ids.length ? await prisma.butlerShift.groupBy({ by: ["reservationId"], where: { reservationId: { in: ids } }, _count: { _all: true } }) : [];
  const assigned = new Map(shiftCounts.map((s) => [s.reservationId, s._count._all]));
  const shortList = future.filter((r) => r.confirmButlers > 0 && (assigned.get(r.id) ?? 0) < r.confirmButlers);

  const weekRows = future.filter((r) => r.confirmDate <= weekEnd);
  const weekIds = weekRows.map((r) => r.id);
  const pastRecent = recent.filter((r) => isWeddingPast(r.confirmDate, r.confirmTime, now));
  await Promise.all([ensureGuestbookTables(), ensureMessageLogTable()]);
  const [books, reminds, pastBooks] = await Promise.all([
    weekIds.length ? prisma.guestbook.findMany({ where: { reservationId: { in: weekIds } }, select: { reservationId: true } }) : Promise.resolve([]),
    weekIds.length
      ? prisma.messageLog.findMany({ where: { reservationId: { in: weekIds }, kind: "7일 전 안내" }, orderBy: { createdAt: "desc" }, select: { reservationId: true, status: true, variables: true } })
      : Promise.resolve([]),
    pastRecent.length
      ? prisma.guestbook.findMany({ where: { reservationId: { in: pastRecent.map((r) => r.id) }, thanksSentAt: null }, select: { _count: { select: { entries: true } } } })
      : Promise.resolve([]),
  ]);
  const bookSet = new Set(books.map((b) => b.reservationId));
  const remindOf = new Map<string, string>();
  for (const m of reminds) {
    if (remindOf.has(m.reservationId)) continue;
    remindOf.set(m.reservationId, m.status === "failed" ? "failed" : m.status === "skipped" ? "none" : m.variables.includes('"_result":"delivered"') ? "delivered" : "sent");
  }

  let ads: DashboardData["ads"] = AD_CHANNELS.map((c) => ({ key: c.key, label: c.label, state: "unknown" as const }));
  try {
    const rows = await prisma.$queryRawUnsafe<{ value: string }[]>(`SELECT "value" FROM "FinanceSetting" WHERE "key" = $1`, "adStatusSnapshot");
    const snap = rows[0] ? (JSON.parse(rows[0].value) as AdSnapshot) : {};
    ads = AD_CHANNELS.map((c) => {
      const s = snap[c.key];
      return { key: c.key, label: c.label, state: !s ? "unknown" : s.error ? "error" : s.on === false ? "off" : s.on ? "on" : "unknown" };
    });
  } catch {
    /* 광고 상태는 없어도 된다 */
  }

  const sum = (list: Parameters<typeof reservationTotal>[0][]) => list.reduce((acc, r) => acc + reservationTotal(r), 0);

  return {
    today,
    newCount,
    confirmedUpcoming: future.length,
    short: { count: shortList.length, firstId: shortList[0]?.id ?? null, firstDate: shortList[0]?.confirmDate ?? null },
    week: weekRows.map((r) => ({
      id: r.id,
      date: r.confirmDate,
      time: r.confirmTime,
      customer: r.customer,
      couple: r.couple,
      plan: r.confirmPlan,
      side: r.side,
      venue: r.confirmVenue || r.venueLabel,
      assigned: assigned.get(r.id) ?? 0,
      need: r.confirmButlers,
      guestbook: bookSet.has(r.id),
      remind: remindOf.get(r.id) ?? "none",
    })),
    month: {
      paidCount: paidThis.length,
      paidAmount: sum(paidThis),
      prevPaidCount: paidPrev.length,
      prevPaidAmount: sum(paidPrev),
      weddings: monthWeddings.length,
      weddingAmount: sum(monthWeddings),
      staff,
    },
    after: {
      videos: pastRecent.filter((r) => {
        const l = r.recordLink;
        if (!l) return true;
        const need = isBothSidesPlan(r.confirmPlan) ? 2 : 1;
        return [l.videoUrl, ...(need === 2 ? [l.videoUrl2] : [])].filter((v) => v.trim()).length < need;
      }).length,
      thanks: pastBooks.filter((b) => b._count.entries > 0).length,
      claims: pastRecent.filter((r) => r.paymentLinks.some((l) => isClaimUid(l.merchantUid))).length,
    },
    ads,
  };
}


