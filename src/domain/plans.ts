import type { Plan, PlanCode } from "@prisma/client";
import { prisma, type Tx } from "@/server/db";
import { conflict, forbidden } from "@/server/errors";
import { yearMonthInZone } from "@/server/time";

export const PLAN_SEED: Array<{
  code: PlanCode;
  name: string;
  monthlyPricePkr: number;
  maxActiveSocieties: number;
  maxEventsPerMonth: number;
  maxSubmissionsPerMonth: number;
  customTemplates: boolean;
  advancedAnalytics: boolean;
  multipleAdmins: boolean;
  customBranding: boolean;
  prioritySupport: boolean;
}> = [
  { code: "FREE", name: "Free", monthlyPricePkr: 0, maxActiveSocieties: 1, maxEventsPerMonth: 2, maxSubmissionsPerMonth: 100, customTemplates: false, advancedAnalytics: false, multipleAdmins: false, customBranding: false, prioritySupport: false },
  { code: "BASIC", name: "Basic", monthlyPricePkr: 1499, maxActiveSocieties: 1, maxEventsPerMonth: 10, maxSubmissionsPerMonth: 500, customTemplates: true, advancedAnalytics: false, multipleAdmins: false, customBranding: false, prioritySupport: false },
  { code: "PROFESSIONAL", name: "Professional", monthlyPricePkr: 3499, maxActiveSocieties: 5, maxEventsPerMonth: 50, maxSubmissionsPerMonth: 3000, customTemplates: true, advancedAnalytics: true, multipleAdmins: true, customBranding: false, prioritySupport: false },
  { code: "ENTERPRISE", name: "Enterprise", monthlyPricePkr: 9999, maxActiveSocieties: 25, maxEventsPerMonth: 200, maxSubmissionsPerMonth: 15000, customTemplates: true, advancedAnalytics: true, multipleAdmins: true, customBranding: true, prioritySupport: true },
];

export async function activePlan(tx: Tx, institutionId: string): Promise<Plan> {
  const subscription = await tx.subscription.findFirst({
    where: { institutionId, status: { in: ["ACTIVE", "GRACE"] } },
    include: { plan: true },
    orderBy: { createdAt: "desc" },
  });
  if (!subscription) throw forbidden("This institution has no active plan.");
  return subscription.plan;
}

export async function ensureUsagePeriod(tx: Tx, institutionId: string, timeZone: string, at = new Date()) {
  const yearMonth = yearMonthInZone(at, timeZone);
  return tx.usagePeriod.upsert({
    where: { institutionId_yearMonth: { institutionId, yearMonth } },
    update: {},
    create: { institutionId, yearMonth },
  });
}

export async function consumeEventPublication(tx: Tx, institutionId: string, timeZone: string, eventId: string) {
  const plan = await activePlan(tx, institutionId);
  const period = await ensureUsagePeriod(tx, institutionId, timeZone);
  const already = await tx.usageLedger.findUnique({
    where: { institutionId_kind_resourceId: { institutionId, kind: "EVENT_PUBLISH", resourceId: eventId } },
  });
  if (already) return period;
  const updated = await tx.usagePeriod.updateMany({
    where: { id: period.id, eventsPublished: { lt: plan.maxEventsPerMonth } },
    data: { eventsPublished: { increment: 1 } },
  });
  if (updated.count !== 1) {
    throw conflict(`This plan allows ${plan.maxEventsPerMonth} first publications this month.`);
  }
  await tx.usageLedger.create({
    data: { institutionId, yearMonth: period.yearMonth, kind: "EVENT_PUBLISH", resourceId: eventId },
  });
  return tx.usagePeriod.findUniqueOrThrow({ where: { id: period.id } });
}

export async function consumeSubmission(tx: Tx, institutionId: string, timeZone: string, attendanceKey: string) {
  const plan = await activePlan(tx, institutionId);
  const period = await ensureUsagePeriod(tx, institutionId, timeZone);
  const already = await tx.usageLedger.findUnique({
    where: { institutionId_kind_resourceId: { institutionId, kind: "SUBMISSION", resourceId: attendanceKey } },
  });
  if (already) return period;
  const updated = await tx.usagePeriod.updateMany({
    where: { id: period.id, submissionsAccepted: { lt: plan.maxSubmissionsPerMonth } },
    data: { submissionsAccepted: { increment: 1 } },
  });
  if (updated.count !== 1) {
    throw conflict(`This plan allows ${plan.maxSubmissionsPerMonth} accepted submissions this month.`);
  }
  await tx.usageLedger.create({
    data: { institutionId, yearMonth: period.yearMonth, kind: "SUBMISSION", resourceId: attendanceKey },
  });
  await maybeAlertQuota(tx, institutionId, timeZone);
  return tx.usagePeriod.findUniqueOrThrow({ where: { id: period.id } });
}

export async function assertSocietyCapacity(tx: Tx, institutionId: string) {
  const plan = await activePlan(tx, institutionId);
  const count = await tx.society.count({ where: { institutionId, status: "ACTIVE" } });
  if (count >= plan.maxActiveSocieties) {
    throw conflict(`This plan allows ${plan.maxActiveSocieties} active ${plan.maxActiveSocieties === 1 ? "society" : "societies"}.`);
  }
}

export async function listPlans() {
  return prisma.plan.findMany({ orderBy: { monthlyPricePkr: "asc" } });
}

export async function assignPlan(
  actorUserId: string,
  institutionId: string,
  planCode: PlanCode,
  requestId: string,
  platformAdmin: boolean,
) {
  if (!platformAdmin) throw forbidden("Only a platform administrator can assign a plan directly.");
  return withScopePlan(actorUserId, institutionId, planCode, requestId, true);
}

export async function changeInstitutionPlan(
  actorUserId: string,
  institutionId: string,
  planCode: PlanCode,
  requestId: string,
  mode: "upgrade" | "downgrade",
) {
  return withScopePlan(actorUserId, institutionId, planCode, requestId, false, mode);
}

async function withScopePlan(
  actorUserId: string,
  institutionId: string,
  planCode: PlanCode,
  requestId: string,
  platformAdmin: boolean,
  mode?: "upgrade" | "downgrade",
) {
  const { withScope } = await import("@/server/db");
  const { writeAudit } = await import("@/server/audit");
  return withScope({ userId: actorUserId, institutionId, platformAdmin }, async (tx) => {
    if (!platformAdmin) {
      const admin = await tx.institutionMembership.findFirst({
        where: { institutionId, userId: actorUserId, role: "INSTITUTION_ADMIN", status: "ACTIVE" },
      });
      if (!admin) throw forbidden();
    }
    const plan = await tx.plan.findUnique({ where: { code: planCode } });
    const current = await tx.subscription.findFirst({
      where: { institutionId, status: { in: ["ACTIVE", "GRACE"] } },
      include: { plan: true },
      orderBy: { createdAt: "desc" },
    });
    if (!plan || !current) throw conflict("The institution plan could not be loaded.");
    if (mode === "upgrade" && plan.monthlyPricePkr < current.plan.monthlyPricePkr) {
      throw conflict("Choose a higher plan to upgrade.");
    }
    if (mode === "downgrade" && plan.monthlyPricePkr > current.plan.monthlyPricePkr) {
      throw conflict("Choose a lower plan to schedule a downgrade.");
    }
    if (mode === "downgrade") {
      const updated = await tx.subscription.update({
        where: { id: current.id },
        data: { scheduledPlanId: plan.id },
      });
      await writeAudit(tx, {
        institutionId,
        actorUserId,
        action: "plan.downgrade.schedule",
        resourceType: "Subscription",
        resourceId: current.id,
        requestId,
        details: { planCode },
      });
      return updated;
    }
    const updated = await tx.subscription.update({
      where: { id: current.id },
      data: { planId: plan.id, scheduledPlanId: null },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId,
      action: mode === "upgrade" ? "plan.upgrade" : "plan.assign",
      resourceType: "Subscription",
      resourceId: current.id,
      requestId,
      details: { planCode },
    });
    return updated;
  });
}

export async function maybeAlertQuota(tx: Tx, institutionId: string, timeZone: string) {
  const plan = await activePlan(tx, institutionId);
  const period = await ensureUsagePeriod(tx, institutionId, timeZone);
  const ratio = period.submissionsAccepted / plan.maxSubmissionsPerMonth;
  if (ratio < 0.8) return;
  const admins = await tx.institutionMembership.findMany({
    where: { institutionId, status: "ACTIVE" },
    include: { user: true },
  });
  for (const admin of admins) {
    await tx.notificationOutbox.upsert({
      where: { idempotencyKey: `quota:${institutionId}:${period.yearMonth}:${admin.user.email}` },
      update: {},
      create: {
        institutionId,
        toEmail: admin.user.email,
        templateKey: "quota",
        payloadJson: { used: period.submissionsAccepted, limit: plan.maxSubmissionsPerMonth, yearMonth: period.yearMonth },
        idempotencyKey: `quota:${institutionId}:${period.yearMonth}:${admin.user.email}`,
      },
    });
  }
}
