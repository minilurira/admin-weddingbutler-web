import { SolapiMessageService } from "solapi";
import { maskPhone, recordMessage, type MessageKind } from "@/lib/messageLog";
import { loadTemplate, templateVariableNames } from "@/lib/messageView";

import { logError } from "@/lib/errorLog";
function logSendResult(reservationId: string, result: { failedMessageList: readonly unknown[]; groupInfo: { count: Record<string, number> } }) {
  if (result.failedMessageList.length > 0) {
    logError(`[alimtalk] Solapi rejected send for ${reservationId}:`, JSON.stringify(result.failedMessageList));
  } else {
    console.log(`[alimtalk] Solapi accepted send for ${reservationId}:`, JSON.stringify(result.groupInfo.count));
  }
}

/** 솔라피 결과에서 이 번호로 간 메시지가 거절됐는지 (거절됐으면 사유) */
function failureFor(result: { failedMessageList: readonly { to?: string; statusMessage?: string; statusCode?: string }[] }, phone: string): string | null {
  const f = result.failedMessageList.find((x) => x.to === digitsOnly(phone)) ?? (result.failedMessageList.length === 1 ? result.failedMessageList[0] : undefined);
  return f ? (f.statusMessage || f.statusCode || "전송 실패") : null;
}

/** 예약 상세의 발송 내역용 기록. 저장에 실패해도 발송에는 영향이 없다. */
/** groupId(솔라피 그룹)를 주면 변수에 "_solapiGroupId"로 남겨, 나중에 카카오 최종 결과를 확인한다(src/lib/messageResult.ts). */
async function logKakao(reservationId: string, kind: MessageKind, phone: string, templateId: string | undefined, variables: Record<string, string>, outcome: { status: "sent" | "failed" | "skipped"; detail?: string }, staff = false, groupId?: string) {
  const vars = outcome.status === "sent" && groupId ? { ...variables, _solapiGroupId: groupId } : variables;
  await recordMessage({ reservationId, kind, channel: "알림톡", recipient: staff ? maskPhone(phone) : phone, templateId, variables: vars, status: outcome.status, detail: outcome.detail });
}

/** 템플릿에 실제로 있는 변수만 남긴다. 변수가 없는 템플릿(예: 7일 전 안내)에 안 쓰는 변수를 보내지 않으려고.
 * 템플릿을 불러오지 못하면 그대로 보낸다. */
async function onlyTemplateVariables(templateId: string, variables: Record<string, string>): Promise<Record<string, string>> {
  const tpl = await loadTemplate(templateId);
  if (!tpl) return variables;
  const used = templateVariableNames(tpl);
  return Object.fromEntries(Object.entries(variables).filter(([k]) => used.has(k)));
}

function client(): SolapiMessageService | null {
  const key = process.env.SOLAPI_API_KEY;
  const secret = process.env.SOLAPI_API_SECRET;
  if (!key || !secret) return null;
  return new SolapiMessageService(key, secret);
}

function digitsOnly(phone: string) {
  return phone.replace(/[^0-9]/g, "");
}

export interface AlimtalkFields {
  reservationId: string;
  customer: string;
  couple: string;
  phone: string;
  wishDateLabel: string;
  venueLabel: string;
  guestsLabel: string;
  requestedPlan: string;
  planAmount: number;
  paidAmount: number;
  confirmAmount: number;
  balanceAmount: number;
  /** 확정 버틀러 인원 (7일 전 안내 표의 "버틀러" 칸, #{confirmButlers}) */
  butlers?: number;
}

function buildVariables(f: AlimtalkFields): Record<string, string> {
  return {
    "#{customer}": f.customer,
    "#{couple}": f.couple,
    "#{phone}": f.phone,
    "#{wishDateLabel}": f.wishDateLabel,
    "#{venueLabel}": f.venueLabel,
    "#{guestLabel}": f.guestsLabel,
    "#{requestedPlan}": f.requestedPlan,
    "#{planAmount}": f.planAmount.toLocaleString("ko-KR"),
    "#{paidAmount}": f.paidAmount.toLocaleString("ko-KR"),
    "#{confirmAmount}": f.confirmAmount.toLocaleString("ko-KR"),
    "#{balanceAmount}": f.balanceAmount.toLocaleString("ko-KR"),
  };
}

/** 신규예약 고객 알림톡의 "결제금액" 값. 템플릿을 다시 검수받지 않으려고 기존 #{paidAmount} 값 뒤에
 * 결제 유형을 붙인다 — 전액결제면 "(전액결제)", 아니면 현장결제 금액.
 * 이 값은 템플릿의 아이템 항목이라 카카오가 23자를 넘으면 거절한다(3076). 넘으면 금액만 보낸다. */
export function paidAmountWithOnsite(paidAmount: number, balanceAmount: number): string {
  const paid = `${paidAmount.toLocaleString("ko-KR")}원`;
  const text = balanceAmount > 0 ? `${paid} (현장 ${balanceAmount.toLocaleString("ko-KR")}원)` : `${paid} (전액결제)`;
  return text.length <= 23 ? text : paid;
}

/** 예약 확정 알림톡의 "현장결제금액"(#{balanceAmount}) 값 — 전액결제면 하객 수 초과 시 변동 안내, 아니면 현금 결제 안내. */
export function onsiteAmountText(balanceAmount: number): string {
  return balanceAmount > 0
    ? `${balanceAmount.toLocaleString("ko-KR")}원 (현금)`
    : "0원 (하객 수 초과 시 변동)";
}

export async function sendConfirmAlimtalk(payload: AlimtalkFields): Promise<{ sent: boolean; detail: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const templateId = process.env.SOLAPI_TEMPLATE_CONFIRMED;
  if (!svc || !from || !templateId) {
    console.warn(`[alimtalk] Solapi env vars not fully set — skipping confirm send for ${payload.reservationId}.`);
    await logKakao(payload.reservationId, "예약 확정", payload.phone, templateId, {}, { status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." });
    return { sent: false, detail: "미설정 (로컬 기록만 저장됨)" };
  }
  const variables = {
    ...buildVariables(payload),
    "#{paidAmount}": `${payload.paidAmount.toLocaleString("ko-KR")}원`,
    "#{balanceAmount}": onsiteAmountText(payload.balanceAmount),
  };
  try {
    const result = await svc.send({
      to: digitsOnly(payload.phone),
      from,
      kakaoOptions: { pfId: process.env.SOLAPI_PF_ID!, templateId, variables },
    });
    logSendResult(payload.reservationId, result);
    const reason = failureFor(result, payload.phone);
    await logKakao(payload.reservationId, "예약 확정", payload.phone, templateId, variables, reason ? { status: "failed", detail: reason } : { status: "sent" }, false, result.groupInfo.groupId);
    if (result.failedMessageList.length > 0) {
      return { sent: false, detail: "전송 실패" };
    }
    return { sent: true, detail: "전송 완료" };
  } catch (err) {
    logError(`[alimtalk] Solapi confirm send failed for ${payload.reservationId}`, err);
    await logKakao(payload.reservationId, "예약 확정", payload.phone, templateId, variables, { status: "failed", detail: err instanceof Error ? err.message : "전송 실패" });
    return { sent: false, detail: "전송 실패" };
  }
}

export async function sendNewReservationAlimtalk(payload: AlimtalkFields): Promise<void> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  // "예약 신청완료" 템플릿 (2026-12-24 검수, "별도의 유선 연락 없이 예약이 확정됩니다" 문구).
  // 예전 환경변수 SOLAPI_TEMPLATE_NEW_CUSTOMER에는 옛 ID가 남아 있을 수 있어 읽지 않는다.
  const customerTemplateId = process.env.SOLAPI_TEMPLATE_NEW_CUSTOMER_V2 || "KA01TP261222120206874PgzMf3aOGMo";
  const staffTemplateId = process.env.SOLAPI_TEMPLATE_NEW_STAFF;
  const staffPhones = (process.env.SOLAPI_STAFF_PHONES ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  if (!svc || !from || !pfId || !customerTemplateId) {
    console.warn(`[alimtalk] Solapi env vars not fully set — skipping new-reservation send for ${payload.reservationId}.`);
    await logKakao(payload.reservationId, "신규 예약 접수", payload.phone, customerTemplateId, {}, { status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." });
    return;
  }

  const variables = buildVariables(payload);
  const customerVariables: Record<string, string> = {
    ...variables,
    "#{planAmount}": `${payload.planAmount.toLocaleString("ko-KR")}원`,
    "#{paidAmount}": paidAmountWithOnsite(payload.paidAmount, payload.balanceAmount),
  };

  const messages = [
    {
      to: digitsOnly(payload.phone),
      from,
      kakaoOptions: {
        pfId,
        templateId: customerTemplateId,
        variables: customerVariables,
      },
    },
  ];

  if (staffTemplateId && staffPhones.length > 0) {
    messages.push(
      ...staffPhones.map((phone) => ({
        to: digitsOnly(phone),
        from,
        kakaoOptions: {
          pfId,
          templateId: staffTemplateId,
          variables,
        },
      }))
    );
  } else {
    console.warn(`[alimtalk] SOLAPI_TEMPLATE_NEW_STAFF/SOLAPI_STAFF_PHONES not set — staff Kakao notice skipped for ${payload.reservationId} (Slack 연동 예정).`);
  }

  const logAll = async (outcome: (phone: string) => { status: "sent" | "failed"; detail?: string }, groupId?: string) => {
    await logKakao(payload.reservationId, "신규 예약 접수", payload.phone, customerTemplateId, customerVariables, outcome(payload.phone), false, groupId);
    if (staffTemplateId) for (const phone of staffPhones) await logKakao(payload.reservationId, "직원 알림", phone, staffTemplateId, variables, outcome(phone), true, groupId);
  };
  try {
    const result = await svc.send(messages);
    logSendResult(payload.reservationId, result);
    await logAll((phone) => { const r = failureFor(result, phone); return r ? { status: "failed", detail: r } : { status: "sent" }; }, result.groupInfo.groupId);
  } catch (err) {
    logError(`[alimtalk] Solapi new-reservation send failed for ${payload.reservationId}`, err);
    await logAll(() => ({ status: "failed", detail: err instanceof Error ? err.message : "전송 실패" }));
  }
}

export type ReminderKind = "7d" | "day";

/** 예식 7일 전 / 당일 리마인더 알림톡. 변수는 확정 알림톡과 같은 값을 보낸다. */
export async function sendReminderAlimtalk(kind: ReminderKind, payload: AlimtalkFields): Promise<{ sent: boolean; detail: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = kind === "7d" ? process.env.SOLAPI_TEMPLATE_REMIND_7D : process.env.SOLAPI_TEMPLATE_REMIND_DAY;
  if (!svc || !from || !pfId || !templateId) {
    console.warn(`[alimtalk] Solapi env vars not fully set — skipping ${kind} reminder for ${payload.reservationId}.`);
    await logKakao(payload.reservationId, kind === "7d" ? "7일 전 안내" : "당일 안내", payload.phone, templateId, {}, { status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." });
    return { sent: false, detail: "미설정" };
  }
  const reminderKind: MessageKind = kind === "7d" ? "7일 전 안내" : "당일 안내";
  const variables = await onlyTemplateVariables(templateId, {
    ...buildVariables(payload),
    "#{paidAmount}": `${payload.paidAmount.toLocaleString("ko-KR")}원`,
    "#{balanceAmount}": onsiteAmountText(payload.balanceAmount),
    // 당일 안내의 축의 기록 링크(report.weddingbutler.co.kr/#{recordCode}). 코드는 예약번호라 기록을 언제 만들어도 같은 주소가 열린다.
    ...(kind === "day" ? { "#{recordCode}": payload.reservationId } : {}),
    // 7일 전 안내 표의 "버틀러" 칸: 확정 버틀러 인원 (2026-11-21 루리님 결정). 템플릿에 없으면 위에서 빠진다.
    "#{confirmButlers}": payload.butlers ? `${payload.butlers}명` : "추후 안내",
  });
  try {
    const result = await svc.send({ to: digitsOnly(payload.phone), from, kakaoOptions: { pfId, templateId, variables } });
    logSendResult(payload.reservationId, result);
    const reason = failureFor(result, payload.phone);
    await logKakao(payload.reservationId, reminderKind, payload.phone, templateId, variables, reason ? { status: "failed", detail: reason } : { status: "sent" }, false, result.groupInfo.groupId);
    if (result.failedMessageList.length > 0) return { sent: false, detail: "전송 실패" };
    return { sent: true, detail: "전송 완료" };
  } catch (err) {
    logError(`[alimtalk] Solapi ${kind} reminder failed for ${payload.reservationId}`, err);
    await logKakao(payload.reservationId, reminderKind, payload.phone, templateId, variables, { status: "failed", detail: err instanceof Error ? err.message : "전송 실패" });
    return { sent: false, detail: "전송 실패" };
  }
}

/** 예약 취소 알림톡. #{refundAmount}에는 실제 환불(결제취소)한 금액, #{cancelReason}에는 취소 사유를 보낸다. */
export async function sendCancelAlimtalk(
  payload: AlimtalkFields & { refundAmount: number; cancelReason: string }
): Promise<{ sent: boolean; detail: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_CANCELLED;
  if (!svc || !from || !pfId || !templateId) {
    console.warn(`[alimtalk] Solapi env vars not fully set — skipping cancel send for ${payload.reservationId}.`);
    await logKakao(payload.reservationId, "예약 취소", payload.phone, templateId, {}, { status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." });
    return { sent: false, detail: "미설정" };
  }
  // 카카오 아이템 리스트 값은 23자까지라(초과 시 3076 오류) 표에 들어갈 수 있는 값은 잘라 보낸다.
  const variables: Record<string, string> = Object.fromEntries(
    Object.entries({
      ...buildVariables(payload),
      "#{planAmount}": `${payload.planAmount.toLocaleString("ko-KR")}원`,
      "#{paidAmount}": `${payload.paidAmount.toLocaleString("ko-KR")}원`,
      "#{refundAmount}": `${payload.refundAmount.toLocaleString("ko-KR")}원`,
      "#{cancelReason}": payload.cancelReason,
    }).map(([k, v]) => [k, Array.from(v).length > 23 ? `${Array.from(v).slice(0, 22).join("")}…` : v])
  );
  try {
    const result = await svc.send({ to: digitsOnly(payload.phone), from, kakaoOptions: { pfId, templateId, variables } });
    logSendResult(payload.reservationId, result);
    const reason = failureFor(result, payload.phone);
    await logKakao(payload.reservationId, "예약 취소", payload.phone, templateId, variables, reason ? { status: "failed", detail: reason } : { status: "sent" }, false, result.groupInfo.groupId);
    if (result.failedMessageList.length > 0) return { sent: false, detail: "전송 실패" };
    return { sent: true, detail: "전송 완료" };
  } catch (err) {
    logError(`[alimtalk] Solapi cancel send failed for ${payload.reservationId}`, err);
    await logKakao(payload.reservationId, "예약 취소", payload.phone, templateId, variables, { status: "failed", detail: err instanceof Error ? err.message : "전송 실패" });
    return { sent: false, detail: "전송 실패" };
  }
}

/** 예약 조회 인증번호 알림톡(#{authCode}). 템플릿 ID가 없거나 실패하면 false — 호출부가 문자로 대신 보낸다. */
export async function sendLookupOtpAlimtalk(phone: string, code: string): Promise<boolean> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_LOOKUP_OTP;
  const tag = `lookup ${phone.slice(-4)}`;
  if (!svc || !from || !pfId || !templateId) return false;
  try {
    const result = await svc.send({
      to: digitsOnly(phone),
      from,
      kakaoOptions: { pfId, templateId, disableSms: true, variables: { "#{authCode}": code } },
    });
    logSendResult(tag, result);
    return result.failedMessageList.length === 0;
  } catch (err) {
    logError(`[alimtalk] Solapi lookup OTP send failed for ${tag}`, err);
    return false;
  }
}

/** 모바일 청첩장 인증번호 알림톡(#{authCode}). 템플릿(SOLAPI_TEMPLATE_INVITATION_OTP)이 없거나 실패하면 false — 호출부가 문자로 보낸다. */
export async function sendInvitationOtpAlimtalk(phone: string, code: string): Promise<boolean> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_INVITATION_OTP;
  const tag = `invitation ${phone.slice(-4)}`;
  if (!svc || !from || !pfId || !templateId) return false;
  try {
    const result = await svc.send({
      to: digitsOnly(phone),
      from,
      kakaoOptions: { pfId, templateId, disableSms: true, variables: { "#{authCode}": code } },
    });
    logSendResult(tag, result);
    return result.failedMessageList.length === 0;
  } catch (err) {
    logError(`[alimtalk] Solapi invitation OTP send failed for ${tag}`, err);
    return false;
  }
}

/** 결제 링크 알림톡(SOLAPI_TEMPLATE_PAYMENT_LINK). 변수와 본문은 src/lib/paymentLinkText.ts.
 * 템플릿 ID가 없거나 바로 거절되면 false — 호출부가 문자(LMS)로 대신 보낸다. */
export async function sendPaymentLinkAlimtalk(phone: string, variables: Record<string, string>, tag: string): Promise<boolean> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_PAYMENT_LINK;
  if (!svc || !from || !pfId || !templateId) {
    console.warn(`[alimtalk] SOLAPI_TEMPLATE_PAYMENT_LINK not fully set — ${tag} goes by SMS.`);
    return false;
  }
  try {
    const result = await svc.send({ to: digitsOnly(phone), from, kakaoOptions: { pfId, templateId, variables } });
    logSendResult(tag, result);
    return result.failedMessageList.length === 0;
  } catch (err) {
    logError(`[alimtalk] Solapi payment link send failed for ${tag}`, err);
    return false;
  }
}

/** 잔금·차액 청구 알림톡. 템플릿 ID는 환경변수 SOLAPI_TEMPLATE_CLAIM_LINK로 바꿀 수 있다. 보내지 못하면 null — 호출부가 문자로 보낸다.
 * 보냈으면 솔라피 그룹 ID(수신 결과 확인용)를 돌려준다. 카카오가 나중에 거절하면 솔라피가 fallbackText를 문자로 대신 보낸다. */
export async function sendClaimLinkAlimtalk(phone: string, variables: Record<string, string>, tag: string, fallbackText: string): Promise<{ templateId: string; groupId: string } | null> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_CLAIM_LINK || "KA01TP261128082147752TrAcOAinDUB";
  if (!svc || !from || !pfId || !templateId) return null;
  try {
    const result = await svc.send({ to: digitsOnly(phone), from, text: fallbackText, kakaoOptions: { pfId, templateId, variables: await onlyTemplateVariables(templateId, variables), disableSms: false } });
    logSendResult(tag, result);
    return result.failedMessageList.length === 0 ? { templateId, groupId: result.groupInfo.groupId } : null;
  } catch (err) {
    logError(`[alimtalk] Solapi claim link send failed for ${tag}`, err);
    return null;
  }
}

/** 버틀러(스태프) 업무 배정 알림톡 — 배정된 버틀러 본인에게. 언제 보낼지와 중복 방지는 src/lib/butlerNotice.ts가 맡는다.
 * 템플릿 ID는 비밀이 아니라 기본값을 두었다(환경변수 SOLAPI_TEMPLATE_BUTLER_STAFF로 바꿀 수 있다).
 * 발송 내역에는 번호를 가려서 남기고, 같은 버틀러에게 다시 보내지 않도록 변수에 "_butlerId"를 함께 기록한다(솔라피로는 보내지 않음). */
export async function sendButlerStaffAlimtalk(reservationId: string, butlerId: string, phone: string, variables: Record<string, string>): Promise<{ sent: boolean; detail: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_BUTLER_STAFF || "KA01TP261113000449393xuXMCBnh70j";
  const logged = { ...variables, _butlerId: butlerId };
  if (!svc || !from || !pfId) {
    await logKakao(reservationId, "버틀러 업무 배정", phone, templateId, logged, { status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." }, true);
    return { sent: false, detail: "미설정" };
  }
  try {
    const result = await svc.send({ to: digitsOnly(phone), from, kakaoOptions: { pfId, templateId, variables } });
    logSendResult(reservationId, result);
    const reason = failureFor(result, phone);
    await logKakao(reservationId, "버틀러 업무 배정", phone, templateId, logged, reason ? { status: "failed", detail: reason } : { status: "sent" }, true, result.groupInfo.groupId);
    return reason ? { sent: false, detail: reason } : { sent: true, detail: "전송 완료" };
  } catch (err) {
    logError(`[alimtalk] Solapi butler-staff send failed for ${reservationId}`, err);
    await logKakao(reservationId, "버틀러 업무 배정", phone, templateId, logged, { status: "failed", detail: err instanceof Error ? err.message : "전송 실패" }, true);
    return { sent: false, detail: "전송 실패" };
  }
}

/** 버틀러 참석 문의 알림톡 — 후보 버틀러 본인에게. 변수와 본문은 src/lib/butlerInvite.ts.
 * 템플릿 ID는 환경변수 SOLAPI_TEMPLATE_BUTLER_INVITE로 바꿀 수 있다. 카카오가 거절해도 솔라피가 text를 문자로 대신 보낸다. */
export async function sendButlerInviteAlimtalk(reservationId: string, butlerId: string, phone: string, variables: Record<string, string>, fallbackText: string): Promise<{ sent: boolean; detail: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_BUTLER_INVITE || "KA01TP261124040341304MCHy2WA0y0q";
  const logged = { ...variables, _butlerId: butlerId };
  if (!svc || !from || !pfId) {
    await logKakao(reservationId, "버틀러 참석 문의", phone, templateId, logged, { status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." }, true);
    return { sent: false, detail: "미설정" };
  }
  try {
    const result = await svc.send({ to: digitsOnly(phone), from, text: fallbackText, kakaoOptions: { pfId, templateId, variables: await onlyTemplateVariables(templateId, variables), disableSms: false } });
    logSendResult(reservationId, result);
    const reason = failureFor(result, phone);
    await logKakao(reservationId, "버틀러 참석 문의", phone, templateId, logged, reason ? { status: "failed", detail: reason } : { status: "sent" }, true, result.groupInfo.groupId);
    return reason ? { sent: false, detail: reason } : { sent: true, detail: "전송 완료" };
  } catch (err) {
    logError(`[alimtalk] Solapi butler-invite send failed for ${reservationId}`, err);
    await logKakao(reservationId, "버틀러 참석 문의", phone, templateId, logged, { status: "failed", detail: err instanceof Error ? err.message : "전송 실패" }, true);
    return { sent: false, detail: "전송 실패" };
  }
}

/** 버틀러 본인에게 보내는 안내(배정 취소·1일 전)의 공용 발송. 템플릿 ID가 비어 있으면 같은 내용을 문자로 보내고,
 * 템플릿이 있으면 카카오가 거절해도 솔라피가 text를 문자로 대신 보낸다. 번호는 가려서 기록하고 "_butlerId"를 함께 남긴다. */
async function sendToButler(kind: MessageKind, templateId: string, reservationId: string, butlerId: string, phone: string, variables: Record<string, string>, fallbackText: string): Promise<{ sent: boolean; detail: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const logged = { ...variables, _butlerId: butlerId };
  if (!svc || !from) {
    await logKakao(reservationId, kind, phone, templateId, logged, { status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." }, true);
    return { sent: false, detail: "미설정" };
  }
  try {
    const result = await svc.send({ to: digitsOnly(phone), from, text: fallbackText, ...(templateId && pfId ? { kakaoOptions: { pfId, templateId, variables: await onlyTemplateVariables(templateId, variables), disableSms: false } } : {}) });
    logSendResult(reservationId, result);
    const reason = failureFor(result, phone);
    await logKakao(reservationId, kind, phone, templateId, logged, reason ? { status: "failed", detail: reason } : { status: "sent" }, true, result.groupInfo.groupId);
    return reason ? { sent: false, detail: reason } : { sent: true, detail: templateId ? "전송 완료" : "문자로 전송 완료" };
  } catch (err) {
    logError(`[alimtalk] Solapi ${kind} send failed for ${reservationId}`, err);
    await logKakao(reservationId, kind, phone, templateId, logged, { status: "failed", detail: err instanceof Error ? err.message : "전송 실패" }, true);
    return { sent: false, detail: "전송 실패" };
  }
}

/** 버틀러 배정 취소 알림톡. 언제 보낼지는 src/lib/butlerNotice.ts(notifyButlerUnassigned). 템플릿 ID는 SOLAPI_TEMPLATE_BUTLER_CANCEL로 바꿀 수 있다. */
export const sendButlerCancelAlimtalk = (reservationId: string, butlerId: string, phone: string, variables: Record<string, string>, fallbackText: string) =>
  sendToButler("버틀러 배정 취소", process.env.SOLAPI_TEMPLATE_BUTLER_CANCEL || "KA01TP261124042606321BgPaWdnwXWa", reservationId, butlerId, phone, variables, fallbackText);

/** 버틀러 업무 1일 전 안내 알림톡(오너 포함). 언제 보낼지는 src/lib/butlerNotice.ts(notifyTomorrowButlers).
 * 템플릿 ID는 환경변수 SOLAPI_TEMPLATE_BUTLER_DAY1로 바꿀 수 있다. */
export const sendButlerDayBeforeAlimtalk = (reservationId: string, butlerId: string, phone: string, variables: Record<string, string>, fallbackText: string) =>
  sendToButler("버틀러 1일 전 안내", process.env.SOLAPI_TEMPLATE_BUTLER_DAY1 || "KA01TP261127005500580HIYrxpvMOVx", reservationId, butlerId, phone, variables, fallbackText);

/** 축의금 인계받을 분 입력 안내 — 고객에게 (예식 7일 전 크론, 아직 입력하지 않은 예약만). 본문은 src/lib/handoverText.ts.
 * 템플릿 KA01TP261222130254435yvb8Ae4EFEc(2026-12-24 승인), 환경변수 SOLAPI_TEMPLATE_HANDOVER_REQUEST로 바꿀 수 있다. 카카오가 거절하면 문자로 대신 간다. 버튼 링크는 https://report.weddingbutler.co.kr/#{recordCode}. */
export async function sendHandoverRequestAlimtalk(reservationId: string, phone: string, variables: Record<string, string>, fallbackText: string): Promise<{ sent: boolean; detail: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_HANDOVER_REQUEST || "KA01TP261222130254435yvb8Ae4EFEc";
  const useTemplate = Boolean(templateId && pfId);
  const log = (outcome: { status: "sent" | "failed" | "skipped"; detail?: string }, groupId?: string) =>
    useTemplate ? logKakao(reservationId, "인계받을 분 안내", phone, templateId, variables, outcome, false, groupId)
      : recordMessage({ reservationId, kind: "인계받을 분 안내", channel: "문자", recipient: phone, content: fallbackText, status: outcome.status, detail: outcome.detail });
  if (!svc || !from) {
    await log({ status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." });
    return { sent: false, detail: "미설정" };
  }
  try {
    const result = await svc.send({ to: digitsOnly(phone), from, text: fallbackText, ...(useTemplate ? { kakaoOptions: { pfId: pfId!, templateId, variables: await onlyTemplateVariables(templateId, variables), disableSms: false } } : {}) });
    logSendResult(reservationId, result);
    const reason = failureFor(result, phone);
    await log(reason ? { status: "failed", detail: reason } : { status: "sent" }, result.groupInfo.groupId);
    return reason ? { sent: false, detail: reason } : { sent: true, detail: useTemplate ? "알림톡" : "문자" };
  } catch (err) {
    logError(`[alimtalk] Solapi handover-request send failed for ${reservationId}`, err);
    await log({ status: "failed", detail: err instanceof Error ? err.message : "전송 실패" });
    return { sent: false, detail: "전송 실패" };
  }
}

/** 축의 기록 링크 안내 — 고객에게. 언제 보낼지는 src/lib/recordActions.ts(sendRecordLink).
 * 템플릿 ID는 환경변수 SOLAPI_TEMPLATE_RECORD_LINK로 바꿀 수 있다. 버튼 링크는 https://report.weddingbutler.co.kr/#{recordCode}. 카카오가 거절해도 text가 문자로 대신 간다. */
export async function sendRecordLinkAlimtalk(reservationId: string, phone: string, variables: Record<string, string>, fallbackText: string): Promise<{ sent: boolean; detail: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_RECORD_LINK || "KA01TP261220061241920IEl06xF6m9I";
  const useTemplate = Boolean(templateId && pfId);
  const log = (outcome: { status: "sent" | "failed" | "skipped"; detail?: string }, groupId?: string) =>
    useTemplate ? logKakao(reservationId, "축의 기록 안내", phone, templateId, variables, outcome, false, groupId)
      : recordMessage({ reservationId, kind: "축의 기록 안내", channel: "문자", recipient: phone, content: fallbackText, status: outcome.status, detail: outcome.detail });
  if (!svc || !from) {
    await log({ status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." });
    return { sent: false, detail: "미설정" };
  }
  try {
    const result = await svc.send({ to: digitsOnly(phone), from, text: fallbackText, ...(useTemplate ? { kakaoOptions: { pfId: pfId!, templateId, variables: await onlyTemplateVariables(templateId, variables), disableSms: false } } : {}) });
    logSendResult(reservationId, result);
    const reason = failureFor(result, phone);
    await log(reason ? { status: "failed", detail: reason } : { status: "sent" }, result.groupInfo.groupId);
    return reason ? { sent: false, detail: reason } : { sent: true, detail: useTemplate ? "알림톡" : "문자" };
  } catch (err) {
    logError(`[alimtalk] Solapi record-link send failed for ${reservationId}`, err);
    await log({ status: "failed", detail: err instanceof Error ? err.message : "전송 실패" });
    return { sent: false, detail: "전송 실패" };
  }
}

/** 스페셜 예약 링크 알림톡(SOLAPI_TEMPLATE_SPECIAL_LINK). 변수와 본문은 src/lib/specialLinkText.ts.
 * 템플릿 ID가 없거나 바로 거절되면 ok:false — 호출부가 문자(LMS)로 대신 보낸다. */
export async function sendSpecialLinkAlimtalk(phone: string, variables: Record<string, string>, tag: string, fallbackText?: string): Promise<{ ok: boolean; groupId?: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_SPECIAL_LINK || "KA01TP2611180229261027RAmuCX2gK7";
  if (!svc || !from || !pfId || !templateId) {
    console.warn(`[alimtalk] Solapi env vars not fully set — ${tag} goes by SMS.`);
    return { ok: false };
  }
  try {
    const result = await svc.send({ to: digitsOnly(phone), from, ...(fallbackText ? { text: fallbackText } : {}), kakaoOptions: { pfId, templateId, variables, disableSms: !fallbackText } }); // 카카오가 나중에 거절해도(템플릿·버튼 불일치 등) 솔라피가 이 본문을 문자로 대신 보낸다
    logSendResult(tag, result);
    return { ok: result.failedMessageList.length === 0, groupId: result.groupInfo.groupId };
  } catch (err) {
    logError(`[alimtalk] Solapi special link send failed for ${tag}`, err);
    return { ok: false };
  }
}

/** 예약 확정 후 신랑신부에게 보내는 "사진·감사 문구 올리기" 안내 (SOLAPI_TEMPLATE_THANKS_SETUP).
 * 변수: #{customer} #{weddingDate} #{venue} #{recordCode}(버튼 주소 https://report.weddingbutler.co.kr/#{recordCode} — 축의 기록 주소, 예식 전엔 방명록 메뉴만 열림).
 * 템플릿 ID가 없으면 같은 내용을 문자(LMS)로 보낸다. 본문은 src/lib/guestbookText.ts */
export async function sendThanksSetupAlimtalk(reservationId: string, phone: string, variables: Record<string, string>, fallbackText: string): Promise<{ sent: boolean; detail: string }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_THANKS_SETUP || "";
  const useTemplate = Boolean(templateId && pfId);
  const log = (outcome: { status: "sent" | "failed" | "skipped"; detail?: string }, groupId?: string) =>
    useTemplate ? logKakao(reservationId, "감사 페이지 안내", phone, templateId, variables, outcome, false, groupId)
      : recordMessage({ reservationId, kind: "감사 페이지 안내", channel: "문자", recipient: phone, content: fallbackText, status: outcome.status, detail: outcome.detail });
  if (!svc || !from) {
    await log({ status: "skipped", detail: "솔라피 설정이 없어 보내지 않았습니다." });
    return { sent: false, detail: "미설정" };
  }
  try {
    const result = await svc.send({ to: digitsOnly(phone), from, text: fallbackText, ...(useTemplate ? { kakaoOptions: { pfId: pfId!, templateId, variables: await onlyTemplateVariables(templateId, variables), disableSms: false } } : {}) });
    logSendResult(reservationId, result);
    const reason = failureFor(result, phone);
    await log(reason ? { status: "failed", detail: reason } : { status: "sent" }, result.groupInfo.groupId);
    return reason ? { sent: false, detail: reason } : { sent: true, detail: useTemplate ? "알림톡" : "문자" };
  } catch (err) {
    logError(`[alimtalk] Solapi thanks-setup send failed for ${reservationId}`, err);
    await log({ status: "failed", detail: err instanceof Error ? err.message : "전송 실패" });
    return { sent: false, detail: "전송 실패" };
  }
}

export interface GuestThanksMessage {
  entryId: string;
  phone: string;
  variables: Record<string, string>;
  fallbackText: string;
}

/** 하객 감사 인사 (SOLAPI_TEMPLATE_GUEST_THANKS) 여러 명에게 한 번에 보낸다. 100명씩 나눠 보낸다.
 * 변수: #{guest} #{couple} #{token}(버튼 주소 https://weddingbutler.co.kr/t/#{token}).
 * 템플릿 ID가 없으면 문자(LMS)로 보낸다. 줄마다 성공/실패를 돌려주고, 발송 내역에는 요약 한 줄만 남긴다. */
export async function sendGuestThanksBatch(reservationId: string, messages: GuestThanksMessage[], kind: "하객 감사 인사" | "하객 감사 테스트" = "하객 감사 인사"): Promise<{ results: Record<string, { ok: boolean; detail: string }>; channel: string; configured: boolean }> {
  const svc = client();
  const from = process.env.SOLAPI_SENDER_PHONE;
  const pfId = process.env.SOLAPI_PF_ID;
  const templateId = process.env.SOLAPI_TEMPLATE_GUEST_THANKS || "";
  const useTemplate = Boolean(templateId && pfId);
  const channel = useTemplate ? "알림톡" : "문자";
  const results: Record<string, { ok: boolean; detail: string }> = {};
  if (!svc || !from) return { results, channel, configured: false };

  let allowed: string[] | null = null;
  if (useTemplate) {
    try {
      const tpl = await loadTemplate(templateId);
      allowed = tpl ? Array.from(templateVariableNames(tpl)) : null;
    } catch {
      allowed = null;
    }
  }
  const pick = (vars: Record<string, string>) => (allowed ? Object.fromEntries(Object.entries(vars).filter(([k]) => allowed!.includes(k))) : vars);

  let groupId = "";
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const result = await svc.send(chunk.map((m) => ({
        to: digitsOnly(m.phone),
        from,
        text: m.fallbackText,
        ...(useTemplate ? { kakaoOptions: { pfId: pfId!, templateId, variables: pick(m.variables), disableSms: false } } : {}),
      })));
      logSendResult(reservationId, result);
      groupId ||= result.groupInfo.groupId;
      const failed = new Map(result.failedMessageList.map((f) => [f.to ?? "", f.statusMessage || f.statusCode || "실패"]));
      for (const m of chunk) {
        const reason = failed.get(digitsOnly(m.phone));
        results[m.entryId] = reason ? { ok: false, detail: String(reason) } : { ok: true, detail: channel };
      }
    } catch (err) {
      logError(`[alimtalk] Solapi guest-thanks batch failed for ${reservationId}`, err);
      for (const m of chunk) results[m.entryId] = { ok: false, detail: err instanceof Error ? err.message : "전송 실패" };
    }
  }
  const ok = Object.values(results).filter((r) => r.ok).length;
  const fail = Object.keys(results).length - ok;
  await recordMessage({
    reservationId,
    kind,
    channel: useTemplate ? "알림톡" : "문자",
    recipient: kind === "하객 감사 테스트" ? messages[0]?.phone ?? "" : `하객 ${messages.length}명`,
    templateId: useTemplate ? templateId : undefined,
    variables: useTemplate ? { ...(messages[0]?.variables ?? {}), ...(groupId ? { _solapiGroupId: groupId } : {}) } : undefined,
    content: useTemplate ? "" : messages[0]?.fallbackText ?? "",
    status: ok > 0 ? "sent" : "failed",
    detail: `${ok}명 보냄${fail ? `, ${fail}명 실패` : ""}`,
  });
  return { results, channel, configured: true };
}
