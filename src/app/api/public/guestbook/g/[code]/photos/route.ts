import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { prisma } from "@/lib/prisma";
import {
  GUEST_PHOTO_MAX, cleanGuestPhotoPaths, createGuestPhotoUploads, findByCode, isEntryToken, parseGuestPhotos, writeState,
} from "@/lib/guestbook";

export const dynamic = "force-dynamic";

// 하객이 방명록을 남긴 뒤 예식 사진을 올린다 (홈페이지 /g/<code>). 방명록이 열려 있는 동안만, 한 사람 5장까지.
//  { action: "uploads", token, files: [{type, size}] } → 서명된 업로드 주소
//  { action: "commit", token, paths: [...] } → 올린 사진을 방명록 줄에 붙인다
export async function POST(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const g = await findByCode(params.code);
  if (!g) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (writeState(g.reservation) !== "open") return NextResponse.json({ error: "closed", message: "방명록이 닫혀서 사진을 올릴 수 없어요." }, { status: 409 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const token = typeof body?.token === "string" ? body.token : "";
  if (!isEntryToken(token)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const entry = await prisma.guestbookEntry.findFirst({ where: { guestbookId: g.id, token } });
  if (!entry) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const current = parseGuestPhotos(entry.photos);
  const room = GUEST_PHOTO_MAX - current.length;

  if (body?.action === "uploads") {
    const files = Array.isArray(body.files) ? (body.files as { type: string; size: number }[]) : [];
    if (room <= 0) return NextResponse.json({ error: "full", message: `사진은 한 사람 ${GUEST_PHOTO_MAX}장까지 올릴 수 있어요.` }, { status: 409 });
    if (!files.length || files.length > room) return NextResponse.json({ error: "too_many", message: `사진은 ${room}장 더 올릴 수 있어요.` }, { status: 400 });
    try {
      return NextResponse.json({ uploads: await createGuestPhotoUploads(g.id, files, room) });
    } catch (e) {
      return NextResponse.json({ error: "upload", message: e instanceof Error ? e.message : "사진을 올리지 못했어요." }, { status: 400 });
    }
  }

  if (body?.action === "commit") {
    const have = new Set(current.map((p) => p.path));
    const added = cleanGuestPhotoPaths(g.id, body.paths).filter((p) => !have.has(p)).slice(0, Math.max(0, room));
    const photos = [...current, ...added.map((path) => ({ path }))];
    await prisma.guestbookEntry.update({ where: { id: entry.id }, data: { photos: JSON.stringify(photos) } });
    return NextResponse.json({ ok: true, photoCount: photos.length, photoMax: GUEST_PHOTO_MAX });
  }

  return NextResponse.json({ error: "bad_request" }, { status: 400 });
}
