import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { viewerOf } from "@/lib/publicRecord";
import { prisma } from "@/lib/prisma";
import { weddingStarted } from "@/lib/guestbook";
import { guestbookForRecord } from "@/lib/guestbookRecord";
import { buildXlsx, type Cell } from "@/lib/xlsx";
import { fullStamp, xlsxResponse } from "@/lib/guestbookXlsx";

export const dynamic = "force-dynamic";

// 신랑신부용 방명록 엑셀 (신랑측·신부측 탭). 하객 휴대폰 번호는 웨딩버틀러가 감사 인사용으로만 받은 것이라 넣지 않는다.
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const found = await guestbookForRecord(params.code, viewerOf(req.url));
  if ("error" in found) return found.error;
  const { g } = found;
  if (!weddingStarted(g.reservation)) return NextResponse.json({ error: "not_started" }, { status: 409 });
  const entries = await prisma.guestbookEntry.findMany({ where: { guestbookId: g.id }, orderBy: { createdAt: "asc" } });
  const header: Cell[] = ["번호", "작성 시각", "이름", "축하 메시지"];
  const sheetOf = (side: string) => {
    const rows = entries.filter((e) => e.side === side);
    return {
      name: side,
      rows: [header, ...rows.map((e, i) => [i + 1, fullStamp(e.createdAt), e.name, e.message] as Cell[])],
      widths: [6, 18, 12, 60],
      boldRows: [0],
    };
  };
  const file = buildXlsx([sheetOf("신랑측"), sheetOf("신부측")]);
  return xlsxResponse(file, `방명록_${g.reservation.couple || g.reservation.customer}_${g.reservation.confirmDate}.xlsx`);
}
