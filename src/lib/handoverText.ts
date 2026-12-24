import type { Reservation } from "@prisma/client";
import { customerUrl } from "@/lib/records";
import { weddingLabel } from "@/lib/guestbook";
import { formatWishDateLabel } from "@/lib/format";

// 축의금 인계받을 분 입력 안내 (예식 7일 전, 아직 입력하지 않은 예약만). 알림톡 템플릿(솔라피 등록)과 같은 문장을 유지한다.
// 승인된 템플릿 KA01TP261222130254435yvb8Ae4EFEc (2026-12-24): 아이템 목록 예약자명 #{customer} / 예약 일시 #{wishDateLabel} /
// 예식장 #{venueLabel} / 버틀러 #{confirmButlers}, 본문 #{customer} #{weddingDate}, 버튼 report.weddingbutler.co.kr/#{recordCode}.
// 템플릿 변수를 하나라도 빠뜨리면 카카오가 "잘못된 파라미터"로 거절하고, 아이템 값은 23자를 넘으면 거절한다.

type R = Pick<Reservation, "id" | "customer" | "confirmDate" | "confirmTime" | "confirmVenue" | "confirmButlers">;

const ITEM_MAX = 23;
const item = (v: string) => (v.length > ITEM_MAX ? `${v.slice(0, ITEM_MAX - 1)}…` : v);

export function handoverRequestVariables(r: R) {
  return {
    "#{customer}": item(r.customer),
    "#{wishDateLabel}": item(r.confirmDate ? formatWishDateLabel(r.confirmDate, r.confirmTime) : "추후 안내"),
    "#{venueLabel}": item(r.confirmVenue || "추후 안내"),
    "#{confirmButlers}": r.confirmButlers ? `${r.confirmButlers}명` : "추후 안내",
    "#{weddingDate}": weddingLabel(r.confirmDate, r.confirmTime) || r.confirmDate,
    "#{recordCode}": r.id,
  };
}

export function handoverRequestText(r: R) {
  const v = handoverRequestVariables(r);
  return [
    "[웨딩버틀러] 축의금 인계 안내",
    "",
    `예약자명: ${v["#{customer}"]}`,
    `예약 일시: ${v["#{wishDateLabel}"]}`,
    `예식장: ${v["#{venueLabel}"]}`,
    `버틀러: ${v["#{confirmButlers}"]}`,
    "",
    `${r.customer}님, 예식(${v["#{weddingDate}"]}) 후 축의금을 인계받을 분을 알려 주세요.`,
    "아래 주소에서 본인 확인 후 예식 전까지 입력해 주세요.",
    "",
    customerUrl(r.id),
  ].join("\n");
}
