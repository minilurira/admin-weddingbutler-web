import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { autoDisplayName, autoTag, ensureReviewTables, reviewPhotoItems } from "@/lib/reviews";
import ReviewList, { type ReviewRowData } from "@/components/ReviewList";

export const dynamic = "force-dynamic";

type Tab = "todo" | "published" | "all";
const TABS: { key: Tab; label: string }[] = [
  { key: "todo", label: "올리기 전" },
  { key: "published", label: "홈페이지에 올림" },
  { key: "all", label: "전체" },
];

function stamp(d: Date) {
  const k = new Date(d.getTime() + 9 * 3600 * 1000);
  return `${k.getUTCMonth() + 1}.${k.getUTCDate()} ${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")} 작성`;
}

// 고객 후기 (2026-12-19): 신랑신부가 축의 기록 주소의 "후기" 메뉴에서 쓴 후기. 소개에 동의한 후기만 홈페이지 메인 후기 영역에 올릴 수 있다.
export default async function ReviewsPage({ searchParams }: { searchParams: { tab?: string } }) {
  const tab: Tab = TABS.some((t) => t.key === searchParams.tab) ? (searchParams.tab as Tab) : "todo";
  await ensureReviewTables();
  const reviews = await prisma.review.findMany({
    where: tab === "todo" ? { publishedAt: null } : tab === "published" ? { publishedAt: { not: null } } : {},
    orderBy: tab === "published" ? { publishedAt: "desc" } : { updatedAt: "desc" },
    take: 200,
    include: { reservation: { select: { couple: true, customer: true, confirmPlan: true, travelRegion: true, confirmVenue: true, venueLabel: true, confirmDate: true } } },
  });
  const rows: ReviewRowData[] = reviews.map((rv) => ({
    id: rv.id,
    reservationId: rv.reservationId,
    couple: rv.reservation.couple || rv.reservation.customer,
    plan: rv.reservation.confirmPlan,
    venue: rv.reservation.confirmVenue || rv.reservation.venueLabel,
    date: rv.reservation.confirmDate,
    rating: rv.rating,
    side: rv.side,
    body: rv.body,
    consent: Boolean(rv.consentAt),
    published: Boolean(rv.publishedAt),
    displayName: rv.displayName,
    tag: rv.tag,
    autoName: autoDisplayName(rv.reservation, rv.side),
    autoTag: autoTag(rv.reservation),
    updatedAt: stamp(rv.updatedAt),
    photos: reviewPhotoItems(rv.photos).map((p) => p.url),
  }));
  const avg = reviews.length ? (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1) : null;

  return (
    <main style={{ flex: 1, minWidth: 0, padding: "4px clamp(16px, 4vw, 28px) 48px" }}>
      <h1 style={{ margin: "0 0 6px", fontSize: 27, fontWeight: 800, letterSpacing: "-0.7px" }}>고객 후기</h1>
      <p style={{ margin: "0 0 16px", fontSize: 13, color: "#8C8188" }}>
        신랑신부가 축의 기록 화면의 후기 메뉴에서 쓴 후기예요. 홈페이지 소개에 동의한 후기만 [홈페이지에 올리기]로 메인 후기 영역에 올릴 수 있고, 올린 후기는 고객이 고칠 수 없어요.
      </p>

      <div style={{ display: "flex", gap: 4, padding: 4, marginBottom: 14, borderRadius: 14, background: "#F4F1F3", maxWidth: 420 }}>
        {TABS.map((t) => (
          <Link key={t.key} href={`/reviews${t.key === "todo" ? "" : `?tab=${t.key}`}`} style={{ flex: 1, height: 36, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13.5, fontWeight: tab === t.key ? 800 : 600, background: tab === t.key ? "#fff" : "transparent", color: tab === t.key ? "#B0567E" : "#7A6F75", boxShadow: tab === t.key ? "0 1px 3px rgba(60,30,45,0.12)" : "none" }}>
            {t.label}
          </Link>
        ))}
      </div>
      {avg && <div style={{ fontSize: 12.5, color: "#8C8188", marginBottom: 4 }}>{reviews.length}개 · 평균 별점 {avg}</div>}

      <ReviewList rows={rows} />
    </main>
  );
}
