import { z } from "zod";
import { writeAudit } from "@/server/audit";
import { withScope } from "@/server/db";
import { conflict, forbidden, invalid, notFound } from "@/server/errors";
import { isValidTimeZone } from "@/server/time";
import { slugify } from "@/lib/registration";
import type { Actor } from "@/server/actor";
import { assertSocietyCapacity } from "@/domain/plans";

const institutionInput = z.object({
  name: z.string().trim().min(3).max(120),
  slug: z.string().trim().min(3).max(48).regex(/^[a-z0-9-]+$/),
  timezone: z.string().default("Asia/Karachi"),
});

export async function createInstitution(actor: Actor, raw: unknown, requestId: string) {
  if (!actor.platformAdmin) throw forbidden();
  const input = institutionInput.parse(raw);
  if (!isValidTimeZone(input.timezone)) throw invalid("Choose a valid IANA timezone.");
  return withScope({ userId: actor.userId, platformAdmin: true }, async (tx) => {
    const exists = await tx.institution.findUnique({ where: { slug: input.slug } });
    if (exists) throw conflict("That workspace slug is already in use.");
    const free = await tx.plan.findUnique({ where: { code: "FREE" } });
    if (!free) throw invalid("Plans have not been seeded.");
    const institution = await tx.institution.create({
      data: { name: input.name, slug: input.slug, timezone: input.timezone },
    });
    await tx.$executeRaw`SELECT set_config('app.institution_id', ${institution.id}, true)`;
    const start = new Date();
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);
    await tx.subscription.create({
      data: {
        institutionId: institution.id,
        planId: free.id,
        currentPeriodStart: start,
        currentPeriodEnd: end,
      },
    });
    await writeAudit(tx, {
      institutionId: institution.id,
      actorUserId: actor.userId,
      action: "institution.create",
      resourceType: "Institution",
      resourceId: institution.id,
      requestId,
      details: { slug: institution.slug },
    });
    return institution;
  });
}

export async function setInstitutionStatus(
  actor: Actor,
  institutionId: string,
  status: "ACTIVE" | "SUSPENDED" | "ARCHIVED",
  requestId: string,
) {
  if (!actor.platformAdmin) throw forbidden();
  return withScope({ userId: actor.userId, institutionId, platformAdmin: true }, async (tx) => {
    const institution = await tx.institution.update({ where: { id: institutionId }, data: { status } });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: `institution.${status.toLowerCase()}`,
      resourceType: "Institution",
      resourceId: institutionId,
      requestId,
    });
    return institution;
  });
}

export async function updateInstitutionProfile(
  actor: Actor,
  institutionId: string,
  raw: unknown,
  requestId: string,
) {
  const input = z
    .object({
      name: z.string().trim().min(3).max(120),
      timezone: z.string(),
    })
    .parse(raw);
  if (!isValidTimeZone(input.timezone)) throw invalid("Choose a valid IANA timezone.");
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const membership = await tx.institutionMembership.findFirst({
      where: { institutionId, userId: actor.userId, status: "ACTIVE", role: "INSTITUTION_ADMIN" },
    });
    if (!membership) throw notFound();
    const institution = await tx.institution.update({
      where: { id: institutionId },
      data: { name: input.name, timezone: input.timezone },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "institution.update",
      resourceType: "Institution",
      resourceId: institutionId,
      requestId,
    });
    return institution;
  });
}

export async function removeInstitutionAdmin(
  actor: Actor,
  institutionId: string,
  userId: string,
  requestId: string,
) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const actorMembership = await tx.institutionMembership.findFirst({
      where: { institutionId, userId: actor.userId, status: "ACTIVE", role: "INSTITUTION_ADMIN" },
    });
    if (!actorMembership) throw notFound();
    const admins = await tx.institutionMembership.count({
      where: { institutionId, status: "ACTIVE", role: "INSTITUTION_ADMIN" },
    });
    if (admins <= 1) throw conflict("The last active institution administrator cannot be removed.");
    const membership = await tx.institutionMembership.update({
      where: { institutionId_userId: { institutionId, userId } },
      data: { status: "INACTIVE" },
    });
    await tx.session.deleteMany({ where: { userId } });
    await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "admin.remove",
      resourceType: "InstitutionMembership",
      resourceId: membership.id,
      requestId,
    });
    return membership;
  });
}

export async function createSociety(actor: Actor, institutionId: string, raw: unknown, requestId: string) {
  const input = z
    .object({
      name: z.string().trim().min(2).max(120),
      slug: z.string().trim().optional(),
      description: z.string().trim().max(500).optional(),
    })
    .parse(raw);
  const slug = slugify(input.slug || input.name);
  if (!slug) throw invalid("Enter a society name that can form a URL slug.");
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const admin = await tx.institutionMembership.findFirst({
      where: { institutionId, userId: actor.userId, status: "ACTIVE", role: "INSTITUTION_ADMIN" },
      include: { institution: true },
    });
    if (!admin) throw notFound();
    if (admin.institution.status !== "ACTIVE") throw forbidden("This workspace is suspended or archived.");
    await assertSocietyCapacity(tx, institutionId);
    const society = await tx.society.create({
      data: {
        institutionId,
        name: input.name,
        slug,
        description: input.description ?? "",
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "society.create",
      resourceType: "Society",
      resourceId: society.id,
      requestId,
      details: { slug },
    });
    return society;
  });
}

export async function archiveSociety(actor: Actor, institutionId: string, societyId: string, requestId: string) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const admin = await tx.institutionMembership.findFirst({
      where: { institutionId, userId: actor.userId, status: "ACTIVE", role: "INSTITUTION_ADMIN" },
    });
    if (!admin) throw notFound();
    const society = await tx.society.update({
      where: { id: societyId },
      data: { status: "ARCHIVED" },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "society.archive",
      resourceType: "Society",
      resourceId: societyId,
      requestId,
    });
    return society;
  });
}

export async function assignCoordinator(
  actor: Actor,
  institutionId: string,
  societyId: string,
  email: string,
  requestId: string,
) {
  const normalized = email.trim().toLowerCase();
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const admin = await tx.institutionMembership.findFirst({
      where: { institutionId, userId: actor.userId, status: "ACTIVE", role: "INSTITUTION_ADMIN" },
    });
    if (!admin) throw notFound();
    const user = await tx.user.findUnique({ where: { email: normalized } });
    if (!user) throw invalid("That coordinator must already have a verified AttendFlow account, or accept an invitation first.");
    const assignment = await tx.societyAssignment.upsert({
      where: { societyId_userId: { societyId, userId: user.id } },
      update: { status: "ACTIVE" },
      create: { institutionId, societyId, userId: user.id },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "coordinator.assign",
      resourceType: "SocietyAssignment",
      resourceId: assignment.id,
      requestId,
      details: { societyId },
    });
    return assignment;
  });
}

export async function removeCoordinator(
  actor: Actor,
  institutionId: string,
  societyId: string,
  userId: string,
  requestId: string,
) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const admin = await tx.institutionMembership.findFirst({
      where: { institutionId, userId: actor.userId, status: "ACTIVE", role: "INSTITUTION_ADMIN" },
    });
    if (!admin) throw notFound();
    const assignment = await tx.societyAssignment.update({
      where: { societyId_userId: { societyId, userId } },
      data: { status: "INACTIVE" },
    });
    await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
    await tx.session.deleteMany({ where: { userId } });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "coordinator.remove",
      resourceType: "SocietyAssignment",
      resourceId: assignment.id,
      requestId,
    });
    return assignment;
  });
}

export async function protectLastAdmin(txInstitutionId: string, userId: string) {
  return withScope({ institutionId: txInstitutionId, userId }, async (tx) => {
    const admins = await tx.institutionMembership.count({
      where: { institutionId: txInstitutionId, status: "ACTIVE", role: "INSTITUTION_ADMIN" },
    });
    if (admins <= 1) throw conflict("The last active institution administrator cannot be removed.");
  });
}
