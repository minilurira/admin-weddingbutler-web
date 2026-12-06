import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { setupEditable } from "@/lib/guestbook";
import { createPhotoUploads, guestbookForRecord, lockedResponse } from "@/lib/guestbookRecord";

export const dynamic = "force-dynamic";

// 방명록 메뉴의 사진 업로드 주소. 브라우저가 받은 주소로 Supabase에 바로 올린 뒤 PUT으로 경로를 저장한다.
export async function POST(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const found = await guestbookForRecord(params.code, "customer");
  if ("error" in found) return found.error;
  if (!setupEditable(found.g, found.g.reservation)) return lockedResponse();
  const body = (await req.json().catch(() => null)) as { files?: { type: string; size: number }[] } | null;
  try {
    const uploads = await createPhotoUploads(found.g.id, Array.isArray(body?.files) ? body!.files : []);
    return NextResponse.json({ uploads });
  } catch (e) {
    return NextResponse.json({ error: "upload", message: e instanceof Error ? e.message : "업로드 준비에 실패했어요." }, { status: 400 });
  }
}
