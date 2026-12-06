-- QR 방명록 + 감사 인사 페이지. 어드민이 처음 쓸 때 src/lib/guestbook.ts 가 같은 문장을 실행하므로 직접 실행하지 않아도 된다.
CREATE TABLE IF NOT EXISTS "Guestbook" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "reservationId" TEXT NOT NULL UNIQUE REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "code" TEXT NOT NULL UNIQUE,
  "setupToken" TEXT NOT NULL UNIQUE,
  "photos" TEXT NOT NULL DEFAULT '[]',
  "message" TEXT NOT NULL DEFAULT '',
  "groomName" TEXT NOT NULL DEFAULT '',
  "brideName" TEXT NOT NULL DEFAULT '',
  "setupNoticeAt" TIMESTAMP(3),
  "thanksSentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS "GuestbookEntry" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "guestbookId" TEXT NOT NULL REFERENCES "Guestbook"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "token" TEXT NOT NULL UNIQUE,
  "side" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL DEFAULT '',
  "message" TEXT NOT NULL DEFAULT '',
  "privacyConsentAt" TIMESTAMP(3),
  "marketingConsentAt" TIMESTAMP(3),
  "consentVersion" TEXT NOT NULL DEFAULT '',
  "ipHash" TEXT NOT NULL DEFAULT '',
  "thanksStatus" TEXT NOT NULL DEFAULT '',
  "thanksAt" TIMESTAMP(3),
  "phoneDeletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "GuestbookEntry_guestbookId_createdAt_idx" ON "GuestbookEntry"("guestbookId", "createdAt");
