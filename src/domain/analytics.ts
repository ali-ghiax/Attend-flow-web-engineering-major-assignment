import { withScope } from "@/server/db";
import { notFound } from "@/server/errors";
import type { Actor } from "@/server/actor";
import { organiserScope, societyFilter } from "@/server/policy";

export async function institutionDashboard(actor: Actor, institutionId: string) {
  const scope = await organiserScope(actor, institutionId);
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const societyWhere = { institutionId, status: "ACTIVE" as const, id: societyFilter(scope) as never };
    const eventWhere = { institutionId, societyId: societyFilter(scope) as never };
    const attendanceWhere = {
      institutionId,
      event: { societyId: societyFilter(scope) as never },
    };
    const societies = await tx.society.count({ where: societyWhere });
    const events = await tx.event.findMany({ where: eventWhere, select: { id: true, status: true, opensAt: true, closesAt: true } });
    const pending = await tx.attendanceRecord.count({ where: { ...attendanceWhere, status: "PENDING" } });
    const approved = await tx.attendanceRecord.count({ where: { ...attendanceWhere, status: "APPROVED" } });
    const rejected = await tx.attendanceRecord.count({ where: { ...attendanceWhere, status: "REJECTED" } });
    const eligible = await tx.societyMembership.count({
      where: { institutionId, status: "ACTIVE", societyId: societyFilter(scope) as never },
    });
    return { societies, events: events.length, pending, approved, rejected, eligible, scope };
  });
}

export async function participationRate(actor: Actor, institutionId: string, eventId: string) {
  const scope = await organiserScope(actor, institutionId);
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const event = await tx.event.findFirst({ where: { id: eventId, institutionId } });
    if (!event) throw notFound();
    if (scope.societyIds && !scope.societyIds.includes(event.societyId)) throw notFound();
    const snapshot = await tx.eventRosterSnapshot.count({ where: { eventId } });
    const approved = await tx.attendanceRecord.findMany({
      where: { eventId, status: "APPROVED" },
      distinct: ["studentProfileId"],
      select: { studentProfileId: true },
    });
    return {
      approvedDistinct: approved.length,
      snapshotSize: snapshot,
      rate: snapshot === 0 ? null : approved.length / snapshot,
      note: "Participation uses distinct approved students divided by the roster snapshot captured at publication. Later roster changes do not rewrite that snapshot.",
    };
  });
}
