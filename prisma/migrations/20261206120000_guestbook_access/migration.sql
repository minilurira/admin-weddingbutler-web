CREATE TABLE IF NOT EXISTS "GuestbookAccess" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "guestbookId" TEXT NOT NULL REFERENCES "Guestbook"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "codeHash" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "GuestbookAccess_guestbookId_createdAt_idx" ON "GuestbookAccess"("guestbookId", "createdAt");
