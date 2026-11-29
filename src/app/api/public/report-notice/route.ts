import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { sendErrorRoomMessage } from "@/lib/errorLog";

export const dynamic = "force-dynamic";

/** 홈페이지가 주간 점검 결과를 넘기면 오류 알림방에 "점검 리포트" 제목으로 보낸다. */
export async function POST(req: NextRequest) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as { body?: string; ok?: boolean };
  if (typeof b.body !== "string" || !b.body.trim()) return NextResponse.json({ error: "body required" }, { status: 400 });
  const sent = await sendErrorRoomMessage({
    tag: "점검 리포트",
    emoji: b.ok ? "📋" : "⚠️",
    where: "주간 점검",
    style: b.ok ? "blue" : "yellow",
    body: b.body.trim().slice(0, 1000),
  });
  if (!sent) return NextResponse.json({ error: "error room not configured or send failed" }, { status: 502 });
  return new NextResponse(null, { status: 204 });
}
