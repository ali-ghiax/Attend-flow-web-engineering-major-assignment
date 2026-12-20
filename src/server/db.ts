import { PrismaClient, Prisma } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; migrator?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasources: { db: { url: process.env.DATABASE_URL } },
  });

export function migratorClient(): PrismaClient {
  const url = process.env.MIGRATE_DATABASE_URL;
  if (!url) throw new Error("MIGRATE_DATABASE_URL is required for privileged maintenance.");
  if (!globalForPrisma.migrator) {
    globalForPrisma.migrator = new PrismaClient({ datasources: { db: { url } } });
  }
  return globalForPrisma.migrator;
}

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export type Tx = Prisma.TransactionClient;

export type Scope = {
  userId?: string | null;
  institutionId?: string | null;
  platformAdmin?: boolean;
};

export async function withScope<T>(scope: Scope, work: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id', ${scope.userId ?? ""}, true)`;
      await tx.$executeRaw`SELECT set_config('app.institution_id', ${scope.institutionId ?? ""}, true)`;
      await tx.$executeRaw`SELECT set_config('app.platform_admin', ${scope.platformAdmin ? "on" : "off"}, true)`;
      return work(tx);
    },
    { maxWait: 5000, timeout: 20000 },
  );
}

export async function withSerializable<T>(scope: Scope, work: (tx: Tx) => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.user_id', ${scope.userId ?? ""}, true)`;
          await tx.$executeRaw`SELECT set_config('app.institution_id', ${scope.institutionId ?? ""}, true)`;
          await tx.$executeRaw`SELECT set_config('app.platform_admin', ${scope.platformAdmin ? "on" : "off"}, true)`;
          return work(tx);
        },
        { isolationLevel: "Serializable", maxWait: 5000, timeout: 20000 },
      );
    } catch (error) {
      lastError = error;
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
      if (code !== "P2034" && code !== "40001") throw error;
    }
  }
  throw lastError;
}
