import crypto from "crypto";
import { NextResponse } from "next/server";
import type { GuestbookEntry } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { loadOpenRecord } from "@/lib/publicRecord";
import { OTP_MAX_ATTEMPTS, OTP_MAX_SENDS_PER_HOUR, OTP_TTL_MS, maskPhone, planCode } from "@/lib/records";
import { sendSms } from "@/lib/sms";
import { thanksSummary } from "@/lib/guestbookSend";
import {
  GUEST_PHOTO_RETENTION_DAYS, MESSAGE_MAX, cleanPhotoPaths, parseGuestPhotos, cleanText, coupleNames, createPhotoUploads, entryView, getOrCreateGuestbook, parsePhotos, photoUrl, publicInfo,
  removePhotos, setupEditable, weddingStarted, type GuestbookWithReservation,
} from "@/lib/guestbook";
import { buildHandover, handoverEditable, readHandover } from "@/lib/handover";

// 축의 기록 주소(report.weddingbutler.co.kr/<예약번호 또는 기록 토큰>)의 "방명록" 메뉴.
// 신랑신부가 사진·감사 문구를 올리고, 예식이 시작되면 하객 축하 메시지를 본다.
// 홈페이지가 문자 인증 쿠키(또는 관리자 미리보기 서명)를 확인한 뒤에만 이 API를 부른다.
//  - phase "prep": 축의 기록이 아직 열리지 않은 확정 예약 (예식 전) → 방명록 메뉴만
//  - phase "open": 축의 기록이 열림(게시·실시간 공유) → 기록 화면 안의 메뉴

export type Viewer = "customer" | "admin";
type Found = { g: GuestbookWithReservation; phase: "prep" | "open" };

/** 기록 주소 코드로 방명록을 찾는다. 열 수 없는 주소면 기록 API와 같은 오류 응답을 돌려준다. */
export async function guestbookForRecord(code: string, viewer: Viewer): Promise<Found | { error: NextResponse }> {
  const found = await loadOpenRecord(code, viewer);
  if (found.error) {
    if (found.preparing) return { g: await getOrCreateGuestbook(found.preparing), phase: "prep" };
    return { error: found.error };
  }
  const r = found.link.reservation;
  if (r.status === "취소") return { error: NextResponse.json({ state: "not_found" }, { status: 404 }) };
  return { g: await getOrCreateGuestbook(r.id), phase: "open" };
}

/** 방명록 메뉴 화면 데이터. 하객 번호는 절대 넣지 않는다. */
export async function coupleView(g: GuestbookWithReservation, phase: Found["phase"], viewer: Viewer) {
  const started = weddingStarted(g.reservation);
  const entries: GuestbookEntry[] = started
    ? await prisma.guestbookEntry.findMany({ where: { guestbookId: g.id }, orderBy: { createdAt: "asc" } })
    : [];
  const names = coupleNames(g, g.reservation);
  return {
    state: "ok",
    phase,
    plan: planCode(g.reservation.confirmPlan),
    coupleName: g.reservation.couple,
    ...publicInfo(g),
    groomName: g.groomName || names.groom,
    brideName: g.brideName || names.bride,
    message: g.message,
    photoItems: parsePhotos(g.photos).map((p) => ({ path: p.path, url: photoUrl(p.path) })),
    // 관리자 미리보기는 보기만 한다 (관리자는 어드민 방명록 관리 화면에서 고친다)
    editable: viewer === "customer" && setupEditable(g, g.reservation),
    thanksSent: Boolean(g.thanksSentAt),
    started,
    entries: entries.map(entryView),
    // 하객이 올린 예식 사진 (올린 순서). 예식 180일 뒤 지워진다
    guestPhotos: entries.flatMap((e) => parseGuestPhotos(e.photos).map((p) => ({ entryId: e.id, name: e.name, side: e.side, path: p.path, url: photoUrl(p.path) }))),
    guestPhotoRetentionDays: GUEST_PHOTO_RETENTION_DAYS,
    guestbookCode: g.code,
    // 예식 후 축의금을 인계받을 분 (신랑신부가 예식 시작 전까지 입력·수정)
    handover: {
      people: readHandover(g, g.reservation),
      editable: viewer === "customer" && handoverEditable(g.reservation),
      savedAt: g.handoverAt ? g.handoverAt.toISOString() : null,
    },
    // 감사 인사 직접 보내기(결제·테스트 발송) 요약. 예식이 시작된 뒤에만
    thanks: started ? await thanksSummary(g, viewer) : null,
  };
}

export function lockedResponse() {
  return NextResponse.json({ error: "locked", message: "감사 인사를 이미 보내서 더 고칠 수 없어요." }, { status: 409 });
}

export async function saveCouplePage(g: GuestbookWithReservation, body: Record<string, unknown>) {
  const photos = cleanPhotoPaths(g.id, body.photos);
  const before = parsePhotos(g.photos).map((p) => p.path);
  await prisma.guestbook.update({
    where: { id: g.id },
    data: {
      photos: JSON.stringify(photos),
      message: cleanText(body.message, MESSAGE_MAX),
      groomName: cleanText(body.groomName, 20).replace(/\n/g, " "),
      brideName: cleanText(body.brideName, 20).replace(/\n/g, " "),
    },
  });
  await removePhotos(before.filter((p) => !photos.some((x) => x.path === p)));
}

/** 신랑신부가 인계받을 분을 저장한다. 예식이 시작되면 409 */
export async function saveHandover(g: GuestbookWithReservation, body: Record<string, unknown>) {
  if (!handoverEditable(g.reservation)) {
    return NextResponse.json({ error: "locked", message: "예식이 시작돼서 여기서는 더 고칠 수 없어요. 현장 버틀러에게 말씀해 주세요." }, { status: 409 });
  }
  const built = buildHandover(body.people, g.reservation);
  if (!built.ok) return NextResponse.json({ error: "invalid", message: built.message }, { status: 400 });
  await prisma.guestbook.update({ where: { id: g.id }, data: { handover: built.stored, handoverAt: new Date() } });
  return NextResponse.json({ ok: true, people: built.people });
}

export { createPhotoUploads };

// ---------- 예식 전 문자 인증 (축의 기록이 열리기 전) ----------

function hashCode(guestbookId: string, code: string) {
  return crypto.createHash("sha256").update(`guestbook:${guestbookId}:${code}`).digest("hex");
}

export async function sendPrepOtp(reservationId: string) {
  const g = await getOrCreateGuestbook(reservationId);
  const recent = await prisma.guestbookAccess.count({
    where: { guestbookId: g.id, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  if (recent >= OTP_MAX_SENDS_PER_HOUR) return NextResponse.json({ error: "too_many_requests" }, { status: 429 });

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await prisma.guestbookAccess.create({
    data: { guestbookId: g.id, codeHash: hashCode(g.id, code), expiresAt: new Date(Date.now() + OTP_TTL_MS) },
  });
  const sent = await sendSms(
    g.reservation.phone,
    `[웨딩버틀러] 축의 기록·방명록 인증번호는 ${code} 입니다. 5분 안에 입력해 주세요.`,
    `guestbook ${reservationId}`,
  );
  if (!sent) return NextResponse.json({ error: "sms_failed" }, { status: 502 });
  return NextResponse.json({ ok: true, phoneMasked: maskPhone(g.reservation.phone) });
}

export async function verifyPrepOtp(reservationId: string, code: string) {
  if (code.length !== 6) return NextResponse.json({ error: "mismatch" }, { status: 400 });
  const g = await getOrCreateGuestbook(reservationId);
  const otp = await prisma.guestbookAccess.findFirst({ where: { guestbookId: g.id }, orderBy: { createdAt: "desc" } });
  if (!otp || otp.verifiedAt || otp.expiresAt.getTime() < Date.now()) return NextResponse.json({ error: "expired" }, { status: 400 });
  if (otp.attempts >= OTP_MAX_ATTEMPTS) return NextResponse.json({ error: "locked" }, { status: 429 });
  const a = Buffer.from(hashCode(g.id, code));
  const b = Buffer.from(otp.codeHash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    await prisma.guestbookAccess.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    return NextResponse.json({ error: "mismatch", remaining: OTP_MAX_ATTEMPTS - otp.attempts - 1 }, { status: 400 });
  }
  await prisma.guestbookAccess.update({ where: { id: otp.id }, data: { verifiedAt: new Date() } });
  return NextResponse.json({ ok: true });
}
