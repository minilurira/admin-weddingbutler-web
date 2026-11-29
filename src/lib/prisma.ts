import { PrismaClient } from "@prisma/client";

// Prisma Postgres는 직접 연결 주소(db.prisma.io)의 동시 연결 수가 아주 적어서(마이그레이션·관리 도구용),
// 앱이 그 주소로 붙으면 배포가 몰리거나 서버가 여러 대 뜰 때 "too many connections"로 화면이 500이 된다.
// 그래서 같은 계정으로 풀링 주소(pooled.db.prisma.io, PgBouncer 트랜잭션 모드)에 붙는다.
// PgBouncer에서는 Prisma가 준비된 문(prepared statement)을 쓰면 안 되므로 pgbouncer=true를 붙인다.
// 다른 DB 주소(로컬 등)는 그대로 쓴다.
export function pooledDatabaseUrl(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  try {
    const url = new URL(raw);
    if (url.hostname !== "db.prisma.io") return raw;
    url.hostname = "pooled.db.prisma.io";
    url.searchParams.set("pgbouncer", "true");
    return url.toString();
  } catch {
    return raw;
  }
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const datasourceUrl = pooledDatabaseUrl(process.env.DATABASE_URL);

export const prisma = globalForPrisma.prisma ?? new PrismaClient(datasourceUrl ? { datasourceUrl } : undefined);

// 같은 서버 안에서는 클라이언트를 하나만 쓴다 (개발 중 새로고침·운영 모두)
globalForPrisma.prisma = prisma;
