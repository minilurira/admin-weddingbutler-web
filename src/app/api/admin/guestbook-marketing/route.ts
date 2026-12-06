import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ensureGuestbookTables } from "@/lib/guestbook";
import { buildXlsx, type Cell } from "@/lib/xlsx";
import { fullStamp, phoneLabel, xlsxResponse } from "@/lib/guestbookXlsx";

export const dynamic = "force-dynamic";

// 마케팅 정보 수신에 동의한 하객 전체 (모든 예식). 같은 번호는 가장 최근 동의 한 줄만.
export async function GET() {
  if (!(await getServerSession(authOptions))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await ensureGuestbookTables();
  const rows = await prisma.guestbookEntry.findMany({
    where: { marketingConsentAt: { not: null }, phone: { not: "" } },
    include: { guestbook: { include: { reservation: { select: { id: true, couple: true, confirmDate: true } } } } },
    orderBy: { marketingConsentAt: "desc" },
  });
  const seen = new Set<string>();
  const list = rows.filter((e) => (seen.has(e.phone) ? false : (seen.add(e.phone), true)));
  const header: Cell[] = ["동의 일시", "이름", "휴대폰", "예식일", "예약번호", "신랑·신부", "동의 문구 버전"];
  const file = buildXlsx([{
    name: "마케팅 동의",
    rows: [header, ...list.map((e) => [
      fullStamp(e.marketingConsentAt), e.name, phoneLabel(e.phone), e.guestbook.reservation.confirmDate, e.guestbook.reservation.id, e.guestbook.reservation.couple, e.consentVersion,
    ] as Cell[])],
    widths: [18, 12, 16, 12, 18, 20, 14],
    boldRows: [0],
  }]);
  return xlsxResponse(file, `마케팅동의_하객_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
