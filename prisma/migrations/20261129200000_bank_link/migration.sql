-- 오픈뱅킹 계좌 연결과 실제 입출금 내역
CREATE TABLE IF NOT EXISTS "BankLink" (
    "id" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "userSeqNo" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "accounts" TEXT NOT NULL DEFAULT '[]',
    "fintechUseNum" TEXT NOT NULL DEFAULT '',
    "bankName" TEXT NOT NULL DEFAULT '',
    "accountMasked" TEXT NOT NULL DEFAULT '',
    "isTest" BOOLEAN NOT NULL DEFAULT false,
    "balance" INTEGER,
    "balanceAt" TIMESTAMP(3),
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BankLink_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "BankTxn" (
    "id" TEXT NOT NULL,
    "fintechUseNum" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "inout" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "afterBalance" INTEGER NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "tranType" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BankTxn_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BankTxn_date_idx" ON "BankTxn"("date");
