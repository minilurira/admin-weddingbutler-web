import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/errorLog";
import { encryptField, isEncrypted } from "@/lib/fieldCrypto";

// 암호화 도입 전에 평문으로 저장된 계좌번호·현금영수증 번호를 한 번에 암호화한다.
// 어드민을 열 때 뒤에서 인스턴스당 한 번 돈다. 키가 없으면 아무것도 하지 않는다.
let started: Promise<void> | null = null;

export function encryptLegacyFields(): Promise<void> {
  if (!process.env.FIELD_ENCRYPTION_KEY?.trim()) return Promise.resolve();
  if (!started) started = run().catch((e) => logError("[fieldCrypto] legacy encryption failed", e));
  return started;
}

async function run() {
  const butlers = await prisma.butler.findMany({ where: { accountNumber: { not: "" }, NOT: { accountNumber: { startsWith: "enc:" } } }, select: { id: true, accountNumber: true } });
  for (const b of butlers) {
    const enc = encryptField(b.accountNumber);
    if (isEncrypted(enc)) await prisma.butler.updateMany({ where: { id: b.id, accountNumber: b.accountNumber }, data: { accountNumber: enc } });
  }

  const [t] = await prisma.$queryRaw<{ t: string | null }[]>`SELECT to_regclass('"CashReceipt"')::text AS t`;
  if (!t?.t) return;
  const rows = await prisma.$queryRaw<{ id: string; identityNumber: string }[]>`SELECT "id", "identityNumber" FROM "CashReceipt" WHERE "identityNumber" <> '' AND "identityNumber" NOT LIKE 'enc:%'`;
  for (const r of rows) {
    const enc = encryptField(r.identityNumber);
    if (isEncrypted(enc)) await prisma.$executeRaw`UPDATE "CashReceipt" SET "identityNumber" = ${enc} WHERE "id" = ${r.id} AND "identityNumber" = ${r.identityNumber}`;
  }
}
