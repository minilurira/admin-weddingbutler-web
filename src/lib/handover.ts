import type { Guestbook, Reservation } from "@prisma/client";
import { encryptField, revealField } from "@/lib/fieldCrypto";
import { cleanText, digitsOnly, validPhone, weddingStarted } from "@/lib/guestbook";

// 예식 후 축의금을 인계받을 분 (신랑신부가 예식 전에 축의 기록 주소에서 입력, 루리 결정 2026-12-22).
// Guestbook.handover 에 JSON 배열을 암호화해 저장한다 (연락처가 들어 있어서). 빈 값은 "".
// 칸 수: 프리미엄(양가 분리) = 신랑측·신부측 2칸, 그 밖의 양가(스몰양가 등) = "양가 통합" 1칸, 한쪽 예약 = 그쪽 1칸.

export type HandoverSlot = "신랑측" | "신부측" | "양가 통합" | "";

export interface HandoverPerson {
  side: HandoverSlot;
  name: string;
  relation: string;
  phone: string;
}

export const HANDOVER_NAME_MAX = 20;
export const HANDOVER_RELATION_MAX = 20;

/** 이 예약에서 받는 칸 */
export function handoverSlots(r: Pick<Reservation, "side" | "confirmPlan">): HandoverSlot[] {
  if (r.side === "양가") return r.confirmPlan === "프리미엄" ? ["신랑측", "신부측"] : ["양가 통합"];
  if (r.side === "신랑측" || r.side === "신부측") return [r.side];
  return [""];
}

/** 저장된 값을 칸 순서대로 돌려준다 (없는 칸은 빈 값) */
export function readHandover(g: Pick<Guestbook, "handover"> | null | undefined, r: Pick<Reservation, "side" | "confirmPlan">): HandoverPerson[] {
  let saved: Partial<HandoverPerson>[] = [];
  const raw = g?.handover ? revealField(g.handover, `Guestbook.handover`) : "";
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) saved = parsed;
  } catch {
    saved = [];
  }
  return handoverSlots(r).map((side, i) => {
    const s = saved.find((p) => p && p.side === side) ?? (saved.length === 1 && i === 0 ? saved[0] : undefined);
    return { side, name: String(s?.name ?? ""), relation: String(s?.relation ?? ""), phone: String(s?.phone ?? "") };
  });
}

/** 입력값을 검사해 저장할 문자열(암호화)로 만든다. 이름이 빈 칸은 비워 둔다. */
export function buildHandover(input: unknown, r: Pick<Reservation, "side" | "confirmPlan">): { ok: true; stored: string; people: HandoverPerson[] } | { ok: false; message: string } {
  const list = Array.isArray(input) ? input : [];
  const people: HandoverPerson[] = [];
  for (const side of handoverSlots(r)) {
    const item = (list.find((p) => p && typeof p === "object" && (p as HandoverPerson).side === side) ?? {}) as Partial<HandoverPerson>;
    const name = cleanText(item.name, HANDOVER_NAME_MAX).replace(/\n/g, " ");
    const relation = cleanText(item.relation, HANDOVER_RELATION_MAX).replace(/\n/g, " ");
    const phone = digitsOnly(String(item.phone ?? ""));
    const label = side ? `${side} ` : "";
    if (!name) {
      if (relation || phone) return { ok: false, message: `${label}인계받을 분의 이름을 입력해 주세요.` };
      people.push({ side, name: "", relation: "", phone: "" });
      continue;
    }
    if (!validPhone(phone)) return { ok: false, message: `${label}인계받을 분의 휴대폰 번호를 확인해 주세요.` };
    people.push({ side, name, relation, phone });
  }
  const filled = people.filter((p) => p.name);
  return { ok: true, stored: filled.length ? encryptField(JSON.stringify(filled)) : "", people };
}

/** 신랑신부가 고칠 수 있는지: 확정 예약이고 예식 시작 전까지 (그 뒤에는 어드민에서만 고친다) */
export function handoverEditable(r: Pick<Reservation, "status" | "confirmDate" | "confirmTime">) {
  return r.status === "확정" && !weddingStarted(r);
}

/** 축의 기록의 "축의금 인수자" 칸에 넣을 글: "김○○ (신랑 부친)" / 양가 분리는 " · "로 잇는다 */
export function handoverLabel(people: HandoverPerson[]) {
  const filled = people.filter((p) => p.name);
  return filled
    .map((p) => `${filled.length > 1 && p.side ? `${p.side} ` : ""}${p.name}${p.relation ? ` (${p.relation})` : ""}`)
    .join(" · ");
}
