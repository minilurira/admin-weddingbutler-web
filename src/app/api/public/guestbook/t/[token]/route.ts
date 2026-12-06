import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { prisma } from "@/lib/prisma";
import { DEFAULT_THANKS_MESSAGE, ensureGuestbookTables, findByCode, isEntryToken, isGuestbookCode, publicInfo, thanksOpen } from "@/lib/guestbook";

export const dynamic = "force-dynamic";

// 감사 인사 화면 (홈페이지 /t/<token>). 하객별 토큰이면 이름을 넣고, 방명록 코드면 이름 없이 보여 준다.
export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const token = params.token;
  let guestName = "";
  let g = isGuestbookCode(token) ? await findByCode(token) : null;
  if (!g && isEntryToken(token)) {
    await ensureGuestbookTables();
    const e = await prisma.guestbookEntry.findUnique({ where: { token }, include: { guestbook: { include: { reservation: true } } } });
    if (e) {
      g = e.guestbook;
      guestName = e.name;
    }
  }
  if (!g) return NextResponse.json({ state: "not_found" }, { status: 404 });
  if (!thanksOpen(g.reservation)) return NextResponse.json({ state: "expired" }, { status: 410 });
  return NextResponse.json({ state: "ok", guestName, message: g.message.trim() || DEFAULT_THANKS_MESSAGE, ...publicInfo(g) });
}
