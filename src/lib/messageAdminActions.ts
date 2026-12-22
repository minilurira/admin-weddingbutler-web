"use server";

import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ensureMessageLogTable, recordMessage, type MessageKind } from "@/lib/messageLog";
import { loadTemplate, renderTemplate } from "@/lib/messageView";
import { parseVars, resultOf, targetOf, weddingLabel, type MessageResult, type MessageTarget } from "@/lib/messageList";
import { confirmTotalOf, PAYMENT_TYPES, resolvePaymentType, won } from "@/lib/pricing";
import { isWeddingPast } from "@/lib/format";
import { resendAlimtalk, sendAlimtalkManually } from "@/lib/actions";
import { resendStaffNotice, sendDayBeforeNotice } from "@/lib/assignActions";
import { resendInviteAction } from "@/lib/butlerInviteActions";
import { resendSetupNotice } from "@/lib/guestbookActions";
import { sendRecordLink } from "@/lib/recordActions";
import { sendClaimLinkAlimtalk, sendHandoverRequestAlimtalk, sendPaymentLinkAlimtalk } from "@/lib/alimtalk";
import { handoverRequestText, handoverRequestVariables } from "@/lib/handoverText";
import { sendSmsWithGroup } from "@/lib/sms";
import { ensureInviteTable } from "@/lib/butlerInvite";

// 알림톡·문자 내역 메뉴의 상세 패널과 [다시 보내기] (2026-12-06).
// 다시 보내기는 각 화면에 이미 있는 발송 기능을 그대로 쓴다. 결과는 발송 내역에 새 줄로 쌓인다.

async function guard() {
  const session = await getServerSession(authOptions);
  if (!session) throw new Error("로그인이 필요합니다.");
}

export interface MessageDetail {
  id: string;
  kind: string;
  channel: string;
  target: MessageTarget;
  result: MessageResult;
  detail: string;
  createdAt: string;
  recipient: string;
  who: string;
  /** 받은 메시지 본문. 템플릿을 못 불러오면 채운 값 목록 */
  text: string;
  reservation: null | {
    id: string;
    customer: string;
    couple: string;
    phone: string;
    wedding: string;
    venue: string;
    plan: string;
    side: string;
    status: string;
    payment: string;
    butlers: string;
  };
  /** 다시 보낼 수 있으면 null, 아니면 이유 */
  resendBlocked: string | null;
}

const AUTO_KINDS = new Set(["7일 전 안내", "당일 안내", "버틀러 1일 전 안내"]);

async function findShiftId(reservationId: string, butlerId: string | undefined) {
  if (!butlerId) return null;
  const s = await prisma.butlerShift.findFirst({ where: { reservationId, butlerId }, select: { id: true } });
  return s?.id ?? null;
}

async function findOpenLink(reservationId: string, vars: Record<string, string>, content: string) {
  const links = await prisma.paymentLink.findMany({ where: { reservationId, status: "sent", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  const hay = `${JSON.stringify(vars)} ${content}`;
  return links.find((l) => l.url && (hay.includes(l.url) || hay.includes(l.url.replace(/^https?:\/\//, "")))) ?? null;
}

/** 다시 보낼 수 없는 이유. 보낼 수 있으면 null */
async function blockedReason(log: { kind: string; reservationId: string; variables: string; content: string }, r: { status: string; confirmDate: string; confirmTime: string } | null): Promise<string | null> {
  if (log.kind === "스페셜 링크") return "예약 리스트 > 새 예약 등록 > 스페셜에서 다시 보내 주세요.";
  if (!r) return "예약이 지워져 다시 보낼 수 없어요.";
  if (r.status === "취소" && log.kind !== "예약 취소") return "취소된 예약이라 다시 보낼 수 없어요.";
  const vars = parseVars(log.variables);
  const past = isWeddingPast(r.confirmDate, r.confirmTime);
  switch (log.kind) {
    case "예약 확정":
    case "7일 전 안내":
    case "당일 안내":
      if (r.status !== "확정") return "확정된 예약에만 보낼 수 있어요.";
      return past ? "예식이 지난 예약이라 다시 보낼 수 없어요." : null;
    case "버틀러 업무 배정":
    case "버틀러 1일 전 안내":
      if (past) return "예식이 지난 예약이라 다시 보낼 수 없어요.";
      return (await findShiftId(log.reservationId, vars._butlerId)) ? null : "지금은 이 버틀러가 배정돼 있지 않아요.";
    case "버틀러 참석 문의": {
      await ensureInviteTable();
      const inv = vars._butlerId
        ? await prisma.butlerInvite.findFirst({ where: { reservationId: log.reservationId, butlerId: vars._butlerId, status: "pending" }, orderBy: { createdAt: "desc" } })
        : null;
      return inv ? null : "응답 대기 중인 참석 문의가 없어요.";
    }
    case "감사 페이지 안내":
      return r.status === "확정" ? null : "확정된 예약에만 보낼 수 있어요.";
    case "인계받을 분 안내":
      if (r.status !== "확정") return "확정된 예약에만 보낼 수 있어요.";
      return past ? "예식이 지난 예약이라 다시 보낼 수 없어요." : null;
    case "축의 기록 안내":
      return null; // 기록이 게시 전이거나 기한이 지났으면 보낼 때 알려 준다
    case "결제 링크":
    case "잔금·차액 결제 링크":
      return (await findOpenLink(log.reservationId, vars, log.content)) ? null : "결제가 끝났거나 기한이 지난 링크예요. 새 링크는 예약 상세에서 보내 주세요.";
    case "하객 감사 인사":
      return "하객 감사 인사는 같은 번호에 한 번만 보내요.";
    case "하객 감사 테스트":
      return "테스트 발송은 신랑신부가 방명록 메뉴에서 보내요.";
    case "예약 취소":
      return "취소 안내는 다시 보내지 않아요.";
    default:
      return "이 종류는 여기서 다시 보낼 수 없어요.";
  }
}

export async function getMessageDetail(id: string): Promise<MessageDetail> {
  await guard();
  await ensureMessageLogTable();
  const log = await prisma.messageLog.findUniqueOrThrow({ where: { id } });
  const vars = parseVars(log.variables);
  const r = await prisma.reservation.findUnique({ where: { id: log.reservationId } });
  const shiftCount = r ? await prisma.butlerShift.count({ where: { reservationId: r.id } }) : 0;
  const butlerName = vars._butlerId ? (await prisma.butler.findUnique({ where: { id: vars._butlerId }, select: { name: true } }))?.name ?? "(이름 없음)" : "";

  let text = log.content;
  if (!text && log.channel === "알림톡" && log.templateId && log.status !== "skipped") {
    const tpl = await loadTemplate(log.templateId);
    if (tpl) text = renderTemplate(tpl, vars);
  }
  if (!text) {
    const values = Object.entries(vars).filter(([k]) => !k.startsWith("_")).map(([k, v]) => `${k.replace(/^#\{|\}$/g, "")}: ${v}`);
    text = values.length ? `템플릿 본문을 불러오지 못해, 채워 보낸 값만 보여 드려요.\n\n${values.join("\n")}` : "(내용 기록 없음)";
  }

  const target = targetOf(log.kind);
  let reservation: MessageDetail["reservation"] = null;
  if (r) {
    const total = confirmTotalOf(r);
    const pt = resolvePaymentType(r.paymentType, r.paidAmount, total);
    const payment =
      r.paidAmount <= 0 ? "미결제"
      : r.paidAmount >= total ? `결제 완료 ${won(r.paidAmount)}`
      : `${won(r.paidAmount)} 결제 · 남은 금액 ${won(total - r.paidAmount)}${pt ? ` (${PAYMENT_TYPES[pt].short})` : ""}`;
    reservation = {
      id: r.id,
      customer: r.customer,
      couple: r.couple,
      phone: r.phone,
      wedding: weddingLabel(r.confirmDate, r.confirmTime),
      venue: r.confirmVenue || r.venueLabel,
      plan: r.confirmPlan,
      side: r.side,
      status: r.status,
      payment,
      butlers: `${shiftCount}/${r.confirmButlers}명 배정`,
    };
  }

  return {
    id: log.id,
    kind: log.kind,
    channel: log.channel,
    target,
    result: resultOf(log.status, vars),
    detail: log.detail,
    createdAt: log.createdAt.toISOString(),
    recipient: log.recipient,
    who: target === "butler" ? `버틀러 ${butlerName}` : target === "guest" ? `하객 ${vars["#{guest}"] ?? ""}`.trim() : target === "staff" ? "운영팀" : `${r?.customer ?? vars["#{name}"] ?? "-"} 님`,
    text,
    reservation,
    resendBlocked: await blockedReason(log, r),
  };
}

/** 같은 종류의 메시지를 지금 예약 정보로 다시 보낸다. 화면에 띄울 결과 문구를 돌려준다. */
export async function resendMessage(id: string): Promise<{ ok: boolean; message: string }> {
  await guard();
  await ensureMessageLogTable();
  const log = await prisma.messageLog.findUniqueOrThrow({ where: { id } });
  const r = await prisma.reservation.findUnique({ where: { id: log.reservationId } });
  const blocked = await blockedReason(log, r);
  if (blocked) return { ok: false, message: blocked };
  const vars = parseVars(log.variables);
  const rid = log.reservationId;
  try {
    let message = "";
    switch (log.kind) {
      case "예약 확정":
        message = (await resendAlimtalk(rid)).message;
        break;
      case "7일 전 안내":
        message = (await sendAlimtalkManually(rid, "remind7d")).message;
        break;
      case "당일 안내":
        message = (await sendAlimtalkManually(rid, "remindDay")).message;
        break;
      case "버틀러 업무 배정":
        message = await resendStaffNotice((await findShiftId(rid, vars._butlerId))!);
        break;
      case "버틀러 1일 전 안내":
        message = await sendDayBeforeNotice(rid, (await findShiftId(rid, vars._butlerId)) ?? undefined);
        break;
      case "버틀러 참석 문의": {
        const inv = await prisma.butlerInvite.findFirst({ where: { reservationId: rid, butlerId: vars._butlerId, status: "pending" }, orderBy: { createdAt: "desc" } });
        message = await resendInviteAction(inv!.id);
        break;
      }
      case "감사 페이지 안내": {
        const res = await resendSetupNotice(rid);
        if (!res.ok) return { ok: false, message: res.message };
        message = res.message;
        break;
      }
      case "축의 기록 안내": {
        const res = await sendRecordLink(rid, log.channel === "문자" ? "sms" : "alimtalk");
        if (!res.ok) return { ok: false, message: res.message };
        message = res.message;
        break;
      }
      case "인계받을 분 안내": {
        const res = await sendHandoverRequestAlimtalk(rid, r!.phone, handoverRequestVariables(r!), handoverRequestText(r!));
        if (!res.sent) return { ok: false, message: `보내지 못했습니다 (${res.detail}).` };
        message = `인계받을 분 안내를 다시 보냈습니다 (${res.detail}).`;
        break;
      }
      case "결제 링크":
      case "잔금·차액 결제 링크":
        message = await resendPaymentLinkMessage(log, vars, r!.phone);
        break;
    }
    revalidatePath("/messages");
    return { ok: true, message: message || "다시 보냈습니다." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "다시 보내지 못했습니다." };
  }
}

/** 아직 결제 대기 중인 같은 링크를 같은 내용으로 다시 보낸다 (새 링크를 만들지 않는다). */
async function resendPaymentLinkMessage(log: { reservationId: string; kind: string; channel: string; templateId: string; content: string }, vars: Record<string, string>, phone: string): Promise<string> {
  const kind = log.kind as MessageKind;
  const sendVars = Object.fromEntries(Object.entries(vars).filter(([k]) => !k.startsWith("_")));
  const tag = `resend ${log.reservationId}`;
  if (log.channel === "알림톡" && Object.keys(sendVars).length) {
    if (kind === "결제 링크") {
      const ok = await sendPaymentLinkAlimtalk(phone, sendVars, tag);
      await recordMessage({ reservationId: log.reservationId, kind, channel: "알림톡", recipient: phone, templateId: log.templateId, variables: sendVars, status: ok ? "sent" : "failed", detail: ok ? "다시 보내기" : "알림톡을 보내지 못했습니다." });
      if (!ok) throw new Error("알림톡을 보내지 못했습니다.");
      return "결제 링크 알림톡을 다시 보냈습니다.";
    }
    const sent = await sendClaimLinkAlimtalk(phone, sendVars, tag, log.content);
    await recordMessage({ reservationId: log.reservationId, kind, channel: "알림톡", recipient: phone, templateId: sent?.templateId ?? log.templateId, variables: sent ? { ...sendVars, _solapiGroupId: sent.groupId } : sendVars, status: sent ? "sent" : "failed", detail: sent ? "다시 보내기" : "알림톡을 보내지 못했습니다." });
    if (!sent) throw new Error("알림톡을 보내지 못했습니다.");
    return "결제 링크 알림톡을 다시 보냈습니다.";
  }
  if (!log.content) throw new Error("보낸 문자 내용이 기록돼 있지 않아 다시 보낼 수 없어요.");
  const sms = await sendSmsWithGroup(phone, log.content, tag);
  await recordMessage({ reservationId: log.reservationId, kind, channel: "문자", recipient: phone, content: log.content, variables: sms.groupId ? { _solapiGroupId: sms.groupId } : undefined, status: sms.ok ? "sent" : "failed", detail: sms.ok ? "다시 보내기" : "문자를 보내지 못했습니다." });
  if (!sms.ok) throw new Error("문자를 보내지 못했습니다.");
  return "결제 링크 문자를 다시 보냈습니다.";
}
