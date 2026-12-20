import { prisma } from "@/server/db";
import { throttled } from "@/server/errors";

export async function consumeRateLimit(key: string, limit: number, windowMs: number): Promise<void> {
  const now = new Date();
  const existing = await prisma.rateLimitBucket.findUnique({ where: { id: key } });
  if (!existing || now.getTime() - existing.windowStart.getTime() > windowMs) {
    await prisma.rateLimitBucket.upsert({
      where: { id: key },
      update: { count: 1, windowStart: now },
      create: { id: key, count: 1, windowStart: now },
    });
    return;
  }
  if (existing.count >= limit) throw throttled();
  await prisma.rateLimitBucket.update({
    where: { id: key },
    data: { count: { increment: 1 } },
  });
}
