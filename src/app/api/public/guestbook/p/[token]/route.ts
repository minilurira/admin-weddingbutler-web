import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { prisma } from "@/lib/prisma";
import {
  MESSAGE_MAX, cleanPhotoPaths, cleanText, entryView, findBySetupToken, parsePhotos, photoUrl, publicInfo, removePhotos, setupEditable, weddingStarted, coupleNames,
} from "@/lib/guestbook";

export const dynamic = "force-dynamic";

// 신랑신부 사진·감사 문구 화면 (홈페이지 /p/<setupToken>). 예식이 시작되면 하객 축하 메시지(번호 제외)도 돌려준다.
export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const g = await findBySetupToken(params.token);
  if (!g || g.reservation.status === "취소") return NextResponse.json({ state: "not_found" }, { status: 404 });
  const started = weddingStarted(g.reservation);
  const entries = started ? await prisma.guestbookEntry.findMany({ where: { guestbookId: g.id }, orderBy: { createdAt: "asc" } }) : [];
  const names = coupleNames(g, g.reservation);
  return NextResponse.json({
    state: "ok",
    ...publicInfo(g),
    groomName: g.groomName || names.groom,
    brideName: g.brideName || names.bride,
    message: g.message,
    photoItems: parsePhotos(g.photos).map((p) => ({ path: p.path, url: photoUrl(p.path) })),
    editable: setupEditable(g, g.reservation),
    thanksSent: Boolean(g.thanksSentAt),
    started,
    entries: entries.map(entryView),
    guestbookCode: g.code,
  });
}

export async function PUT(req: NextRequest, { params }: { params: { token: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const g = await findBySetupToken(params.token);
  if (!g || g.reservation.status === "취소") return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!setupEditable(g, g.reservation)) return NextResponse.json({ error: "locked", message: "감사 인사를 이미 보내서 더 고칠 수 없어요." }, { status: 409 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });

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
  return NextResponse.json({ ok: true });
}
