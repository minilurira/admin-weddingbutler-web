import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { viewerOf } from "@/lib/publicRecord";
import { setupEditable } from "@/lib/guestbook";
import { coupleView, guestbookForRecord, lockedResponse, saveCouplePage } from "@/lib/guestbookRecord";

export const dynamic = "force-dynamic";

// 축의 기록 주소의 "방명록" 메뉴 (홈페이지가 문자 인증·관리자 서명을 확인한 뒤 부른다). code = 예약번호 또는 기록 토큰
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const viewer = viewerOf(req.url);
  const found = await guestbookForRecord(params.code, viewer);
  if ("error" in found) return found.error;
  return NextResponse.json(await coupleView(found.g, found.phase, viewer));
}

export async function PUT(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const found = await guestbookForRecord(params.code, "customer");
  if ("error" in found) return found.error;
  if (!setupEditable(found.g, found.g.reservation)) return lockedResponse();
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  await saveCouplePage(found.g, body);
  return NextResponse.json({ ok: true });
}
