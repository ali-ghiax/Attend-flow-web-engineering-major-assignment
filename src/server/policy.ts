import { withScope, type Tx } from "@/server/db";
import { forbidden, notFound } from "@/server/errors";
import type { Actor } from "@/server/actor";

export type OrganiserScope = {
  kind: "admin" | "coordinator";
  societyIds: string[] | null;
};

export async function loadWorkspaces(actor: Actor) {
  return withScope({ userId: actor.userId, platformAdmin: actor.platformAdmin }, async (tx) => {
    const memberships = await tx.institutionMembership.findMany({
      where: { userId: actor.userId, status: "ACTIVE" },
      include: { institution: true },
    });
    const assignments = await tx.societyAssignment.findMany({
      where: { userId: actor.userId, status: "ACTIVE" },
      include: { society: { include: { institution: true } } },
    });
    const students = await tx.studentProfile.findMany({
      where: { userId: actor.userId },
      include: { institution: true, memberships: { include: { society: true } } },
    });
    return { memberships, assignments, students };
  });
}

export async function requireInstitutionAdmin(actor: Actor, institutionId: string) {
  const membership = await withScope({ userId: actor.userId, institutionId }, (tx) =>
    tx.institutionMembership.findFirst({
      where: { institutionId, userId: actor.userId, role: "INSTITUTION_ADMIN", status: "ACTIVE" },
      include: { institution: true },
    }),
  );
  if (!membership) throw notFound();
  if (membership.institution.status !== "ACTIVE") {
    throw forbidden("This workspace is not active. Historical records remain available to authorised administrators.");
  }
  return membership;
}

export async function requireInstitutionReadable(actor: Actor, institutionId: string) {
  const membership = await withScope({ userId: actor.userId, institutionId }, (tx) =>
    tx.institutionMembership.findFirst({
      where: { institutionId, userId: actor.userId, status: "ACTIVE" },
      include: { institution: true },
    }),
  );
  if (membership) return membership;
  throw notFound();
}

export async function requireCoordinator(actor: Actor, institutionId: string, societyId: string) {
  const assignment = await withScope({ userId: actor.userId, institutionId }, (tx) =>
    tx.societyAssignment.findFirst({
      where: { institutionId, societyId, userId: actor.userId, status: "ACTIVE" },
      include: { society: { include: { institution: true } } },
    }),
  );
  if (!assignment) throw notFound();
  if (assignment.society.status !== "ACTIVE") throw forbidden("This society is archived. New activity is blocked.");
  if (assignment.society.institution.status !== "ACTIVE") throw forbidden("This workspace is not active.");
  return assignment;
}

export async function requireSocietyAccess(actor: Actor, institutionId: string, societyId: string) {
  try {
    await requireInstitutionAdmin(actor, institutionId);
    return { kind: "admin" as const };
  } catch (error) {
    if (error instanceof Error && "status" in error && (error as { status: number }).status === 403) throw error;
    await requireCoordinator(actor, institutionId, societyId);
    return { kind: "coordinator" as const };
  }
}

export async function organiserScope(actor: Actor, institutionId: string): Promise<OrganiserScope> {
  const admin = await withScope({ userId: actor.userId, institutionId }, (tx) =>
    tx.institutionMembership.findFirst({
      where: { institutionId, userId: actor.userId, role: "INSTITUTION_ADMIN", status: "ACTIVE" },
    }),
  );
  if (admin) return { kind: "admin", societyIds: null };
  const assignments = await withScope({ userId: actor.userId, institutionId }, (tx) =>
    tx.societyAssignment.findMany({
      where: { institutionId, userId: actor.userId, status: "ACTIVE" },
    }),
  );
  if (assignments.length === 0) throw notFound();
  return { kind: "coordinator", societyIds: assignments.map((item) => item.societyId) };
}

export function societyFilter(scope: OrganiserScope, societyId?: string) {
  if (scope.societyIds === null) return societyId || undefined;
  if (societyId && !scope.societyIds.includes(societyId)) throw notFound();
  return societyId || { in: scope.societyIds };
}

export async function institutionBySlug(actor: Actor, slug: string) {
  const workspaces = await loadWorkspaces(actor);
  const found =
    workspaces.memberships.find((item) => item.institution.slug === slug)?.institution ??
    workspaces.assignments.find((item) => item.society.institution.slug === slug)?.society.institution;
  if (!found) throw notFound();
  return found;
}

export type { Tx };
