import { adminPreviewUrl } from "@/lib/records";
import { ensureGuestbookTables, parsePhotos } from "@/lib/guestbook";
import { readHandover } from "@/lib/handover";
import { ensureReviewTables, reviewPhotoItems } from "@/lib/reviews";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { toRow } from "@/lib/view";
import { CARD } from "@/lib/badge";
import { formatStamp, isWeddingPast, sortByUpcoming } from "@/lib/format";
import ReservationListControls from "@/components/ReservationListControls";
import { getReservationSource } from "@/lib/reservationSource";
import { getReservationEmail } from "@/lib/reservationEmail";
import { listCashReceipts } from "@/lib/cashReceipt";
import ReservationDetail, { type DetailReservation } from "@/components/ReservationDetail";

export const dynamic = "force-dynamic";

function buildDetail(r: NonNullable<Awaited<ReturnType<typeof loadReservation>>>, cashReceipts: DetailReservation["cashReceipts"], source: string, guestbook: DetailReservation["guestbook"], email: string): DetailReservation {
  return {
    guestbook,
    handover: null,
    review: null,
    id: r.id,
    customer: r.customer,
    couple: r.couple,
    side: r.side,
    phone: r.phone,
    email,
    createdAtLabel: formatStamp(r.requestedAt),
    wishDateLabel: r.wishDateLabel,
    venueLabel: r.venueLabel,
    guestsLabel: r.guestsLabel,
    memo: r.memo,
    customerMemo: r.customerMemo,
    source,
    status: r.status,
    weddingPast: r.status !== "취소" && isWeddingPast(r.confirmDate, r.confirmTime),
    requestedPlan: r.requestedPlan,
    paidAmount: r.paidAmount,
    paymentType: r.paymentType,
    requestedTotal: r.requestedTotal,
    requestedExtraButlers: r.requestedExtraButlers,
    travelRegion: r.travelRegion,
    alimtalkLabel: r.alimtalkAt ? formatStamp(r.alimtalkAt) : "이력 없음",
    cancel: r.status === "취소"
      ? { reason: r.cancelReason, atLabel: r.cancelledAt ? formatStamp(r.cancelledAt) : "", refundAmount: r.refundAmount }
      : null,
    recordStatus: recordStatusOf(r.recordLink?.status),
    // 관리자 전용 서명 주소: 고객 화면을 인증 없이, 게시 전이어도 그대로 볼 수 있다
    recordPreviewUrl: r.recordLink ? adminPreviewUrl(r.recordLink.token) : null,
    paymentLinks: r.paymentLinks.map((l) => ({
      id: l.id,
      amount: l.amount,
      url: l.url,
      status: l.status === "sent" && l.expiresAt.getTime() < Date.now() ? "expired" : (l.status as "sent" | "paid" | "cancelled"),
      createdLabel: formatStamp(l.createdAt),
      expiresLabel: formatStamp(l.expiresAt),
      paidLabel: l.paidAt ? formatStamp(l.paidAt) : "",
      sentVia: l.sentVia,
      refundedAmount: l.refundedAmount,
    })),
    cashReceipts,
    notes: r.notes.map((n) => ({ id: n.id, when: formatStamp(n.createdAt), text: n.text })),
    confirm: {
      plan: r.confirmPlan,
      date: r.confirmDate,
      time: r.confirmTime,
      venue: r.confirmVenue,
      butlers: r.confirmButlers,
      extraGuests: r.confirmExtraGuests,
      discount: r.confirmDiscount,
      travelFee: r.confirmTravelFee,
      envelopeMode: r.envelopeMode,
      hours: r.confirmHours,
      note: r.confirmNote,
    },
  };
}

function recordStatusOf(status: string | undefined): DetailReservation["recordStatus"] {
  return status === "draft" || status === "live" || status === "published" || status === "revoked" ? status : "none";
}

/** 예약 상세의 QR 방명록 카드 요약. 표를 아직 못 만들었으면(DB 오류) null — 카드는 그래도 보인다 */
async function guestbookSummary(reservationId: string): Promise<DetailReservation["guestbook"]> {
  try {
    await ensureGuestbookTables();
    const g = await prisma.guestbook.findUnique({ where: { reservationId }, include: { _count: { select: { entries: true } } } });
    if (!g) return null;
    return { count: g._count.entries, photos: parsePhotos(g.photos).length, setupNoticed: Boolean(g.setupNoticeAt), thanksSent: Boolean(g.thanksSentAt) };
  } catch {
    return null;
  }
}

/** 예약 상세의 "축의금 인계받을 분" 카드. 확정 예약만 (표를 못 만들었으면 null) */
async function handoverSummary(r: { id: string; status: string; side: string; confirmPlan: string }): Promise<DetailReservation["handover"]> {
  if (r.status !== "확정") return null;
  try {
    await ensureGuestbookTables();
    const g = await prisma.guestbook.findUnique({ where: { reservationId: r.id }, select: { handover: true, handoverAt: true } });
    return { people: readHandover(g, r), savedAt: g?.handoverAt ? formatStamp(g.handoverAt) : "" };
  } catch {
    return null;
  }
}

/** 예약 상세의 고객 후기 카드 요약. 후기가 없거나 표를 못 만들었으면 null */
async function reviewSummary(reservationId: string): Promise<DetailReservation["review"]> {
  try {
    await ensureReviewTables();
    const rv = await prisma.review.findUnique({ where: { reservationId } });
    if (!rv) return null;
    return { rating: rv.rating, side: rv.side, body: rv.body, consent: Boolean(rv.consentAt), published: Boolean(rv.publishedAt), photos: reviewPhotoItems(rv.photos).map((p) => p.url) };
  } catch {
    return null;
  }
}

async function loadReservation(id: string) {
  return prisma.reservation.findUnique({
    where: { id },
    include: {
      notes: { orderBy: { createdAt: "asc" } },
      recordLink: { select: { status: true, token: true } },
      paymentLinks: { orderBy: { createdAt: "desc" } },
    },
  });
}

export default async function ReservationsPage({
  searchParams,
}: {
  searchParams: { filter?: string; q?: string; id?: string; cancelled?: string };
}) {
  const filter = searchParams.filter && ["신규요청", "확정", "취소"].includes(searchParams.filter) ? searchParams.filter : "전체";
  const q = (searchParams.q ?? "").trim();

  const all = await prisma.reservation.findMany({ orderBy: { requestedAt: "desc" } });
  // "전체" 목록에서는 취소 건을 기본으로 가린다. 취소 탭을 보거나 검색 중이거나 "취소 보기"를 눌렀을 때만 보인다.
  const showCancelled = searchParams.cancelled === "show";
  const cancelledCount = all.filter((r) => r.status === "취소").length;
  const hideCancelled = filter === "전체" && !q && !showCancelled;
  const filtered = sortByUpcoming(all).filter((it) => {
    if (hideCancelled && it.status === "취소") return false;
    const matchesFilter = filter === "전체" || it.status === filter;
    const matchesQuery = !q || `${it.customer}${it.confirmVenue}${it.id}`.toLowerCase().includes(q.toLowerCase());
    return matchesFilter && matchesQuery;
  });

  // 목록 카드에 보여 줄 버틀러 배정 현황: 예약별 배정된 버틀러 이름
  const assignedBy = new Map<string, string[]>();
  for (const sh of await prisma.butlerShift.findMany({ where: { reservationId: { in: filtered.map((r) => r.id) } }, select: { reservationId: true, butler: { select: { name: true } } }, orderBy: { createdAt: "asc" } })) {
    assignedBy.set(sh.reservationId, [...(assignedBy.get(sh.reservationId) ?? []), sh.butler.name]);
  }

  const explicitlyOpened = Boolean(searchParams.id);
  const selectedId = searchParams.id ?? filtered[0]?.id ?? all[0]?.id;
  const selected = selectedId ? await loadReservation(selectedId) : null;

  const listParams = new URLSearchParams();
  if (filter !== "전체") listParams.set("filter", filter);
  if (q) listParams.set("q", q);
  if (showCancelled) listParams.set("cancelled", "show");
  const toggleParams = new URLSearchParams(listParams);
  if (showCancelled) toggleParams.delete("cancelled");
  else toggleParams.set("cancelled", "show");

  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "stretch", flex: 1, minWidth: 0 }}>
      {/* List pane: hidden on mobile once a reservation is opened (id param present).
          The 340px cap only applies on desktop (CSS) - on mobile the detail pane is
          hidden entirely, so the list should use the full width instead of leaving
          a blank gap where the (invisible) detail pane would have sat. */}
      <main
        className={[explicitlyOpened ? "wb-list-pane-hidden" : "", selected ? "wb-list-pane-capped" : ""].filter(Boolean).join(" ") || undefined}
        style={{ flex: "1 1 240px", minWidth: 0, boxSizing: "border-box", padding: "6px clamp(16px, 4vw, 28px) 48px" }}
      >
        <ReservationListControls
          currentFilter={filter}
          counts={{
            전체: all.length,
            ...Object.fromEntries(["신규요청", "확정", "취소"].map((st) => [st, all.filter((r) => r.status === st).length])),
          }}
        />

        {filter === "전체" && !q && cancelledCount > 0 && (
          <Link
            href={`/reservations${toggleParams.toString() ? `?${toggleParams.toString()}` : ""}`}
            style={{ display: "inline-flex", alignItems: "center", minHeight: 36, margin: "0 0 12px", padding: "0 14px", borderRadius: 10, background: "#F6F3F5", color: "#6E646A", fontSize: 13, fontWeight: 700 }}
          >
            {showCancelled ? `취소 ${cancelledCount}건 가리기` : `취소 ${cancelledCount}건 가려짐 · 보기`}
          </Link>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {filtered.length === 0 && <div style={{ fontSize: 13.5, color: "#8C8188", padding: "24px 4px" }}>조건에 맞는 예약이 없습니다.</div>}
          {filtered.map((it) => {
            const row = toRow(it);
            const card = CARD[it.status] ?? CARD["신규요청"];
            const isSelected = it.id === selectedId;
            const weddingPast = it.status !== "취소" && isWeddingPast(it.confirmDate, it.confirmTime);
            const rowParams = new URLSearchParams(listParams);
            rowParams.set("id", it.id);
            return (
              <Link
                key={it.id}
                href={`/reservations?${rowParams.toString()}`}
                aria-label={`${row.customer} 님 · ${row.status}${weddingPast ? " · 예식 종료" : ""}`}
                style={{
                  display: "flex", flexDirection: "column", gap: 8, padding: "16px 18px 16px 20px", borderRadius: 16,
                  background: isSelected ? "#F9EFF4" : card.bg,
                  // 왼쪽 상태 띠 + 테두리(선택 시 진하게)
                  boxShadow: `inset 4px 0 0 0 ${card.accent}, inset 0 0 0 1px ${isSelected ? "#C98AA6" : card.ring}`,
                  opacity: card.dim && !isSelected ? 0.55 : 1,
                }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 8px" }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, flex: "0 0 8px", borderRadius: "50%", background: card.accent }} />
                  <span style={{ flex: "1 1 auto", minWidth: 0, fontSize: 14.5, fontWeight: 700, wordBreak: "keep-all" }}>{row.customer} 님</span>
                  {row.side && (
                    <span style={{ flex: "0 0 auto", padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#FFFFFF", color: "#7A6F75", boxShadow: "inset 0 0 0 1px #E8E2E5" }}>{row.side}</span>
                  )}
                  {row.hasCustomerMemo && (
                    <span style={{ flex: "0 0 auto", padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#FFFFFF", color: "#A9647E", boxShadow: "inset 0 0 0 1px #E7C9D5" }}>메모</span>
                  )}
                  <span style={{ flex: "0 0 auto", padding: "3px 10px", borderRadius: 999, fontSize: 11.5, fontWeight: 800, background: row.badgeBg, color: row.badgeColor }}>{row.status === "신규요청" ? "신규요청 · 확정 필요" : row.status}</span>
                  {weddingPast && (
                    <span style={{ flex: "0 0 auto", padding: "3px 10px", borderRadius: 999, fontSize: 11.5, fontWeight: 800, background: "#5E575B", color: "#FFFFFF" }}>예식 종료</span>
                  )}
                </div>
                <div style={{ fontSize: 13, color: "#6E646A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{row.venueLine}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", fontSize: 12.5, color: "#8C8188" }}>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{row.dateLine}</span>
                  <span style={{ color: "#B0567E", fontWeight: 600 }}>{row.id}</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", fontSize: 12.5, color: "#8C8188" }}>
                  <span>
                    {row.staffLine}
                    {it.status !== "취소" && (() => {
                      const names = assignedBy.get(it.id) ?? [];
                      if (it.status !== "확정" && names.length === 0) return null; // 확정 전에는 배정 안내를 띄우지 않는다
                      const full = names.length >= it.confirmButlers;
                      return (
                        <span style={{ marginLeft: 8, fontWeight: 700, color: full ? "#2F7A4C" : names.length ? "#9A6516" : "#B03A3A" }}>
                          {full ? "배정 완료" : names.length ? `배정 ${names.length}/${it.confirmButlers}` : "배정 필요"}
                          {names.length > 0 && <span style={{ fontWeight: 500, color: "#8C8188" }}> · {names.join(", ")}</span>}
                        </span>
                      );
                    })()}
                  </span>
                  <span style={{ marginLeft: "auto", fontWeight: 700, color: "#413A3E", fontVariantNumeric: "tabular-nums", textDecoration: card.dim ? "line-through" : "none" }}>{row.amountLine}</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", fontSize: 12, color: "#A79BA1" }}>
                  <span>플랜 {row.planAmountLine}</span>
                  <span style={{ marginLeft: "auto" }}>{row.paymentTypeLine} · 결제 {row.paidAmountLine} · 현장 {row.onsiteAmountLine}</span>
                </div>
              </Link>
            );
          })}
        </div>
      </main>

      {selected && (
        <ReservationDetail
          key={selected.id}
          reservation={{ ...buildDetail(selected, await listCashReceipts(selected.id), await getReservationSource(selected.id), await guestbookSummary(selected.id), await getReservationEmail(selected.id)), review: await reviewSummary(selected.id), handover: await handoverSummary(selected) }}
          backHref={`/reservations?${listParams.toString()}`}
          className={explicitlyOpened ? undefined : "wb-detail-pane-closed"}
        />
      )}
    </div>
  );
}
