import type { Reservation, Review } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { splitCouple } from "@/lib/guestbook";

// 고객 후기 (서버 전용). 신랑신부가 축의 기록 주소(report.weddingbutler.co.kr/<예약번호>)의 "후기" 메뉴에서 쓰고,
// 어드민 "후기" 메뉴에서 홈페이지 소개에 동의한 후기만 골라 홈페이지 메인 후기 영역에 올린다.

export const BODY_MIN = 10;
export const BODY_MAX = 1000;
export const NAME_MAX = 10;
export const TAG_MAX = 30;
/** 홈페이지 메인에 한 번에 내보내는 최대 개수 (최근에 올린 순) */
export const PUBLIC_LIMIT = 30;

const DDL = [
  `CREATE TABLE IF NOT EXISTS "Review" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "reservationId" TEXT NOT NULL UNIQUE REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "rating" INTEGER NOT NULL,
  "side" TEXT NOT NULL DEFAULT '',
  "body" TEXT NOT NULL,
  "consentAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "displayName" TEXT NOT NULL DEFAULT '',
  "tag" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE INDEX IF NOT EXISTS "Review_publishedAt_idx" ON "Review"("publishedAt")`,
];

let ready: Promise<void> | null = null;

/** Review 표가 없으면 만든다 (prisma/migrations/20261219090000_review 와 같은 문장) */
export function ensureReviewTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      for (const stmt of DDL) await prisma.$executeRawUnsafe(stmt);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

export type ReviewSide = "신랑" | "신부";

/** "김민준" → "김○○". 비면 "" */
export function maskName(full: string) {
  const t = full.trim();
  if (!t) return "";
  return `${t[0]}○○`;
}

type ResvForReview = Pick<Reservation, "couple" | "confirmPlan" | "travelRegion">;

/** 홈페이지에 보일 이름: 직접 고친 이름이 없으면 고른 쪽(신랑·신부)의 예약자 이름을 가린다 */
export function autoDisplayName(r: ResvForReview, side: string) {
  const [groom, bride] = splitCouple(r.couple);
  const name = maskName(side === "신부" ? bride || groom : groom || bride);
  return [name, side].filter(Boolean).join(" · ");
}

/** 홈페이지 꼬리표: 요금제 · 예식장 지역 */
export function autoTag(r: ResvForReview) {
  return [r.confirmPlan, r.travelRegion].filter(Boolean).join(" · ");
}

export function displayNameOf(rv: Pick<Review, "displayName" | "side">, r: ResvForReview) {
  return rv.displayName.trim() || autoDisplayName(r, rv.side);
}

export function tagOf(rv: Pick<Review, "tag">, r: ResvForReview) {
  return rv.tag.trim() || autoTag(r);
}

export function cleanBody(v: unknown) {
  return String(v ?? "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, BODY_MAX);
}

/** 고객 입력 검사. 문제가 있으면 안내 문구를 돌려준다 */
export function validateInput(body: Record<string, unknown>): { error: string } | { rating: number; side: ReviewSide; text: string; consent: boolean } {
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: "별점을 골라 주세요." };
  const side = body.side === "신부" ? "신부" : body.side === "신랑" ? "신랑" : null;
  if (!side) return { error: "신랑·신부 중 누가 쓰는지 골라 주세요." };
  const text = cleanBody(body.body);
  if (text.length < BODY_MIN) return { error: `후기를 ${BODY_MIN}자 이상 써 주세요.` };
  return { rating, side, text, consent: body.consent === true };
}

/** 고객 화면(축의 기록 "후기" 메뉴)에 보낼 내용 */
export function customerView(rv: Review | null, viewer: "customer" | "admin") {
  return {
    state: "ok" as const,
    review: rv
      ? { rating: rv.rating, side: rv.side, body: rv.body, consent: Boolean(rv.consentAt), published: Boolean(rv.publishedAt), updatedAt: rv.updatedAt.toISOString() }
      : null,
    // 관리자 미리보기는 보기만 한다. 홈페이지에 올린 뒤에는 고객도 고칠 수 없다
    editable: viewer === "customer" && !rv?.publishedAt,
    bodyMin: BODY_MIN,
    bodyMax: BODY_MAX,
  };
}

/** 홈페이지 메인 후기 영역에 내보낼 목록 (동의 + 어드민이 올린 것만, 최근에 올린 순) */
export async function publicReviews() {
  await ensureReviewTables();
  const rows = await prisma.review.findMany({
    where: { publishedAt: { not: null }, consentAt: { not: null }, reservation: { status: { not: "취소" } } },
    orderBy: { publishedAt: "desc" },
    take: PUBLIC_LIMIT,
    include: { reservation: { select: { couple: true, confirmPlan: true, travelRegion: true } } },
  });
  return rows.map((rv) => ({ quote: rv.body.replace(/\s*\n\s*/g, " "), who: displayNameOf(rv, rv.reservation), tag: tagOf(rv, rv.reservation), rating: rv.rating }));
}
