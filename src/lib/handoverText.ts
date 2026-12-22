import type { Reservation } from "@prisma/client";
import { customerUrl } from "@/lib/records";
import { weddingLabel } from "@/lib/guestbook";

// 축의금 인계받을 분 입력 안내 (예식 7일 전, 아직 입력하지 않은 예약만). 알림톡 템플릿(솔라피 등록)과 같은 문장을 유지한다.
// 템플릿 초안: /mnt/project-files/plans/handover-request-template.md (2026-12-22)

export function handoverRequestVariables(r: Pick<Reservation, "id" | "customer" | "confirmDate" | "confirmTime">) {
  return {
    "#{customer}": r.customer,
    "#{weddingDate}": weddingLabel(r.confirmDate, r.confirmTime) || r.confirmDate,
    "#{recordCode}": r.id,
  };
}

export function handoverRequestText(r: Pick<Reservation, "id" | "customer" | "confirmDate" | "confirmTime">) {
  const v = handoverRequestVariables(r);
  return [
    "[웨딩버틀러] 축의금 인계받을 분 안내",
    "",
    `${v["#{customer}"]}님, 예식(${v["#{weddingDate}"]}) 후 축의금을 인계받을 분을 알려 주세요.`,
    "아래 주소에서 본인 확인 후 예식 전까지 입력해 주세요.",
    "",
    customerUrl(r.id),
  ].join("\n");
}
