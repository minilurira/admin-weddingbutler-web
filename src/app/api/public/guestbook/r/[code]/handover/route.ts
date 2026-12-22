import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { guestbookForRecord, saveHandover } from "@/lib/guestbookRecord";

export const dynamic = "force-dynamic";

// 축의 기록 주소의 "축의금 인계" 메뉴 저장 (홈페이지가 문자 인증을 확인한 고객만 부른다). 읽기는 방명록 GET의 handover.
export async function PUT(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const found = await guestbookForRecord(params.code, "customer");
  if ("error" in found) return found.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  return saveHandover(found.g, body);
}
