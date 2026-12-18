import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRecordApiKey } from "@/lib/publicApi";
import { loadOpenRecord, viewerOf } from "@/lib/publicRecord";
import { customerView, ensureReviewTables, validateInput } from "@/lib/reviews";

export const dynamic = "force-dynamic";

// 축의 기록 주소의 "후기" 메뉴 (홈페이지가 문자 인증·관리자 서명을 확인한 뒤 부른다). code = 예약번호 또는 기록 토큰
// 축의 기록이 열린 뒤(예식 후)에만 쓸 수 있다.
async function openReservation(code: string, viewer: "customer" | "admin") {
  const found = await loadOpenRecord(code, viewer);
  if (found.error) return { error: found.error };
  const r = found.link.reservation;
  if (r.status === "취소") return { error: NextResponse.json({ state: "not_found" }, { status: 404 }) };
  return { r };
}

export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const viewer = viewerOf(req.url);
  const found = await openReservation(params.code, viewer);
  if ("error" in found) return found.error;
  await ensureReviewTables();
  const rv = await prisma.review.findUnique({ where: { reservationId: found.r.id } });
  return NextResponse.json(customerView(rv, viewer));
}

export async function PUT(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const found = await openReservation(params.code, "customer");
  if ("error" in found) return found.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const input = validateInput(body);
  if ("error" in input) return NextResponse.json({ error: "invalid", message: input.error }, { status: 400 });

  await ensureReviewTables();
  const r = found.r;
  const before = await prisma.review.findUnique({ where: { reservationId: r.id } });
  if (before?.publishedAt) {
    return NextResponse.json({ error: "locked", message: "홈페이지에 소개된 후기라 고칠 수 없어요. 고치거나 내리고 싶으시면 고객센터로 연락 주세요." }, { status: 409 });
  }
  const consentAt = input.consent ? before?.consentAt ?? new Date() : null;
  const data = { rating: input.rating, side: input.side, body: input.text, consentAt };
  const rv = before
    ? await prisma.review.update({ where: { id: before.id }, data })
    : await prisma.review.create({ data: { ...data, reservationId: r.id, displayName: "", tag: "" } });
  return NextResponse.json(customerView(rv, "customer"));
}
