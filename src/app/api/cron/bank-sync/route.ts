import { NextRequest, NextResponse } from "next/server";
import { syncBank } from "@/lib/openbanking";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 매일 06:30(한국) 연결된 사업 계좌의 잔액·거래내역을 가져온다 (vercel.json). 연결 전이면 아무것도 하지 않는다.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET not set" }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await syncBank());
}
