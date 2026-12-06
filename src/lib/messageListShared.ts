// 알림톡·문자 내역 화면과 서버가 함께 쓰는 타입·상수 (화면 번들에 DB 코드가 섞이지 않게 따로 둔다)

export type MessageTarget = "customer" | "butler" | "guest" | "staff";
export type MessageResult = "delivered" | "sent" | "failed" | "skipped";

export const TARGET_LABEL: Record<MessageTarget, string> = { customer: "고객", butler: "버틀러", guest: "하객", staff: "직원" };
export const RESULT_LABEL: Record<MessageResult, string> = { delivered: "수신 완료", sent: "발송 요청", failed: "실패", skipped: "미발송" };

export interface MessageRow {
  id: string;
  createdAt: string;
  kind: string;
  channel: string;
  target: MessageTarget;
  result: MessageResult;
  detail: string;
  /** 받는 사람 이름 (고객명·버틀러 이름·하객 이름) */
  who: string;
  recipient: string;
  reservationId: string;
  /** 예약 한 줄 요약: 신랑신부 · 예식일 · 예식장 */
  reservationLine: string;
}

export interface MessageFilter {
  days: number;
  kind: string;
  result: string;
  target: string;
  q: string;
}

export const DAY_OPTIONS = [7, 30, 90] as const;

export function toFilter(sp: Record<string, string | undefined>): MessageFilter {
  const days = Number(sp.days);
  return {
    days: (DAY_OPTIONS as readonly number[]).includes(days) ? days : 7,
    kind: sp.kind ?? "",
    result: sp.result ?? "",
    target: sp.target ?? "",
    q: (sp.q ?? "").trim(),
  };
}

