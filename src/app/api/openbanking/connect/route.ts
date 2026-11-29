import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { authorizeUrl, openbankingConfig } from "@/lib/openbanking";

export const dynamic = "force-dynamic";

// 손익관리 > 통장 잔액의 [계좌 연결]: 금융결제원 사용자 인증 화면으로 보낸다. state 는 쿠키로 확인한다.
export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (!openbankingConfig()) return NextResponse.redirect(new URL("/finance?tab=bank&bank=noconfig", req.url));
  const state = randomBytes(16).toString("hex"); // 32자
  const res = NextResponse.redirect(authorizeUrl(state));
  res.cookies.set("ob_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/openbanking", maxAge: 600 });
  return res;
}
