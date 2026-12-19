import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_THANKS_MESSAGE, GUEST_PHOTO_RETENTION_DAYS, coupleNames, parseGuestPhotos, getOrCreateGuestbook, guestUrl, parsePhotos, photoUrl, setupUrl, tabletImageUrl, tabletUrl, thanksUrl, writeState,
} from "@/lib/guestbook";
import { thanksTargets } from "@/lib/guestbookSend";
import { adminPreviewUrl } from "@/lib/records";
import { formatStamp, formatWishDateLabel } from "@/lib/format";
import GuestbookManager, { type GuestbookManagerProps } from "@/components/GuestbookManager";

export const dynamic = "force-dynamic";
// 감사 알림톡을 수백 명에게 보낼 때 시간이 걸린다
export const maxDuration = 60;

function mask(p: string) {
  return p ? `${p.slice(0, 3)}-****-${p.slice(-4)}` : "";
}

export default async function GuestbookPage({ params }: { params: { id: string } }) {
  const exists = await prisma.reservation.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!exists) notFound();
  const g = await getOrCreateGuestbook(params.id);
  const r = g.reservation;
  const [entries, targets, orders] = await Promise.all([
    prisma.guestbookEntry.findMany({ where: { guestbookId: g.id }, orderBy: { createdAt: "desc" } }),
    thanksTargets(g.id),
    prisma.guestbookThanksOrder.findMany({ where: { guestbookId: g.id, status: { not: "pending" } }, orderBy: { createdAt: "desc" } }),
  ]);
  const names = coupleNames(g, r);
  const qr = await QRCode.toDataURL(guestUrl(g.code), { margin: 2, width: 720, color: { dark: "#2B2B2BFF", light: "#FFFFFFFF" } });
  const targetPhones = new Set(targets.map((t) => t.phone));
  for (const e of entries) if (e.thanksStatus === "sent") targetPhones.delete(e.phone);

  const props: GuestbookManagerProps = {
    reservation: {
      id: r.id,
      customer: r.customer,
      couple: r.couple,
      confirmed: r.status === "확정",
      dateLabel: /^\d{4}-\d{2}-\d{2}$/.test(r.confirmDate) ? formatWishDateLabel(r.confirmDate, r.confirmTime) : r.wishDateLabel,
      venue: r.confirmVenue,
    },
    urls: {
      guest: guestUrl(g.code),
      tablet: tabletUrl(g.code),
      tabletLandscape: tabletImageUrl(g.code, "landscape"),
      tabletPortrait: tabletImageUrl(g.code, "portrait"),
      setup: setupUrl(g.reservation.id),
      // 문자 인증 없이 10분 동안 고객 화면(방명록 메뉴)을 여는 서명 링크
      setupPreview: adminPreviewUrl(g.reservation.id),
      thanksPreview: thanksUrl(g.code),
    },
    qr,
    writeState: writeState(r),
    setupNoticeLabel: g.setupNoticeAt ? formatStamp(g.setupNoticeAt) : "",
    thanksSentLabel: g.thanksSentAt ? formatStamp(g.thanksSentAt) : "",
    page: {
      groomName: g.groomName || names.groom,
      brideName: g.brideName || names.bride,
      message: g.message || DEFAULT_THANKS_MESSAGE,
      photos: parsePhotos(g.photos).map((p) => ({ path: p.path, url: photoUrl(p.path) })),
    },
    entries: entries.map((e) => ({
      id: e.id,
      time: formatStamp(e.createdAt),
      side: e.side,
      name: e.name,
      phone: mask(e.phone),
      message: e.message,
      privacy: Boolean(e.privacyConsentAt),
      marketing: Boolean(e.marketingConsentAt),
      thanks: e.thanksStatus,
      phoneDeleted: Boolean(e.phoneDeletedAt),
      photos: parseGuestPhotos(e.photos).map((ph) => ({ path: ph.path, url: photoUrl(ph.path) })),
    })),
    guestPhotoRetentionDays: GUEST_PHOTO_RETENTION_DAYS,
    targetCount: targetPhones.size,
    // 신랑신부가 방명록 메뉴에서 직접 결제하고 보낸 내역
    orders: orders.map((o) => {
      let result: { ok?: number; failed?: number } = {};
      try {
        result = o.result ? JSON.parse(o.result) : {};
      } catch {}
      return {
        paymentId: o.paymentId,
        paidLabel: o.paidAt ? formatStamp(o.paidAt) : "",
        count: o.count,
        amount: o.amount,
        status: o.status,
        ok: result.ok ?? 0,
        failed: result.failed ?? 0,
      };
    }),
  };
  return <GuestbookManager {...props} />;
}
