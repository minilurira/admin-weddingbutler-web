-- 축의금 인계받을 분 (src/lib/guestbook.ts ensureGuestbookTables()도 같은 문장을 실행한다)
ALTER TABLE "Guestbook" ADD COLUMN IF NOT EXISTS "handover" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Guestbook" ADD COLUMN IF NOT EXISTS "handoverAt" TIMESTAMP(3);
