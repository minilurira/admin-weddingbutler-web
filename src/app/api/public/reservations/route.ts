import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { prisma } from "@/lib/prisma";
import { ENVELOPE_MODE_NAME, PAYMENT_TYPES, PLANS, SPECIAL_PLAN, calcConfirm, eventDiscount, isEnvelopeMode, isPaymentType, onsiteAmount, planMeta, sideFromHomepage, won } from "@/lib/pricing";
import { formatWishDateLabel } from "@/lib/format";
import { sendNewReservationAlimtalk } from "@/lib/alimtalk";
import { sendNewReservationKakaoWorkNotice } from "@/lib/kakaowork";

import { logError } from "@/lib/errorLog";
import { saveReservationSource } from "@/lib/reservationSource";
import { saveReservationEmail } from "@/lib/reservationEmail";
import { safeEqual } from "@/lib/safeEqual";
export const dynamic = "force-dynamic";

interface IncomingBody {
  externalId?: string;
  customer?: string;
  couple?: string;
  side?: string; // "groom" | "bride" | "both"
  phone?: string;
  email?: string; // 고객이 입력한 이메일
  weddingDate?: string; // "YYYY-MM-DD"
  weddingTime?: string; // "HH:MM"
  venue?: string;
  guestCount?: number;
  plan?: string;
  memo?: string;
  customerMemo?: string; // 고객이 직접 남긴 메모(선택)
  source?: string; // 고객이 고른 유입 경로(선택)
  paidAmount?: number;
  paymentType?: string; // "deposit" | "full"
  extraButlers?: number;
  totalAmount?: number; // 홈페이지가 계산한 총 금액(기본 요금 + 추가 버틀러)
  onsiteAmount?: number; // 홈페이지가 안내한 현장결제 금액
  region?: string; // 예식장 지역 이름(예: "부산")
  travelFee?: number; // 지역 출장비 (totalAmount에 포함돼 있다)
  envelopeMode?: string; // "sealed" | "opened"
}

function unauthorized() {
  return NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

function generateId() {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `WB-${datePart}-${suffix}`;
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.RESERVATION_API_KEY;
  if (!apiKey) {
    logError("[api/public/reservations] RESERVATION_API_KEY is not set on the server — refusing all requests.");
    return NextResponse.json({ error: "server not configured" }, { status: 500 });
  }

  const auth = req.headers.get("authorization") ?? "";
  const providedKey = auth.startsWith("Bearer ") ? auth.slice(7) : req.headers.get("x-api-key");
  if (!safeEqual(providedKey, apiKey)) return unauthorized();

  let body: IncomingBody;
  try {
    body = await req.json();
  } catch {
    return badRequest("invalid JSON body");
  }

  const { externalId, customer, couple, side, phone, email, weddingDate, weddingTime, venue, guestCount, plan, memo, customerMemo, source, paidAmount, paymentType, extraButlers, totalAmount, onsiteAmount: sentOnsite, region, travelFee, envelopeMode } = body;

  if (!customer?.trim()) return badRequest("customer is required");
  if (!couple?.trim()) return badRequest("couple is required");
  if (!phone?.trim()) return badRequest("phone is required");
  if (!weddingDate || !/^\d{4}-\d{2}-\d{2}$/.test(weddingDate)) return badRequest("weddingDate must be YYYY-MM-DD");
  if (!weddingTime || !/^\d{2}:\d{2}$/.test(weddingTime)) return badRequest("weddingTime must be HH:MM");
  if (!venue?.trim()) return badRequest("venue is required");
  if (typeof guestCount !== "number" || guestCount < 0) return badRequest("guestCount must be a non-negative number");
  if (!plan || !PLANS.some((p) => p.key === plan)) {
    return badRequest(`plan must be one of: ${PLANS.map((p) => p.key).join(", ")}`);
  }

  // 스페셜은 요금표가 없어서 홈페이지가 보내는 총액이 곧 기본 요금이다
  if (plan === SPECIAL_PLAN && !(typeof totalAmount === "number" && totalAmount > 0)) return badRequest("totalAmount is required for the 스페셜 plan");

  const id = externalId?.trim() || generateId();

  const existing = await prisma.reservation.findUnique({ where: { id } });
  if (existing) {
    // Idempotent: a retried delivery of the same externalId returns the existing record instead of erroring.
    return NextResponse.json({ id: existing.id, status: existing.status, alreadyExists: true }, { status: 200 });
  }

  const meta = planMeta(plan);
  const estimatedExtraGuests = Math.max(0, guestCount - meta.guestLimit);
  const resolvedPaidAmount = typeof paidAmount === "number" && paidAmount >= 0 ? paidAmount : 0;
  const resolvedPaymentType = isPaymentType(paymentType) ? paymentType : "";
  const resolvedExtraButlers = typeof extraButlers === "number" && extraButlers > 0 ? Math.floor(extraButlers) : 0;
  const butlers = meta.butlers + resolvedExtraButlers;
  const resolvedTravelFee = typeof travelFee === "number" && travelFee > 0 ? Math.floor(travelFee) : 0;
  const resolvedRegion = typeof region === "string" ? region.trim().slice(0, 40) : "";
  const resolvedEnvelope = isEnvelopeMode(envelopeMode) ? envelopeMode : "";
  // 홈페이지가 금액을 보내면 그대로 쓴다: 홈페이지 총액에는 초과 식권이 없으므로(당일 실제 매수로
  // 현장 정산) 추가 하객은 0으로 두고, 어드민 계산과 차이(테스트 결제 등)는 할인 금액으로 맞춘다.
  const useHomepageAmounts = typeof totalAmount === "number" && totalAmount >= 0;
  const extraGuests = useHomepageAmounts ? 0 : estimatedExtraGuests;
  const computedTotal = calcConfirm({ plan, butlers, extraGuests, discount: 0, baseOverride: plan === SPECIAL_PLAN ? totalAmount : undefined, travelFee: resolvedTravelFee }).total;
  const discount = useHomepageAmounts ? Math.max(0, computedTotal - totalAmount) : 0;
  const total = computedTotal - discount;
  const onsite =
    useHomepageAmounts && typeof sentOnsite === "number" && sentOnsite >= 0
      ? sentOnsite
      : onsiteAmount(total, resolvedPaidAmount);
  const resolvedCustomerMemo = typeof customerMemo === "string" ? customerMemo.trim().slice(0, 500) : "";
  // 연말 이벤트 기간 예식은 홈페이지가 이벤트가로 받으므로, 정가와의 차액이 할인 금액으로 들어온다.
  const evDiscount = useHomepageAmounts ? eventDiscount(plan, weddingDate) : 0;
  const memoParts = [
    memo?.trim() ?? "",
    resolvedExtraButlers ? `버틀러 추가 ${resolvedExtraButlers}명` : "",
    resolvedTravelFee ? `출장비 ${won(resolvedTravelFee)} (${resolvedRegion || "지역"})` : "",
    evDiscount > 0 && discount >= evDiscount ? `연말 이벤트가 적용 (−${won(evDiscount)})` : "",
  ].filter(Boolean);

  const created = await prisma.reservation.create({
    data: {
      id,
      customer: customer.trim(),
      couple: couple.trim(),
      side: sideFromHomepage(side),
      phone: phone.trim(),
      requestedAt: new Date(),
      wishDateLabel: formatWishDateLabel(weddingDate, weddingTime),
      venueLabel: venue.trim(),
      guestsLabel: `약 ${guestCount}명`,
      memo: memoParts.join(" · "),
      customerMemo: resolvedCustomerMemo,
      status: "신규요청",
      requestedPlan: plan,
      confirmPlan: plan,
      confirmDate: weddingDate,
      confirmTime: weddingTime,
      confirmVenue: venue.trim(),
      confirmButlers: butlers,
      confirmExtraGuests: extraGuests,
      confirmDiscount: discount,
      confirmHours: "",
      confirmNote: "",
      paidAmount: resolvedPaidAmount,
      paymentType: resolvedPaymentType,
      requestedTotal: useHomepageAmounts ? totalAmount : 0,
      requestedExtraButlers: resolvedExtraButlers,
      travelRegion: resolvedRegion,
      confirmTravelFee: resolvedTravelFee,
      envelopeMode: resolvedEnvelope,
    },
  });

  if (typeof email === "string") await saveReservationEmail(created.id, email).catch((e) => logError("[api/public/reservations] save email failed", e));
  if (typeof source === "string") await saveReservationSource(created.id, source).catch((e) => logError("[api/public/reservations] save source failed", e));

  // waitUntil keeps the serverless function alive for these until they settle,
  // since the platform can freeze execution right after the response below is
  // sent — a bare fire-and-forget call here can get cut off mid-flight.
  waitUntil(
    sendNewReservationAlimtalk({
      reservationId: created.id,
      customer: created.customer,
      couple: created.couple,
      phone: created.phone,
      wishDateLabel: created.wishDateLabel,
      venueLabel: created.venueLabel,
      guestsLabel: created.guestsLabel,
      requestedPlan: created.requestedPlan,
      planAmount: total,
      paidAmount: created.paidAmount,
      confirmAmount: total,
      balanceAmount: onsite,
    })
  );

  waitUntil(
    sendNewReservationKakaoWorkNotice(
      [
        `신규 예약 신청 (${created.id})`,
        `고객: ${created.customer} (${created.couple})${created.side ? ` · ${created.side}` : ""} · ${created.phone}`,
        `예식: ${created.wishDateLabel} · ${resolvedRegion ? `${resolvedRegion} · ` : ""}${created.venueLabel}`,
        `플랜: ${created.requestedPlan}${resolvedExtraButlers ? ` (버틀러 추가 ${resolvedExtraButlers}명)` : ""}${resolvedTravelFee ? ` · 출장비 ${won(resolvedTravelFee)}` : ""}${resolvedEnvelope ? ` · ${ENVELOPE_MODE_NAME[resolvedEnvelope]}` : ""}`,
        `결제: ${resolvedPaymentType ? PAYMENT_TYPES[resolvedPaymentType].name : "유형 미지정"} · 결제 ${won(created.paidAmount)} · 현장(현금) ${won(onsite)}`,
        ...(created.customerMemo ? [`메모: ${created.customerMemo}`] : []),
        ...(typeof source === "string" && source.trim() ? [`유입 경로: ${source.trim().slice(0, 60)}`] : []),
      ].join("\n")
    )
  );

  return NextResponse.json({ id: created.id, status: created.status }, { status: 201 });
}
