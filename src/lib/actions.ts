"use server";

import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { calcConfirm, envelopeModeName, eventDiscount, isEnvelopeMode, isPaymentType, isSide, onsiteAmount, paymentTypeName, planBaseOf, won } from "@/lib/pricing";
import { formatWishDateLabel, isWeddingPast } from "@/lib/format";
import { getInquiry, updateInquiries } from "@/lib/inquiries";
import { sendConfirmAlimtalk, sendReminderAlimtalk } from "@/lib/alimtalk";
import { sendSetupNotice } from "@/lib/guestbookSend";
import { sendNewReservationKakaoWorkNotice } from "@/lib/kakaowork";
import { requestPaymentCancel } from "@/lib/paymentCancel";
import { claimCancel, finishCancel, releaseCancel } from "@/lib/cancel";
import { cancelPaymentLinkById, sendPaymentLinkFor, type SendLinkOptions } from "@/lib/paymentLink";
import { cancelReceipt, receiveCash, retryReceipt, type ReceiveInput } from "@/lib/cashReceipt";

import { backfillConfirmedEvents, missingCalendarEnv, syncReservationEvent } from "@/lib/googleCalendar";
import { logError } from "@/lib/errorLog";
async function requireSession() {
  const session = await getServerSession(authOptions);
  if (!session) throw new Error("로그인이 필요합니다.");
  return session;
}

const PAST_MESSAGE = "예식 일시가 지난 예약은 변경·취소할 수 없습니다.";

/** 예식 일시가 지난(취소되지 않은) 예약인지. 상세 화면 버튼 잠금과 같은 기준 */
function isPast(r: { status: string; confirmDate: string; confirmTime: string }) {
  return r.status !== "취소" && isWeddingPast(r.confirmDate, r.confirmTime);
}

async function assertNotPast(id: string) {
  const r = await prisma.reservation.findUniqueOrThrow({ where: { id }, select: { status: true, confirmDate: true, confirmTime: true } });
  if (isPast(r)) throw new Error(PAST_MESSAGE);
}

function revalidateAll() {
  revalidatePath("/reservations");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
}

export interface ConfirmFieldsInput {
  date: string;
  time: string;
  venue: string;
  butlers: number;
  extraGuests: number;
  discount: number;
  hours: string;
  note: string;
  paidAmount: number;
  paymentType: string;
  travelFee: number;
  envelopeMode: string;
}

export async function saveConfirmFields(id: string, fields: ConfirmFieldsInput) {
  await requireSession();
  await assertNotPast(id);
  // 확정된 예약은 재협의로 되돌린 뒤에만 고칠 수 있다
  await prisma.reservation.updateMany({
    where: { id, status: { not: "확정" } },
    data: {
      confirmDate: fields.date,
      confirmTime: fields.time,
      confirmVenue: fields.venue,
      confirmButlers: fields.butlers,
      confirmExtraGuests: fields.extraGuests,
      confirmDiscount: fields.discount,
      confirmHours: fields.hours,
      confirmNote: fields.note,
      paidAmount: fields.paidAmount,
      paymentType: isPaymentType(fields.paymentType) ? fields.paymentType : "",
      confirmTravelFee: Math.max(0, Math.floor(fields.travelFee || 0)),
      envelopeMode: isEnvelopeMode(fields.envelopeMode) ? fields.envelopeMode : "",
    },
  });
  revalidateAll();
}

export async function confirmReservation(id: string, fields: ConfirmFieldsInput) {
  await requireSession();
  const existing = await prisma.reservation.findUniqueOrThrow({ where: { id } });
  if (isPast(existing)) return { message: PAST_MESSAGE, alimtalk: null };
  const wasConfirmed = existing.status === "확정";

  const updated = await prisma.reservation.update({
    where: { id },
    data: {
      status: "확정",
      confirmDate: fields.date,
      confirmTime: fields.time,
      confirmVenue: fields.venue,
      confirmButlers: fields.butlers,
      confirmExtraGuests: fields.extraGuests,
      confirmDiscount: fields.discount,
      confirmHours: fields.hours,
      confirmNote: fields.note,
      paidAmount: fields.paidAmount,
      paymentType: isPaymentType(fields.paymentType) ? fields.paymentType : "",
      confirmTravelFee: Math.max(0, Math.floor(fields.travelFee || 0)),
      envelopeMode: isEnvelopeMode(fields.envelopeMode) ? fields.envelopeMode : "",
    },
  });

  const price = calcConfirm({ plan: updated.confirmPlan, butlers: updated.confirmButlers, extraGuests: updated.confirmExtraGuests, discount: updated.confirmDiscount, baseOverride: updated.requestedTotal, travelFee: updated.confirmTravelFee });
  const result = await sendConfirmAlimtalk({
    reservationId: updated.id,
    customer: updated.customer,
    couple: updated.couple,
    phone: updated.phone,
    wishDateLabel: formatWishDateLabel(updated.confirmDate, updated.confirmTime),
    venueLabel: updated.confirmVenue,
    guestsLabel: updated.guestsLabel,
    requestedPlan: updated.confirmPlan,
    planAmount: planBaseOf(updated),
    paidAmount: updated.paidAmount,
    confirmAmount: price.total,
    balanceAmount: Math.max(0, price.total - updated.paidAmount),
  });
  await prisma.reservation.update({ where: { id }, data: { alimtalkAt: new Date() } });

  // 운영자 구글 캘린더에 예식 1시간 전 일정을 만들거나(재확정이면) 고친다. 실패해도 확정은 유지된다.
  const calendar = await syncReservationEvent(updated);

  // 신랑신부에게 QR 방명록·감사 인사 페이지의 사진·문구 올리기 안내를 한 번 보낸다. 실패해도 확정은 유지된다.
  const setup = await sendSetupNotice(updated.id).catch((e) => {
    logError(`[guestbook] setup notice failed for ${updated.id}`, e);
    return { sent: false, detail: "전송 실패" };
  });

  // 운영팀 카카오워크 알림방(신규 예약 알림과 같은 방)에도 확정 사실을 알린다. 실패해도 확정은 유지된다.
  const onsite = onsiteAmount(price.total, updated.paidAmount);
  await sendNewReservationKakaoWorkNotice(
    [
      `${wasConfirmed ? "확정 내용 변경" : "예약 확정"} (${updated.id})`,
      `고객: ${updated.customer} (${updated.couple}) · ${updated.phone}`,
      `예식: ${formatWishDateLabel(updated.confirmDate, updated.confirmTime)} · ${updated.confirmVenue}`,
      `플랜: ${updated.confirmPlan} · 버틀러 ${updated.confirmButlers}명${price.travelFee ? ` · 출장비 ${won(price.travelFee)}${updated.travelRegion ? ` (${updated.travelRegion})` : ""}` : ""} · 봉투 ${envelopeModeName(updated.envelopeMode)}`,
      `결제: ${paymentTypeName(updated.paymentType, updated.paidAmount, price.total)} · 결제 ${won(updated.paidAmount)} · 현장(현금) ${won(onsite)}`,
      `고객 알림톡: ${result.detail}`,
      `구글 캘린더: ${calendar.detail}`,
      `감사 페이지 안내: ${setup.detail}`,
    ].join("\n")
  );

  revalidateAll();
  const calendarNote = calendar.ok ? "" : ` (구글 캘린더 ${calendar.detail})`;
  return {
    message: wasConfirmed
      ? `확정 내용이 저장되었습니다.${calendarNote}`
      : `${updated.customer} 님 예약이 확정되어 캘린더에 등록되었습니다.${calendarNote}`,
    alimtalk: result,
  };
}

/** 캘린더 화면 [지금 다시 등록]: 예식 전인데 구글 캘린더에 없는 확정 예약을 바로 등록하고 결과를 그대로 보여 준다 */
export async function syncGoogleCalendarNow() {
  await requireSession();
  const missing = missingCalendarEnv();
  if (missing.length) return { ok: false, message: `환경변수 없음: ${missing.join(", ")}` };
  const r = await backfillConfirmedEvents(true);
  revalidatePath("/calendar");
  if (!r.created && !r.failed) return { ok: true, message: "예식 전 확정 예약이 없습니다." };
  if (!r.failed) return { ok: true, message: `${r.created}건 등록·갱신했습니다.` };
  return { ok: false, message: `${r.created}건 등록·갱신, ${r.failed}건 실패 — ${r.firstError}` };
}

/** 확정된 예약을 협의중으로 되돌려 확정 내용을 다시 고칠 수 있게 한다 */
export async function reopenReservation(id: string) {
  await requireSession();
  await assertNotPast(id);
  const { count } = await prisma.reservation.updateMany({ where: { id, status: "확정" }, data: { status: "협의중" } });
  revalidateAll();
  return { message: count ? "재협의 상태로 바꿨습니다. 내용을 고친 뒤 다시 확정해 주세요." : "확정된 예약이 아닙니다." };
}

export async function holdReservation(id: string) {
  await requireSession();
  await assertNotPast(id);
  const updated = await prisma.reservation.update({ where: { id }, data: { status: "협의중" } });
  revalidateAll();
  return { message: "협의 중 상태로 변경했습니다.", id: updated.id };
}

export type CancelResult =
  | { ok: true; message: string }
  | { ok: false; needsNoPaymentConfirm: boolean; message: string };

// 예약 취소. 기본은 홈페이지를 통해 이니시스 결제를 refundAmount만큼(결제금액 이상이면 전액) 취소한 뒤
// 상태를 "취소"로 바꾸고 고객에게 취소 알림톡을 보낸다. refundAmount가 0이면 결제취소 없이 예약만 취소한다.
// 홈페이지에 결제 완료 기록이 없으면(수동 등록 건 등) needsNoPaymentConfirm으로 알려 주고,
// 운영자가 다시 확인하면 skipPayment로 결제취소 없이 예약만 취소한다.
export async function cancelReservation(id: string, reason: string, skipPayment = false, refundAmount?: number): Promise<CancelResult> {
  await requireSession();
  const trimmed = reason.trim();
  if (!trimmed) return { ok: false, needsNoPaymentConfirm: false, message: "취소 사유를 입력해 주세요." };

  const existing = await prisma.reservation.findUniqueOrThrow({ where: { id } });
  if (existing.status === "취소") return { ok: false, needsNoPaymentConfirm: false, message: "이미 취소된 예약입니다." };
  if (isPast(existing)) return { ok: false, needsNoPaymentConfirm: false, message: PAST_MESSAGE };

  const wanted = refundAmount === undefined ? existing.paidAmount : Math.max(0, Math.floor(refundAmount));
  if (!(await claimCancel(id))) return { ok: false, needsNoPaymentConfirm: false, message: "이 예약의 취소가 이미 진행 중입니다. 잠시 후 새로고침해 주세요." };
  let refunded = 0;
  let paymentCancelled = false;
  if (!skipPayment && wanted > 0) {
    const result = await requestPaymentCancel(id, trimmed, { amount: wanted, requester: "ADMIN" });
    if (result.state !== "cancelled") await releaseCancel(id);
    if (result.state === "error") return { ok: false, needsNoPaymentConfirm: false, message: result.message };
    if (result.state === "no_payment") return { ok: false, needsNoPaymentConfirm: true, message: result.message };
    refunded = result.refundAmount;
    paymentCancelled = true;
  }

  const { alimtalk } = await finishCancel(existing, { reason: trimmed, refundAmount: refunded, paymentCancelled, by: "admin" });
  revalidateAll();
  return {
    ok: true,
    message: `${paymentCancelled ? `예약을 취소하고 이니시스에 ${won(refunded)} 결제취소를 요청했습니다.` : "예약을 취소했습니다."} (취소 알림톡 ${alimtalk})`,
  };
}

export async function addNote(id: string, text: string) {
  await requireSession();
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, message: "협의 내용을 입력해 주세요." };

  const existing = await prisma.reservation.findUniqueOrThrow({ where: { id } });
  await prisma.note.create({ data: { reservationId: id, text: trimmed } });
  if (existing.status === "신규요청") {
    await prisma.reservation.update({ where: { id }, data: { status: "협의중" } });
  }
  revalidateAll();
  return { ok: true, message: "고객 요청 기록이 추가되었습니다." };
}

export interface NewReservationInput {
  customer: string;
  couple: string;
  side?: string;
  phone: string;
  /** 예식 날짜 "YYYY-MM-DD" (필수), 시간 "HH:MM" (미정이면 "") */
  date: string;
  time: string;
  venueLabel: string;
  guestsLabel: string;
  memo: string;
  requestedPlan: string;
  paymentType?: string;
  /** 문의에서 가져온 예약이면 그 문의 id — 등록 후 처리완료로 표시한다 */
  inquiryId?: string;
  /** 있으면 등록 직후 고객에게 결제 링크를 보낸다 */
  paymentLink?: { amount: number; days: number };
}

function generateId() {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `WB-${datePart}-${suffix}`;
}

export async function createReservation(input: NewReservationInput) {
  await requireSession();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error("예식 날짜를 골라 주세요.");
  const time = /^\d{2}:\d{2}$/.test(input.time) ? input.time : "";
  const id = generateId();
  const now = new Date();
  const created = await prisma.reservation.create({
    data: {
      id,
      customer: input.customer,
      couple: input.couple,
      side: isSide(input.side) ? input.side : "",
      phone: input.phone,
      requestedAt: now,
      wishDateLabel: formatWishDateLabel(input.date, time).trim(),
      venueLabel: input.venueLabel,
      guestsLabel: input.guestsLabel,
      memo: input.memo,
      status: "신규요청",
      requestedPlan: input.requestedPlan,
      confirmPlan: input.requestedPlan,
      confirmDate: input.date,
      confirmTime: time,
      confirmVenue: input.venueLabel,
      confirmButlers: 2,
      confirmExtraGuests: 0,
      // 연말 이벤트 기간 예식은 정가와 이벤트가의 차액을 할인으로 넣어 둔다.
      confirmDiscount: eventDiscount(input.requestedPlan, input.date),
      confirmHours: "",
      confirmNote: "",
      paidAmount: 0,
      paymentType: isPaymentType(input.paymentType) ? input.paymentType : "",
    },
  });
  if (input.inquiryId) await markInquiryBooked(input.inquiryId, id);
  const link = input.paymentLink
    ? await sendPaymentLinkFor(created, { ...input.paymentLink, paymentType: input.paymentType ?? "" })
    : null;
  revalidateAll();
  return { id, linkMessage: link?.message ?? null };
}

// 문의에서 가져와 만든 예약: 그 문의를 처리완료로 바꾸고 메모에 예약번호를 남긴다. 실패해도 예약은 유지한다.
async function markInquiryBooked(inquiryId: string, reservationId: string) {
  try {
    const inquiry = await getInquiry(inquiryId);
    if (!inquiry) return;
    const memo = [inquiry.admin_memo?.trim(), `예약 ${reservationId} 등록`].filter(Boolean).join("\n");
    await updateInquiries([inquiry.id], { admin_memo: memo, ...(inquiry.handled_at ? {} : { handled_at: new Date().toISOString() }) });
    revalidatePath("/inquiries");
  } catch (err) {
    logError(`[createReservation] failed to mark inquiry ${inquiryId} for ${reservationId}`, err);
  }
}

/** 새 예약 등록 화면: 그 날 이미 잡힌 예식 시각 (취소 제외) */
export async function bookedTimes(date: string): Promise<string[]> {
  await requireSession();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const rows = await prisma.reservation.findMany({ where: { confirmDate: date, status: { not: "취소" } }, select: { confirmTime: true } });
  return Array.from(new Set(rows.map((r) => r.confirmTime).filter(Boolean))).sort();
}

export async function sendPaymentLink(id: string, opts: SendLinkOptions) {
  await requireSession();
  const r = await prisma.reservation.findUniqueOrThrow({ where: { id } });
  if (isPast(r)) return { ok: false, message: "예식 일시가 지난 예약에는 결제 링크를 보낼 수 없습니다." };
  // 차액 청구 옵션은 차액 청구 카드(extraGuest.ts)만 쓴다
  const res = await sendPaymentLinkFor(r, { amount: opts.amount, paymentType: opts.paymentType, days: opts.days, discountRate: opts.discountRate });
  revalidateAll();
  return res;
}

export async function cancelPaymentLink(linkId: string) {
  await requireSession();
  const link = await prisma.paymentLink.findUnique({ where: { id: linkId }, select: { reservation: { select: { status: true, confirmDate: true, confirmTime: true } } } });
  if (link && isPast(link.reservation)) return { ok: false, message: "예식 일시가 지난 예약의 결제 링크는 바꿀 수 없습니다." };
  const res = await cancelPaymentLinkById(linkId);
  revalidateAll();
  return res;
}

/** 현장(현금) 잔액을 현금으로 받았을 때: 결제한 금액에 더하고, 원하면 현금영수증을 발급한다. */
export async function receiveCashPayment(id: string, input: ReceiveInput) {
  await requireSession();
  const r = await prisma.reservation.findUniqueOrThrow({ where: { id }, select: { status: true } });
  if (r.status === "취소") return { ok: false, message: "취소된 예약에는 쓸 수 없습니다." };
  const res = await receiveCash(id, input);
  revalidateAll();
  return res;
}

export async function retryCashReceipt(receiptId: string) {
  await requireSession();
  const res = await retryReceipt(receiptId);
  revalidateAll();
  return res;
}

export async function cancelCashReceiptAction(receiptId: string) {
  await requireSession();
  const res = await cancelReceipt(receiptId);
  revalidateAll();
  return res;
}

export async function resendAlimtalk(id: string) {
  await requireSession();
  const r = await prisma.reservation.findUniqueOrThrow({ where: { id } });
  if (isPast(r)) return { message: PAST_MESSAGE };
  const price = calcConfirm({ plan: r.confirmPlan, butlers: r.confirmButlers, extraGuests: r.confirmExtraGuests, discount: r.confirmDiscount, baseOverride: r.requestedTotal, travelFee: r.confirmTravelFee });
  const result = await sendConfirmAlimtalk({
    reservationId: r.id,
    customer: r.customer,
    couple: r.couple,
    phone: r.phone,
    wishDateLabel: formatWishDateLabel(r.confirmDate, r.confirmTime),
    venueLabel: r.confirmVenue,
    guestsLabel: r.guestsLabel,
    requestedPlan: r.confirmPlan,
    planAmount: planBaseOf(r),
    paidAmount: r.paidAmount,
    confirmAmount: price.total,
    balanceAmount: Math.max(0, price.total - r.paidAmount),
  });
  await prisma.reservation.update({ where: { id }, data: { alimtalkAt: new Date() } });
  revalidateAll();
  return { message: result.sent ? "확정 알림톡을 재발송했습니다." : `확정 알림톡 재발송 요청을 기록했습니다 (${result.detail}).` };
}

/** 수동 발송 양식. 결제 링크·취소는 금액이 따로 정해지므로 각자의 화면에서 보낸다. */
type ManualAlimtalkKey = "confirm" | "remind7d" | "remindDay";

/** 고른 양식의 알림톡을 이 예약의 고객에게 지금 보낸다(발송 이력과 상관없이). 결과는 예약 상세의 발송 내역에 남는다. */
export async function sendAlimtalkManually(id: string, key: ManualAlimtalkKey): Promise<{ message: string }> {
  await requireSession();
  const r = await prisma.reservation.findUniqueOrThrow({ where: { id } });
  if (r.status === "취소") return { message: "취소된 예약에는 보낼 수 없습니다." };
  if (isPast(r)) return { message: PAST_MESSAGE };
  if (key === "confirm") return resendAlimtalk(id);

  const price = calcConfirm({ plan: r.confirmPlan, butlers: r.confirmButlers, extraGuests: r.confirmExtraGuests, discount: r.confirmDiscount, baseOverride: r.requestedTotal, travelFee: r.confirmTravelFee });
  const res = await sendReminderAlimtalk(key === "remind7d" ? "7d" : "day", {
    reservationId: r.id,
    customer: r.customer,
    couple: r.couple,
    phone: r.phone,
    wishDateLabel: formatWishDateLabel(r.confirmDate, r.confirmTime),
    venueLabel: r.confirmVenue,
    guestsLabel: r.guestsLabel,
    requestedPlan: r.confirmPlan,
    planAmount: planBaseOf(r),
    paidAmount: r.paidAmount,
    confirmAmount: price.total,
    balanceAmount: Math.max(0, price.total - r.paidAmount),
    butlers: r.confirmButlers,
  });
  revalidateAll();
  return { message: res.sent ? "알림톡을 보냈습니다." : `알림톡을 보내지 못했습니다 (${res.detail}).` };
}
