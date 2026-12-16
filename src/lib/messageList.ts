import { prisma } from "@/lib/prisma";
import { ensureMessageLogTable } from "@/lib/messageLog";
import { formatWishDateLabel } from "@/lib/format";
import type { MessageFilter, MessageResult, MessageRow, MessageTarget } from "@/lib/messageListShared";
export { DAY_OPTIONS, RESULT_LABEL, TARGET_LABEL, toFilter } from "@/lib/messageListShared";
export type { MessageFilter, MessageResult, MessageRow, MessageTarget } from "@/lib/messageListShared";

// 알림톡·문자 내역 메뉴(/messages, 2026-12-06): 모든 예약의 발송 기록을 한 화면에 모은다.

export function targetOf(kind: string): MessageTarget {
  if (kind.startsWith("버틀러")) return "butler";
  if (kind === "하객 감사 인사") return "guest";
  if (kind === "직원 알림") return "staff";
  return "customer";
}

export function resultOf(status: string, variables: Record<string, string>): MessageResult {
  if (status === "failed") return "failed";
  if (status === "skipped") return "skipped";
  return variables._result === "delivered" ? "delivered" : "sent";
}

export function parseVars(raw: string): Record<string, string> {
  try {
    const v = JSON.parse(raw) as Record<string, string>;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

const MAX_ROWS = 500;

/** 기간 안의 발송 기록(최신순, 최대 500건)을 필터해 돌려준다. 종류 목록과 실패 수도 함께. */
export async function listMessages(f: MessageFilter): Promise<{ rows: MessageRow[]; kinds: string[]; failedCount: number; truncated: boolean }> {
  await ensureMessageLogTable();
  const since = new Date(Date.now() - f.days * 24 * 60 * 60 * 1000);
  const logs = await prisma.messageLog.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: MAX_ROWS });

  const resIds = Array.from(new Set(logs.map((l) => l.reservationId)));
  const butlerIds = new Set<string>();
  const parsed = logs.map((l) => {
    const vars = parseVars(l.variables);
    if (vars._butlerId) butlerIds.add(vars._butlerId);
    return { l, vars };
  });
  const [reservations, butlers] = await Promise.all([
    resIds.length
      ? prisma.reservation.findMany({ where: { id: { in: resIds } }, select: { id: true, customer: true, couple: true, confirmDate: true, confirmTime: true, confirmVenue: true } })
      : Promise.resolve([]),
    butlerIds.size ? prisma.butler.findMany({ where: { id: { in: Array.from(butlerIds) } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const resMap = new Map(reservations.map((r) => [r.id, r]));
  const butlerMap = new Map(butlers.map((b) => [b.id, b.name]));

  const all: MessageRow[] = parsed.map(({ l, vars }) => {
    const r = resMap.get(l.reservationId);
    const target = targetOf(l.kind);
    const who =
      target === "butler" ? `버틀러 ${butlerMap.get(vars._butlerId ?? "") ?? "(이름 없음)"}`
      : target === "guest" ? `하객 ${vars["#{guest}"] ?? ""}`.trim()
      : target === "staff" ? "운영팀"
      : l.kind === "스페셜 링크" ? `${vars["#{name}"] ?? "고객"} 님`
      : `${r?.customer ?? "(삭제된 예약)"} 님`;
    const date = r?.confirmDate ? `${Number(r.confirmDate.slice(5, 7))}.${Number(r.confirmDate.slice(8, 10))} 예식` : "";
    return {
      id: l.id,
      createdAt: l.createdAt.toISOString(),
      kind: l.kind,
      channel: l.channel,
      target,
      result: resultOf(l.status, vars),
      detail: l.detail,
      who,
      recipient: l.recipient,
      reservationId: l.reservationId,
      reservationLine: [l.reservationId, r?.couple || r?.customer, date, r?.confirmVenue, vars["#{amount}"] && l.kind === "스페셜 링크" ? `예약 전 · ${vars["#{amount}"]}` : ""].filter(Boolean).join(" · "),
    };
  });

  const kinds = Array.from(new Set(all.map((x) => x.kind))).sort();
  const failedCount = all.filter((x) => x.result === "failed").length;
  const q = f.q.toLowerCase();
  const qDigits = f.q.replace(/\D/g, "");
  const rows = all.filter((x) => {
    if (f.kind && x.kind !== f.kind) return false;
    if (f.result && x.result !== f.result) return false;
    if (f.target && x.target !== f.target) return false;
    if (q) {
      const hay = `${x.who} ${x.reservationLine}`.toLowerCase();
      const phoneHit = qDigits.length >= 4 && x.recipient.replace(/\D/g, "").includes(qDigits);
      if (!hay.includes(q) && !phoneHit) return false;
    }
    return true;
  });
  return { rows, kinds, failedCount, truncated: logs.length >= MAX_ROWS };
}

export function weddingLabel(date: string, time: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? formatWishDateLabel(date, time) : "-";
}
