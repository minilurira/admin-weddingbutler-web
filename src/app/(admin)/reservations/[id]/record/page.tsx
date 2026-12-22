import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { RETENTION_DAYS, adminPreviewUrl, customerUrl, toKstInput } from "@/lib/records";
import { ensureGuestbookTables } from "@/lib/guestbook";
import { handoverLabel, readHandover } from "@/lib/handover";
import RecordEditor, { type RecordEditorProps } from "@/components/RecordEditor";

export const dynamic = "force-dynamic";

// 서버 시간대와 무관하게 KST로 표시
function kstDate(d: Date) {
  const k = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return `${k.getUTCFullYear()}. ${k.getUTCMonth() + 1}. ${k.getUTCDate()}.`;
}

function kstStamp(d: Date) {
  return `${kstDate(d)} ${toKstInput(d).slice(11)}`;
}

export default async function RecordPage({ params }: { params: { id: string } }) {
  const r = await prisma.reservation.findUnique({
    where: { id: params.id },
    include: {
      recordLink: {
        include: {
          entries: { orderBy: { envelopeNo: "asc" } },
          accesses: { where: { kind: "view", viewer: "customer" }, orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });
  if (!r) notFound();
  const link = r.recordLink;
  // 인수자 칸이 비어 있으면 신랑신부가 입력한 "축의금 인계받을 분"으로 채워 둔다
  let receiverDefault = "";
  if (!link?.receiverLabel) {
    try {
      await ensureGuestbookTables();
      const g = await prisma.guestbook.findUnique({ where: { reservationId: r.id }, select: { handover: true } });
      receiverDefault = handoverLabel(readHandover(g, r));
    } catch {
      receiverDefault = "";
    }
  }

  const props: RecordEditorProps = {
    reservation: {
      id: r.id,
      customer: r.customer,
      couple: r.couple,
      plan: r.confirmPlan,
      dateLabel: `${r.confirmDate} ${r.confirmTime}`,
      venue: r.confirmVenue,
      butlers: r.confirmButlers,
    },
    codeUrl: customerUrl(r.id),
    link: link
      ? {
          status: link.status,
          url: customerUrl(r.id),
          previewUrl: adminPreviewUrl(link.token),
          version: link.version,
          publishedLabel: link.publishedAt ? kstStamp(link.publishedAt) : "",
          expiresLabel: link.expiresAt ? kstDate(link.expiresAt) : "",
          lastViewedLabel: link.accesses[0] ? kstStamp(link.accesses[0].createdAt) : "",
        }
      : null,
    initial: {
      // 기록을 처음 만들 때는 고객이 예약 때 고른 봉투 처리 방식(밀봉/개봉 집계)을 기본으로 쓴다
      recordMode: (link ? link.recordMode : r.envelopeMode) === "sealed" ? ("sealed" as const) : ("opened" as const),
      handoverAt: toKstInput(link?.handoverAt ?? null),
      handoverEnvelopeCount: link?.handoverEnvelopeCount ?? 0,
      receiverLabel: link?.receiverLabel || receiverDefault,
      staffCount: link?.staffCount || r.confirmButlers,
      videoUrl: link?.videoUrl ?? "",
      videoUrl2: link?.videoUrl2 ?? "",
      entries: (link?.entries ?? []).map((e) => ({
        envelopeNo: e.envelopeNo,
        side: e.side === "신부측" ? ("신부측" as const) : ("신랑측" as const),
        name: e.name,
        relation: e.relation,
        amount: e.amount,
        tickets: e.tickets,
        memo: e.memo,
      })),
    },
    retentionDays: RETENTION_DAYS,
  };

  return <RecordEditor {...props} />;
}
