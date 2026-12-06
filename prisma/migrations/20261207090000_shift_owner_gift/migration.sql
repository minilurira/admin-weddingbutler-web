-- 오너가 본인 몫에서 스태프·매니저에게 떼주는 돈
ALTER TABLE "ButlerShift" ADD COLUMN IF NOT EXISTS "ownerGift" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ButlerShift" ADD COLUMN IF NOT EXISTS "ownerGiftFrom" TEXT NOT NULL DEFAULT '';
