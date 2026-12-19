-- 고객 후기 사진 (최대 3장, JSON 배열)
ALTER TABLE "Review" ADD COLUMN IF NOT EXISTS "photos" TEXT NOT NULL DEFAULT '[]';
