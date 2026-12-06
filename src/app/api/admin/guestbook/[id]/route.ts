import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ensureGuestbookTables } from "@/lib/guestbook";
import { buildXlsx, type Cell } from "@/lib/xlsx";
import { fullStamp, phoneLabel, xlsxResponse } from "@/lib/guestbookXlsx";

export const dynamic = "force-dynamic";

// 예약 하나의 방명록 엑셀 (신랑측·신부측 탭). id = 예약번호
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await getServerSession(authOptions))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await ensureGuestbookTables();
  const g = await prisma.guestbook.findUnique({
    where: { reservationId: params.id },
    include: { reservation: true, entries: { orderBy: { createdAt: "asc" } } },
  });
  if (!g) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const header: Cell[] = ["번호", "작성 시각", "이름", "휴대폰", "축하 메시지", "감사 인사 동의", "마케팅 동의", "감사 인사"];
  const sheetOf = (side: string) => {
    const rows = g.entries.filter((e) => e.side === side);
    return {
      name: side,
      rows: [header, ...rows.map((e, i) => [
        i + 1, fullStamp(e.createdAt), e.name, phoneLabel(e.phone), e.message,
        e.privacyConsentAt ? "동의" : "", e.marketingConsentAt ? "동의" : "",
        e.thanksStatus === "sent" ? "보냄" : e.thanksStatus === "failed" ? "실패" : "",
      ] as Cell[])],
      widths: [6, 18, 12, 16, 50, 12, 10, 10],
      boldRows: [0],
    };
  };
  const file = buildXlsx([sheetOf("신랑측"), sheetOf("신부측")]);
  return xlsxResponse(file, `방명록_${g.reservation.couple || g.reservation.customer}_${g.reservation.confirmDate}.xlsx`);
}
