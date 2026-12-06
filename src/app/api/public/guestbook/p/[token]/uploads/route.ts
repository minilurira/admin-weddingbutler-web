import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { createPhotoUploads, findBySetupToken, setupEditable } from "@/lib/guestbook";

export const dynamic = "force-dynamic";

// 신랑신부 화면의 사진 업로드 주소. 브라우저가 받은 주소로 Supabase에 바로 올린 뒤 PUT으로 경로를 저장한다.
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const g = await findBySetupToken(params.token);
  if (!g || g.reservation.status === "취소") return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!setupEditable(g, g.reservation)) return NextResponse.json({ error: "locked", message: "감사 인사를 이미 보내서 더 고칠 수 없어요." }, { status: 409 });
  const body = (await req.json().catch(() => null)) as { files?: { type: string; size: number }[] } | null;
  try {
    const uploads = await createPhotoUploads(g.id, Array.isArray(body?.files) ? body!.files : []);
    return NextResponse.json({ uploads });
  } catch (e) {
    return NextResponse.json({ error: "upload", message: e instanceof Error ? e.message : "업로드 준비에 실패했어요." }, { status: 400 });
  }
}
