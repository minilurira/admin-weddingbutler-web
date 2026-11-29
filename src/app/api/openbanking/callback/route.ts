import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { completeAuthorization, syncBank } from "@/lib/openbanking";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 금융결제원 사용자 인증을 마치고 돌아오는 주소. 개발자 사이트의 Callback URL 과 같아야 한다.
export async function GET(req: NextRequest) {
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/finance?tab=bank&bank=${q}`, req.url));
    res.cookies.delete({ name: "ob_state", path: "/api/openbanking" });
    return res;
  };
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  const p = req.nextUrl.searchParams;
  const code = p.get("code"), state = p.get("state");
  if (!code) return back("cancelled");
  if (!state || state !== req.cookies.get("ob_state")?.value) return back("state");
  try {
    await completeAuthorization(code);
  } catch (e) {
    console.error("[openbanking] authorize failed", e);
    return back("error");
  }
  await syncBank(); // 실패해도 연결은 됐다. 오류는 화면에 lastError 로 보인다
  return back("connected");
}
