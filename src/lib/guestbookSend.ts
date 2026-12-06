import crypto from "crypto";
import type { GuestbookEntry, GuestbookThanksOrder } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrCreateGuestbook, ensureGuestbookTables, weddingStarted, type GuestbookWithReservation } from "@/lib/guestbook";
import { guestThanksText, guestThanksVariables, setupNoticeText, setupNoticeVariables } from "@/lib/guestbookText";
import { sendGuestThanksBatch, sendThanksSetupAlimtalk } from "@/lib/alimtalk";

/** 신랑신부가 직접 보내는 감사 인사 요금 (루리 결정 2026-12-06): 1명당 50원, 최소 1,000원 */
export const THANKS_PRICE = 50;
export const THANKS_MIN_AMOUNT = 1000;
/** 신랑신부 본인 번호로 보내는 무료 테스트 발송: 하루(한국 날짜) 3번 */
export const THANKS_TEST_PER_DAY = 3;

export const thanksAmount = (count: number) => (count > 0 ? Math.max(count * THANKS_PRICE, THANKS_MIN_AMOUNT) : 0);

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

const parseIds = (raw: string): string[] => {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** 결제가 끝난 주문(paid·sent)에 들어 있는 하객 줄 id */
async function paidEntryIds(guestbookId: string): Promise<Set<string>> {
  const orders = await prisma.guestbookThanksOrder.findMany({ where: { guestbookId, status: { in: ["paid", "sent"] } }, select: { entryIds: true } });
  return new Set(orders.flatMap((o) => parseIds(o.entryIds)));
}

/**
 * 보낼 하객 줄을 고른다. 같은 번호는 첫 줄만, 이미 받은 번호는 뺀다.
 *  - only: 이 줄들 안에서만 (결제한 주문의 하객)
 *  - exceptPaid: 이미 결제한 주문에 든 줄은 뺀다 (새 주문 만들 때)
 */
export async function pickThanksEntries(guestbookId: string, opts: { only?: string[]; exceptPaid?: boolean } = {}): Promise<GuestbookEntry[]> {
  const targets = await thanksTargets(guestbookId);
  const sentPhones = new Set(
    (await prisma.guestbookEntry.findMany({ where: { guestbookId, thanksStatus: "sent" }, select: { phone: true } })).map((e) => e.phone),
  );
  const only = opts.only ? new Set(opts.only) : null;
  const paid = opts.exceptPaid ? await paidEntryIds(guestbookId) : null;
  const seen = new Set<string>();
  return targets.filter((e) => {
    if (sentPhones.has(e.phone) || seen.has(e.phone)) return false;
    seen.add(e.phone);
    if (only && !only.has(e.id)) return false;
    if (paid && paid.has(e.id)) return false;
    return true;
  });
}

/** 고른 하객에게 감사 인사를 보내고 결과를 표시한다. */
async function sendThanksTo(g: GuestbookWithReservation, list: GuestbookEntry[]) {
  if (!list.length) return { ok: 0, failed: 0, channel: "", configured: true };
  const { results, channel, configured } = await sendGuestThanksBatch(
    g.reservationId,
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

/** 직원이 어드민에서 무료로 대신 보내기. 같은 번호에는 한 번만 보낸다. */
export async function sendGuestThanks(reservationId: string) {
  const g = await getOrCreateGuestbook(reservationId);
  return sendThanksTo(g, await pickThanksEntries(g.id));
}

// ---------- 신랑신부 직접 보내기 (축의 기록 방명록 메뉴) ----------

/** 한국 날짜 오늘 0시 (UTC Date) */
function kstMidnight(now = new Date()) {
  const day = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  return new Date(`${day}T00:00:00+09:00`);
}

export async function thanksTestLeft(reservationId: string) {
  const used = await prisma.messageLog.count({ where: { reservationId, kind: "하객 감사 테스트", createdAt: { gte: kstMidnight() } } });
  return Math.max(0, THANKS_TEST_PER_DAY - used);
}

/** 예약자 번호로 무료 테스트 발송 (하객 이름 자리에는 예약자 이름, 링크는 방명록 코드 → 감사 페이지 미리보기) */
export async function sendThanksTest(g: GuestbookWithReservation) {
  if ((await thanksTestLeft(g.reservationId)) <= 0) return { error: "test_limit" as const };
  const name = g.reservation.customer || "신랑신부";
  const { results, channel, configured } = await sendGuestThanksBatch(
    g.reservationId,
    [{ entryId: "test", phone: g.reservation.phone, variables: guestThanksVariables(g, name, g.code), fallbackText: guestThanksText(g, name, g.code) }],
    "하객 감사 테스트",
  );
  if (!configured) return { error: "not_configured" as const };
  const r = results.test;
  return { ok: Boolean(r?.ok), detail: r?.detail ?? "", channel, testLeft: await thanksTestLeft(g.reservationId) };
}

const newPaymentId = () => `gbt-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}`;

/** 결제 주문 만들기: 아직 결제·발송 안 된 하객 전원 */
export async function createThanksOrder(g: GuestbookWithReservation) {
  if (!weddingStarted(g.reservation)) return { error: "not_started" as const };
  const list = await pickThanksEntries(g.id, { exceptPaid: true });
  if (!list.length) return { error: "no_targets" as const };
  const order = await prisma.guestbookThanksOrder.create({
    data: { guestbookId: g.id, paymentId: newPaymentId(), entryIds: JSON.stringify(list.map((e) => e.id)), count: list.length, amount: thanksAmount(list.length) },
  });
  return {
    paymentId: order.paymentId,
    amount: order.amount,
    count: order.count,
    orderName: `웨딩버틀러 하객 감사 인사 ${order.count}명`,
    customerName: g.reservation.customer,
    customerPhone: g.reservation.phone,
  };
}

type OrderResult = { ok: number; failed: number; skipped: number; channel: string; configured: boolean };

function orderResult(o: GuestbookThanksOrder): OrderResult | null {
  try {
    return o.result ? (JSON.parse(o.result) as OrderResult) : null;
  } catch {
    return null;
  }
}

/**
 * 결제 확인 후 보내기. 홈페이지가 포트원에서 조회한 결제 상태·금액을 넘긴다.
 * 같은 결제로 두 번 오면 처음 결과를 돌려준다 (중복 발송 없음).
 */
export async function confirmThanksOrder(g: GuestbookWithReservation, paymentId: string, paid: { status: string; amount: number }) {
  await ensureGuestbookTables();
  const order = await prisma.guestbookThanksOrder.findFirst({ where: { guestbookId: g.id, paymentId } });
  if (!order) return { error: "not_found" as const };
  if (order.status !== "pending") return { status: order.status, count: order.count, amount: order.amount, result: orderResult(order) };
  if (paid.status !== "PAID") return { error: "not_paid" as const };
  if (paid.amount !== order.amount) return { error: "amount_mismatch" as const };

  const claimed = await prisma.guestbookThanksOrder.updateMany({ where: { id: order.id, status: "pending" }, data: { status: "paid", paidAt: new Date() } });
  if (!claimed.count) return { status: "paid", count: order.count, amount: order.amount, result: null };

  const ids = parseIds(order.entryIds);
  const list = await pickThanksEntries(g.id, { only: ids });
  const r = await sendThanksTo(g, list);
  const result: OrderResult = { ...r, skipped: ids.length - list.length };
  await prisma.guestbookThanksOrder.update({
    where: { id: order.id },
    // 솔라피 설정이 없으면 paid로 남겨 두고 나중에 [다시 보내기]로 보낸다
    data: { status: r.configured ? "sent" : "paid", sentAt: r.configured ? new Date() : null, result: JSON.stringify(result) },
  });
  return { status: r.configured ? "sent" : "paid", count: order.count, amount: order.amount, result };
}

/** 결제한 하객 중 아직 못 받은 사람(실패 포함)에게 무료로 다시 보내기 */
export async function resendPaidThanks(g: GuestbookWithReservation) {
  const list = await pickThanksEntries(g.id, { only: Array.from(await paidEntryIds(g.id)) });
  if (!list.length) return { error: "no_targets" as const };
  const r = await sendThanksTo(g, list);
  if (r.configured) {
    await prisma.guestbookThanksOrder.updateMany({ where: { guestbookId: g.id, status: "paid" }, data: { status: "sent", sentAt: new Date() } });
  }
  return r;
}

/** 방명록 메뉴·어드민에 보여 줄 감사 인사 요약 (하객 번호는 넣지 않는다) */
export async function thanksSummary(g: GuestbookWithReservation, viewer: "customer" | "admin") {
  await ensureGuestbookTables();
  const [targets, resend, sentCount, failedCount, orders, testLeft] = await Promise.all([
    pickThanksEntries(g.id, { exceptPaid: true }),
    paidEntryIds(g.id).then((ids) => pickThanksEntries(g.id, { only: Array.from(ids) })),
    prisma.guestbookEntry.count({ where: { guestbookId: g.id, thanksStatus: "sent" } }),
    prisma.guestbookEntry.count({ where: { guestbookId: g.id, thanksStatus: "failed" } }),
    prisma.guestbookThanksOrder.findMany({ where: { guestbookId: g.id }, orderBy: { createdAt: "desc" }, take: 20 }),
    thanksTestLeft(g.reservationId),
  ]);
  const pending = orders.find((o) => o.status === "pending" && Date.now() - o.createdAt.getTime() < 30 * 60 * 1000);
  return {
    price: THANKS_PRICE,
    minAmount: THANKS_MIN_AMOUNT,
    targetCount: targets.length,
    amount: thanksAmount(targets.length),
    sentCount,
    failedCount,
    resendCount: resend.length,
    testLeft,
    testPerDay: THANKS_TEST_PER_DAY,
    pendingPaymentId: pending?.paymentId ?? null,
    orders: orders
      .filter((o) => o.status !== "pending")
      .map((o) => ({ paymentId: o.paymentId, count: o.count, amount: o.amount, status: o.status, paidAt: o.paidAt?.toISOString() ?? null, sentAt: o.sentAt?.toISOString() ?? null, result: orderResult(o) })),
    ...(viewer === "customer" ? { payerName: g.reservation.customer, payerPhone: g.reservation.phone } : {}),
  };
}
