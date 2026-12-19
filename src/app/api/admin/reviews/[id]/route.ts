import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { NAME_MAX, TAG_MAX, ensureReviewTables, parseReviewPhotos, removeReviewPhotos } from "@/lib/reviews";

export const dynamic = "force-dynamic";

// 고객 후기 하나: 홈페이지에 올리기·내리기, 표시 이름·꼬리표 고치기 (id = 후기 id)
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await getServerSession(authOptions))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await ensureReviewTables();
  const rv = await prisma.review.findUnique({ where: { id: params.id } });
  if (!rv) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const data: { publishedAt?: Date | null; displayName?: string; tag?: string } = {};
  if (typeof body.displayName === "string") data.displayName = body.displayName.replace(/\s+/g, " ").trim().slice(0, NAME_MAX * 2);
  if (typeof body.tag === "string") data.tag = body.tag.replace(/\s+/g, " ").trim().slice(0, TAG_MAX);
  if (body.published === true) {
    if (!rv.consentAt) return NextResponse.json({ error: "no_consent", message: "고객이 홈페이지 소개에 동의하지 않은 후기예요." }, { status: 400 });
    data.publishedAt = rv.publishedAt ?? new Date();
  } else if (body.published === false) {
    data.publishedAt = null;
  }
  const saved = await prisma.review.update({ where: { id: rv.id }, data });
  return NextResponse.json({ ok: true, publishedAt: saved.publishedAt?.toISOString() ?? null });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await getServerSession(authOptions))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await ensureReviewTables();
  const rv = await prisma.review.findUnique({ where: { id: params.id } });
  if (!rv) return NextResponse.json({ ok: true });
  await prisma.review.delete({ where: { id: rv.id } });
  await removeReviewPhotos(parseReviewPhotos(rv.photos));
  return NextResponse.json({ ok: true });
}
