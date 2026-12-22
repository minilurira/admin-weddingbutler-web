"use server";

import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { MESSAGE_MAX, cleanPhotoPaths, parseGuestPhotos, cleanText, createPhotoUploads, ensureGuestbookTables, getOrCreateGuestbook, parsePhotos, removePhotos } from "@/lib/guestbook";
import { sendGuestThanks, sendSetupNotice } from "@/lib/guestbookSend";
import { buildHandover, handoverLabel } from "@/lib/handover";
import { handoverRequestText, handoverRequestVariables } from "@/lib/handoverText";
import { sendHandoverRequestAlimtalk } from "@/lib/alimtalk";

async function requireSession() {
  const session = await getServerSession(authOptions);
  if (!session) throw new Error("로그인이 필요합니다.");
  return session;
}

function revalidate(reservationId: string) {
  revalidatePath(`/reservations/${reservationId}/guestbook`);
  revalidatePath("/reservations");
}

/** 감사 인사 페이지(사진·문구·서명) 저장. 관리자는 감사 인사를 보낸 뒤에도 고칠 수 있다. */
export async function saveThanksPage(reservationId: string, input: { groomName: string; brideName: string; message: string; photos: string[] }) {
  await requireSession();
  const g = await getOrCreateGuestbook(reservationId);
  const photos = cleanPhotoPaths(g.id, input.photos);
  const before = parsePhotos(g.photos).map((p) => p.path);
  await prisma.guestbook.update({
    where: { id: g.id },
    data: {
      photos: JSON.stringify(photos),
      message: cleanText(input.message, MESSAGE_MAX),
      groomName: cleanText(input.groomName, 20).replace(/\n/g, " "),
      brideName: cleanText(input.brideName, 20).replace(/\n/g, " "),
    },
  });
  await removePhotos(before.filter((p) => !photos.some((x) => x.path === p)));
  revalidate(reservationId);
  return { message: "감사 인사 페이지를 저장했습니다." };
}

export async function createGuestbookPhotoUploads(reservationId: string, files: { type: string; size: number }[]) {
  await requireSession();
  const g = await getOrCreateGuestbook(reservationId);
  return createPhotoUploads(g.id, files);
}

export async function resendSetupNotice(reservationId: string) {
  await requireSession();
  const r = await sendSetupNotice(reservationId, true);
  revalidate(reservationId);
  return { ok: r.sent, message: r.sent ? `사진·문구 올리기 안내를 보냈습니다. (${r.detail})` : `보내지 못했습니다: ${r.detail}` };
}

export async function sendThanksNow(reservationId: string) {
  await requireSession();
  const r = await sendGuestThanks(reservationId);
  revalidate(reservationId);
  if (!r.configured) return { ok: false, message: "솔라피 설정이 없어 보내지 못했습니다." };
  if (!r.ok && !r.failed) return { ok: false, message: "보낼 하객이 없습니다." };
  return { ok: r.ok > 0, message: `감사 인사를 ${r.ok}명에게 보냈습니다 (${r.channel})${r.failed ? `. ${r.failed}명은 실패했어요` : ""}.` };
}

export async function deleteGuestEntry(entryId: string) {
  await requireSession();
  await ensureGuestbookTables();
  const e = await prisma.guestbookEntry.delete({ where: { id: entryId }, include: { guestbook: { select: { reservationId: true } } } });
  await removePhotos(parseGuestPhotos(e.photos).map((p) => p.path));
  revalidate(e.guestbook.reservationId);
  return { message: "방명록 한 줄을 지웠습니다." };
}

/** 마케팅 수신 거부(동의 철회). 감사 인사 동의도 없으면 번호까지 지운다. */
export async function revokeMarketing(entryId: string) {
  await requireSession();
  await ensureGuestbookTables();
  const e = await prisma.guestbookEntry.findUniqueOrThrow({ where: { id: entryId }, include: { guestbook: { select: { reservationId: true } } } });
  await prisma.guestbookEntry.update({
    where: { id: entryId },
    data: { marketingConsentAt: null, ...(e.privacyConsentAt ? {} : { phone: "", phoneDeletedAt: new Date() }) },
  });
  revalidate(e.guestbook.reservationId);
  return { message: "마케팅 수신 동의를 철회 처리했습니다." };
}

/** 하객이 올린 예식 사진 한 장 지우기 (이상한 사진 정리) */
export async function deleteGuestPhoto(entryId: string, path: string) {
  await requireSession();
  await ensureGuestbookTables();
  const e = await prisma.guestbookEntry.findUniqueOrThrow({ where: { id: entryId }, include: { guestbook: { select: { reservationId: true } } } });
  const photos = parseGuestPhotos(e.photos);
  if (!photos.some((p) => p.path === path)) return { message: "이미 지워진 사진이에요." };
  await prisma.guestbookEntry.update({ where: { id: entryId }, data: { photos: JSON.stringify(photos.filter((p) => p.path !== path)) } });
  await removePhotos([path]);
  revalidate(e.guestbook.reservationId);
  return { message: "사진을 지웠습니다." };
}

/** 축의금 인계받을 분을 관리자가 고친다 (예식이 시작된 뒤에도 가능). 축의 기록이 있고 인수자 칸이 비어 있으면 함께 채운다. */
export async function saveHandoverByAdmin(reservationId: string, people: { side: string; name: string; relation: string; phone: string }[]) {
  await requireSession();
  const g = await getOrCreateGuestbook(reservationId);
  const built = buildHandover(people, g.reservation);
  if (!built.ok) throw new Error(built.message);
  await prisma.guestbook.update({ where: { id: g.id }, data: { handover: built.stored, handoverAt: new Date() } });
  const label = handoverLabel(built.people);
  if (label) await prisma.recordLink.updateMany({ where: { reservationId, receiverLabel: "" }, data: { receiverLabel: label } });
  revalidate(reservationId);
  return { message: "인계받을 분을 저장했습니다." };
}

/** 인계받을 분 입력 안내를 지금 보낸다 (예약 상세 카드의 버튼. 7일 전 자동 발송이 지난 예약 등) */
export async function sendHandoverRequestNow(reservationId: string) {
  await requireSession();
  const r = await prisma.reservation.findUniqueOrThrow({ where: { id: reservationId } });
  if (r.status !== "확정") throw new Error("확정된 예약에만 보낼 수 있어요.");
  const res = await sendHandoverRequestAlimtalk(r.id, r.phone, handoverRequestVariables(r), handoverRequestText(r));
  if (!res.sent) throw new Error(`보내지 못했습니다 (${res.detail}).`);
  await prisma.note.create({ data: { reservationId: r.id, text: `인계받을 분 안내 발송 (${res.detail})` } });
  revalidate(reservationId);
  return { message: `인계받을 분 입력 안내를 보냈습니다 (${res.detail}).` };
}
