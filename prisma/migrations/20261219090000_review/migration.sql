-- 고객 후기 (축의 기록 주소의 "후기" 메뉴). src/lib/reviews.ts 의 ensureReviewTables()와 같은 문장
CREATE TABLE IF NOT EXISTS "Review" (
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
);
CREATE INDEX IF NOT EXISTS "Review_publishedAt_idx" ON "Review"("publishedAt");
