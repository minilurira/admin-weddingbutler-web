import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { publicReviews } from "@/lib/reviews";

export const dynamic = "force-dynamic";

// 홈페이지 메인 후기 영역: 고객이 소개에 동의하고 어드민이 [홈페이지에 올리기]를 누른 후기 (홈페이지 서버만 부른다)
export async function GET(req: NextRequest) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  return NextResponse.json({ reviews: await publicReviews() });
}
