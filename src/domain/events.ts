import { z } from "zod";
import QRCode from "qrcode";
import { hashToken, randomToken } from "@/server/crypto";
import { prisma, withScope } from "@/server/db";
import { conflict, forbidden, invalid, notFound } from "@/server/errors";
import { writeAudit } from "@/server/audit";
import { collectionAccepts, deriveEventView, fromZonedLocal } from "@/server/time";
import type { Actor } from "@/server/actor";
import { requireSocietyAccess } from "@/server/policy";
import { consumeEventPublication } from "@/domain/plans";

const eventInput = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(2000).optional(),
  venue: z.string().trim().max(160).optional(),
  startsAt: z.string(),
  endsAt: z.string(),
  opensAt: z.string(),
  closesAt: z.string(),
  capacity: z.coerce.number().int().positive().optional().nullable(),
  formVersionId: z.string().optional().nullable(),
});

function parseDate(value: string, timeZone: string) {
  try {
    return fromZonedLocal(value, timeZone);
  } catch {
    throw invalid("Enter valid dates and times.");
  }
}

export async function createEvent(
  actor: Actor,
  institutionId: string,
  societyId: string,
  raw: unknown,
  requestId: string,
) {
  await requireSocietyAccess(actor, institutionId, societyId);
  const input = eventInput.parse(raw);
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const society = await tx.society.findFirst({ where: { id: societyId, institutionId }, include: { institution: true } });
    if (!society) throw notFound();
    if (society.status !== "ACTIVE" || society.institution.status !== "ACTIVE") {
      throw forbidden("New events are blocked while the workspace or society is inactive.");
    }
    const startsAt = parseDate(input.startsAt, society.institution.timezone);
    const endsAt = parseDate(input.endsAt, society.institution.timezone);
    const opensAt = parseDate(input.opensAt, society.institution.timezone);
    const closesAt = parseDate(input.closesAt, society.institution.timezone);
    if (!(startsAt < endsAt)) throw invalid("The event must end after it starts.");
    if (!(opensAt < closesAt)) throw invalid("The collection window must close after it opens.");
    let templateVersionId: string | null = null;
    if (input.formVersionId) {
      const form = await tx.formVersion.findFirst({
        where: { id: input.formVersionId, institutionId, status: "PUBLISHED" },
        include: { form: true },
      });
      if (!form) throw invalid("Choose a published form version.");
      templateVersionId = form.form.templateVersionId;
    }
    const event = await tx.event.create({
      data: {
        institutionId,
        societyId,
        title: input.title,
        description: input.description ?? "",
        venue: input.venue ?? "",
        timezone: society.institution.timezone,
        startsAt,
        endsAt,
        opensAt,
        closesAt,
        capacity: input.capacity ?? null,
        formVersionId: input.formVersionId ?? null,
        templateVersionId,
        createdById: actor.userId,
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "event.create",
      resourceType: "Event",
      resourceId: event.id,
      requestId,
    });
    return event;
  });
}

export async function updateEvent(
  actor: Actor,
  institutionId: string,
  eventId: string,
  raw: unknown,
  requestId: string,
) {
  const input = eventInput.parse(raw);
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const event = await tx.event.findFirst({ where: { id: eventId, institutionId }, include: { society: { include: { institution: true } } } });
    if (!event) throw notFound();
    await requireSocietyAccess(actor, institutionId, event.societyId);
    if (!["DRAFT", "PAUSED"].includes(event.status)) throw conflict("Only draft or paused events can be edited.");
    const startsAt = parseDate(input.startsAt, event.timezone);
    const endsAt = parseDate(input.endsAt, event.timezone);
    const opensAt = parseDate(input.opensAt, event.timezone);
    const closesAt = parseDate(input.closesAt, event.timezone);
    if (!(startsAt < endsAt)) throw invalid("The event must end after it starts.");
    if (!(opensAt < closesAt)) throw invalid("The collection window must close after it opens.");
    let templateVersionId = event.templateVersionId;
    if (input.formVersionId) {
      const form = await tx.formVersion.findFirst({
        where: { id: input.formVersionId, institutionId, status: "PUBLISHED" },
        include: { form: true },
      });
      if (!form) throw invalid("Choose a published form version.");
      templateVersionId = form.form.templateVersionId;
    }
    const updated = await tx.event.update({
      where: { id: eventId },
      data: {
        title: input.title,
        description: input.description ?? "",
        venue: input.venue ?? "",
        startsAt,
        endsAt,
        opensAt,
        closesAt,
        capacity: input.capacity ?? null,
        formVersionId: input.formVersionId ?? event.formVersionId,
        templateVersionId,
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "event.update",
      resourceType: "Event",
      resourceId: eventId,
      requestId,
    });
    return updated;
  });
}

export async function transitionEvent(
  actor: Actor,
  institutionId: string,
  eventId: string,
  action: "publish" | "pause" | "resume" | "close" | "cancel" | "archive",
  requestId: string,
) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const event = await tx.event.findFirst({
      where: { id: eventId, institutionId },
      include: { society: { include: { institution: true } }, formVersion: { include: { form: true } } },
    });
    if (!event) throw notFound();
    await requireSocietyAccess(actor, institutionId, event.societyId);
    let status = event.status;
    let token: string | null = null;
    if (action === "publish") {
      if (!event.formVersionId || event.formVersion?.status !== "PUBLISHED") {
        throw invalid("Publish a form version before publishing the event.");
      }
      if (!event.templateVersionId && event.formVersion.form.templateVersionId) {
        await tx.event.update({
          where: { id: eventId },
          data: { templateVersionId: event.formVersion.form.templateVersionId },
        });
      }
      if (!["DRAFT", "PAUSED"].includes(event.status) && event.status !== "PUBLISHED") {
        throw conflict("This event cannot be published from its current state.");
      }
      await consumeEventPublication(tx, institutionId, event.society.institution.timezone, event.id);
      status = "PUBLISHED";
      const existing = await tx.eventLink.findFirst({ where: { eventId, active: true } });
      if (!existing) {
        token = randomToken(24);
        await tx.eventLink.create({
          data: {
            institutionId,
            eventId,
            tokenHash: hashToken(token),
            tokenHint: token.slice(0, 6),
          },
        });
      }
      const members = await tx.societyMembership.findMany({
        where: { societyId: event.societyId, status: "ACTIVE" },
        include: { student: true },
      });
      for (const member of members) {
        await tx.eventRosterSnapshot.upsert({
          where: { eventId_studentProfileId: { eventId, studentProfileId: member.studentProfileId } },
          update: {},
          create: {
            institutionId,
            eventId,
            studentProfileId: member.studentProfileId,
            registrationNumber: member.student.registrationNumber,
          },
        });
      }
    } else if (action === "pause" && event.status === "PUBLISHED") status = "PAUSED";
    else if (action === "resume" && event.status === "PAUSED") status = "PUBLISHED";
    else if (action === "close" && ["PUBLISHED", "PAUSED"].includes(event.status)) status = "CLOSED";
    else if (action === "cancel" && !["ARCHIVED", "CANCELLED"].includes(event.status)) status = "CANCELLED";
    else if (action === "archive") status = "ARCHIVED";
    else throw conflict("That state change is not allowed.");

    const updated = await tx.event.update({
      where: { id: eventId },
      data: {
        status,
        publishedAt: action === "publish" ? event.publishedAt ?? new Date() : event.publishedAt,
        closedManually: action === "close" ? true : event.closedManually,
        usageCounted: action === "publish" ? true : event.usageCounted,
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: `event.${action}`,
      resourceType: "Event",
      resourceId: eventId,
      requestId,
    });
    return { event: updated, token };
  });
}

export async function rotateEventLink(actor: Actor, institutionId: string, eventId: string, requestId: string) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const event = await tx.event.findFirst({ where: { id: eventId, institutionId } });
    if (!event) throw notFound();
    await requireSocietyAccess(actor, institutionId, event.societyId);
    await tx.eventLink.updateMany({ where: { eventId, active: true }, data: { active: false, revokedAt: new Date() } });
    const token = randomToken(24);
    await tx.eventLink.create({
      data: { institutionId, eventId, tokenHash: hashToken(token), tokenHint: token.slice(0, 6) },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "event.link.rotate",
      resourceType: "Event",
      resourceId: eventId,
      requestId,
    });
    return token;
  });
}

export async function resolvePublicEvent(token: string) {
  const rows = await prisma.$queryRaw<Array<{ institution_id: string; event_id: string; link_active: boolean }>>`
    SELECT institution_id, event_id, link_active FROM attendflow_resolve_link(${hashToken(token)})
  `;
  const row = rows[0];
  if (!row || !row.link_active) throw notFound("This event link is invalid or has been rotated.");
  const event = await withScope({ institutionId: row.institution_id }, (tx) =>
    tx.event.findFirst({
      where: { id: row.event_id, institutionId: row.institution_id },
      include: { society: { include: { institution: true } }, formVersion: { include: { fields: { orderBy: { sortOrder: "asc" } } } } },
    }),
  );
  if (!event) throw notFound();
  return { event, institutionId: row.institution_id, view: deriveEventView(event) };
}

export function nextEventAction(status: string, view: string) {
  if (status === "DRAFT") return "Publish the event after a form is pinned.";
  if (status === "PAUSED") return "Resume collection or close the event.";
  if (view === "scheduled") return "Wait for the collection window, or pause the event.";
  if (view === "open") return "Share the current link and review incoming claims.";
  if (view === "expired" || status === "CLOSED") return "Review remaining claims and export approved rows.";
  if (status === "CANCELLED") return "This event is cancelled. Historical records remain available.";
  return "No further collection action is available.";
}

export async function eventQr(token: string, format: "png" | "svg") {
  const url = `${process.env.APP_URL}/attend/${token}`;
  if (format === "svg") return { body: await QRCode.toString(url, { type: "svg" }), contentType: "image/svg+xml" };
  const png = await QRCode.toBuffer(url, { type: "png", width: 512, margin: 2 });
  return { body: png, contentType: "image/png" };
}

export function assertCollectable(event: { status: string; opensAt: Date; closesAt: Date }) {
  const view = deriveEventView(event);
  if (view === "scheduled") throw forbidden("This event is not open yet.");
  if (view === "paused") throw forbidden("Collection is paused for this event.");
  if (view === "expired" || view === "closed") throw forbidden("This event is closed.");
  if (view === "cancelled" || view === "archived" || view === "draft") throw notFound();
  if (!collectionAccepts(event)) throw forbidden("This event is not accepting submissions.");
}

export async function duplicateEvent(actor: Actor, institutionId: string, eventId: string, requestId: string) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const event = await tx.event.findFirst({ where: { id: eventId, institutionId } });
    if (!event) throw notFound();
    await requireSocietyAccess(actor, institutionId, event.societyId);
    const copy = await tx.event.create({
      data: {
        institutionId,
        societyId: event.societyId,
        title: `${event.title} (copy)`,
        description: event.description,
        venue: event.venue,
        timezone: event.timezone,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        opensAt: event.opensAt,
        closesAt: event.closesAt,
        capacity: event.capacity,
        formVersionId: event.formVersionId,
        templateVersionId: event.templateVersionId,
        createdById: actor.userId,
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "event.duplicate",
      resourceType: "Event",
      resourceId: copy.id,
      requestId,
    });
    return copy;
  });
}
