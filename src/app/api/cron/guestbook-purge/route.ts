import { NextRequest, NextResponse } from "next/server";
import { purgeExpiredPhones } from "@/lib/guestbook";

export const dynamic = "force-dynamic";

// Vercel Cron이 매일 04:00(한국)에 호출한다 (vercel.json). 마케팅 동의가 없는 하객 번호를 예식 30일 뒤 지운다.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET not set" }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const cleared = await purgeExpiredPhones();
  return NextResponse.json({ cleared });
}
