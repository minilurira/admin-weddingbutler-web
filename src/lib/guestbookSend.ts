import { prisma } from "@/lib/prisma";
import { getOrCreateGuestbook, ensureGuestbookTables } from "@/lib/guestbook";
import { guestThanksText, guestThanksVariables, setupNoticeText, setupNoticeVariables } from "@/lib/guestbookText";
import { sendGuestThanksBatch, sendThanksSetupAlimtalk } from "@/lib/alimtalk";

/** 신랑신부에게 사진·감사 문구 올리기 안내를 보낸다. force가 아니면 이미 보낸 예약은 건너뛴다. */
export async function sendSetupNotice(reservationId: string, force = false): Promise<{ sent: boolean; detail: string }> {
  const g = await getOrCreateGuestbook(reservationId);
  if (!force && g.setupNoticeAt) return { sent: false, detail: "이미 보냄" };
  if (g.reservation.status !== "확정") return { sent: false, detail: "확정된 예약이 아님" };
  const result = await sendThanksSetupAlimtalk(reservationId, g.reservation.phone, setupNoticeVariables(g), setupNoticeText(g));
  if (result.sent) await prisma.guestbook.update({ where: { id: g.id }, data: { setupNoticeAt: new Date() } });
  return result;
}

/** 감사 인사를 받을 하객: 개인정보(감사 인사) 동의 + 번호 있음 + 아직 못 받음 */
export async function thanksTargets(guestbookId: string) {
  await ensureGuestbookTables();
  return prisma.guestbookEntry.findMany({
    where: { guestbookId, phone: { not: "" }, privacyConsentAt: { not: null }, thanksStatus: { not: "sent" } },
    orderBy: { createdAt: "asc" },
  });
}

/** 하객 감사 인사를 보낸다. 같은 번호에는 한 번만 보낸다(같은 번호로 두 줄이 있으면 첫 줄만). */
export async function sendGuestThanks(reservationId: string) {
  const g = await getOrCreateGuestbook(reservationId);
  const targets = await thanksTargets(g.id);
  const seen = new Set<string>();
  const sentPhones = new Set(
    (await prisma.guestbookEntry.findMany({ where: { guestbookId: g.id, thanksStatus: "sent" }, select: { phone: true } })).map((e) => e.phone),
  );
  const list = targets.filter((e) => !sentPhones.has(e.phone) && (seen.has(e.phone) ? false : (seen.add(e.phone), true)));
  if (!list.length) return { ok: 0, failed: 0, channel: "", configured: true };

  const { results, channel, configured } = await sendGuestThanksBatch(
    reservationId,
    list.map((e) => ({ entryId: e.id, phone: e.phone, variables: guestThanksVariables(g, e.name, e.token), fallbackText: guestThanksText(g, e.name, e.token) })),
  );
  if (!configured) return { ok: 0, failed: 0, channel, configured };

  const now = new Date();
  const okIds = Object.entries(results).filter(([, r]) => r.ok).map(([id]) => id);
  const failIds = Object.entries(results).filter(([, r]) => !r.ok).map(([id]) => id);
  if (okIds.length) await prisma.guestbookEntry.updateMany({ where: { id: { in: okIds } }, data: { thanksStatus: "sent", thanksAt: now } });
  if (failIds.length) await prisma.guestbookEntry.updateMany({ where: { id: { in: failIds } }, data: { thanksStatus: "failed" } });
  if (okIds.length && !g.thanksSentAt) await prisma.guestbook.update({ where: { id: g.id }, data: { thanksSentAt: now } });
  return { ok: okIds.length, failed: failIds.length, channel, configured };
}
