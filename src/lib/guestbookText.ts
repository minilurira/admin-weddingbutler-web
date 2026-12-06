import { coupleLabel, coupleNames, setupUrl, thanksUrl, weddingLabel, type GuestbookWithReservation } from "@/lib/guestbook";

// 방명록 알림톡·문자 본문. 알림톡 템플릿(솔라피에 등록한 내용)과 같은 문장을 유지한다.

/** 예약 확정 후 신랑신부에게: 사진·감사 문구 올리기 안내 */
export function setupNoticeVariables(g: GuestbookWithReservation) {
  const r = g.reservation;
  return {
    "#{customer}": r.customer,
    "#{weddingDate}": weddingLabel(r.confirmDate, r.confirmTime) || r.confirmDate,
    "#{venue}": r.confirmVenue || "추후 안내",
    "#{recordCode}": r.id,
  };
}

export function setupNoticeText(g: GuestbookWithReservation) {
  const v = setupNoticeVariables(g);
  return [
    "[웨딩버틀러] QR 방명록·감사 인사 안내",
    "",
    `${v["#{customer}"]}님, 예약이 확정되어 QR 방명록과 감사 인사 페이지를 준비해 드려요.`,
    "",
    `■ 예식: ${v["#{weddingDate}"]}`,
    `■ 장소: ${v["#{venue}"]}`,
    "",
    "아래 축의 기록 주소의 [방명록] 메뉴에서 두 분의 사진과 감사 문구를 올려 주세요. 예약하신 휴대폰 번호로 본인 확인 후 열려요. 올려 주신 사진은 예식장 QR 화면과, 예식 후 하객분들께 보내는 감사 인사 페이지에 쓰여요. 예식 당일부터는 같은 주소에서 축의 기록과 하객 방명록도 볼 수 있어요.",
    "",
    setupUrl(g.reservation.id),
  ].join("\n");
}

/** 예식 후 하객에게: 감사 인사 */
export function guestThanksVariables(g: GuestbookWithReservation, guestName: string, entryToken: string) {
  return {
    "#{guest}": guestName,
    "#{couple}": coupleLabel(coupleNames(g, g.reservation)),
    "#{token}": entryToken,
  };
}

export function guestThanksText(g: GuestbookWithReservation, guestName: string, entryToken: string) {
  const v = guestThanksVariables(g, guestName, entryToken);
  return [
    `${v["#{couple}"]} 두 사람이 결혼식에 와 주신 분들께 감사 인사를 남겼습니다.`,
    "",
    `안녕하세요, ${v["#{guest}"]}님.`,
    `${v["#{couple}"]}의 결혼식에 와 주시고 방명록을 남겨 주셔서 감사합니다.`,
    "",
    "두 사람이 직접 전하는 감사 인사를 아래 주소에서 확인해 주세요.",
    thanksUrl(entryToken),
    "",
    "※ 이 메시지는 예식장 방명록에 남겨 주신 번호로 1회 발송되었습니다.",
  ].join("\n");
}
