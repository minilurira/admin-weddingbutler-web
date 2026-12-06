CREATE TABLE IF NOT EXISTS "GuestbookThanksOrder" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "guestbookId" TEXT NOT NULL REFERENCES "Guestbook"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "paymentId" TEXT NOT NULL UNIQUE,
  "entryIds" TEXT NOT NULL DEFAULT '[]',
  "count" INTEGER NOT NULL,
  "amount" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "paidAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "result" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "GuestbookThanksOrder_guestbookId_createdAt_idx" ON "GuestbookThanksOrder"("guestbookId", "createdAt");
