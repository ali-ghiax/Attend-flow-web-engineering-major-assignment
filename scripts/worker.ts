import "dotenv/config";
import { migratorClient } from "../src/server/db";
import { runExportJob } from "../src/domain/exports";
import { sendMail } from "../src/server/mail";

const prisma = migratorClient();

async function tick() {
  const jobs = await prisma.$queryRaw<Array<{ id: string; institutionId: string }>>`
    SELECT id, "institutionId" FROM "ExportJob" WHERE status = 'QUEUED' ORDER BY "createdAt" ASC LIMIT 5
  `.catch(() => []);
  for (const job of jobs) {
    try {
      await runExportJob(job.id, job.institutionId);
    } catch (error) {
      await prisma.exportJob.update({
        where: { id: job.id },
        data: { status: "FAILED", errorMessage: error instanceof Error ? error.message : "Export failed", finishedAt: new Date() },
      }).catch(() => undefined);
    }
  }

  const due = await prisma.subscription.findMany({
    where: { scheduledPlanId: { not: null }, currentPeriodEnd: { lte: new Date() } },
  }).catch(() => []);
  for (const subscription of due) {
    if (!subscription.scheduledPlanId) continue;
    await prisma.subscription.update({
      where: { id: subscription.id },
      data: { planId: subscription.scheduledPlanId, scheduledPlanId: null },
    }).catch(() => undefined);
  }

  const pending = await prisma.notificationOutbox.findMany({
    where: { status: "PENDING", attempts: { lt: 5 } },
    take: 10,
    orderBy: { createdAt: "asc" },
  }).catch(() => []);
  for (const item of pending) {
    try {
      await sendMail({
        to: item.toEmail,
        subject: `AttendFlow: ${item.templateKey}`,
        text: JSON.stringify(item.payloadJson),
      });
      await prisma.notificationOutbox.update({
        where: { id: item.id },
        data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 } },
      });
    } catch (error) {
      await prisma.notificationOutbox.update({
        where: { id: item.id },
        data: {
          attempts: { increment: 1 },
          status: item.attempts + 1 >= 5 ? "DEAD" : "FAILED",
          lastError: error instanceof Error ? error.message : "send failed",
        },
      });
    }
  }
}

async function main() {
  const interval = Number(process.env.WORKER_POLL_MS ?? 1500);
  console.log("AttendFlow worker started");
  for (;;) {
    await tick();
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
