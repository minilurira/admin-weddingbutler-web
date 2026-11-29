-- 손익관리 비용 증빙 파일 목록 (JSON)
ALTER TABLE "FinanceCost" ADD COLUMN IF NOT EXISTS "receipts" TEXT NOT NULL DEFAULT '[]';
