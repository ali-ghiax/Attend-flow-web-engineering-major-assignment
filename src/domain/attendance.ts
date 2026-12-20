import { randomToken, sha256 } from "@/server/crypto";
import { withScope, withSerializable } from "@/server/db";
import { conflict, forbidden, invalid, notFound } from "@/server/errors";
import { writeAudit } from "@/server/audit";
import type { Actor } from "@/server/actor";
import { requireSocietyAccess } from "@/server/policy";
import { resolvePublicEvent, assertCollectable } from "@/domain/events";
import { validateAnswers } from "@/domain/forms";
import { consumeSubmission } from "@/domain/plans";
import type { AttendanceStatus } from "@prisma/client";

export async function submitAttendance(input: {
  actor: Actor;
  token: string;
  formVersionId: string;
  answers: Record<string, unknown>;
  idempotencyKey: string;
  requestId: string;
  forgedStudentId?: string;
}) {
  if (input.forgedStudentId) throw forbidden("Student identity is taken from the signed-in account.");
  const resolved = await resolvePublicEvent(input.token);
  const { event, institutionId } = resolved;
  assertCollectable(event);
  if (event.formVersionId !== input.formVersionId) throw conflict("This form version is stale. Reload the page.");

  return withSerializable({ userId: input.actor.userId, institutionId }, async (tx) => {
    const requestHash = sha256(JSON.stringify({ answers: input.answers, formVersionId: input.formVersionId, eventId: event.id }));
    const existingKey = await tx.idempotencyRecord.findUnique({
      where: {
        institutionId_actorKey_key: {
          institutionId,
          actorKey: input.actor.userId,
          key: input.idempotencyKey,
        },
      },
    });
    if (existingKey) {
      if (existingKey.requestHash !== requestHash) throw conflict("This idempotency key was reused with different input.");
      return existingKey.responseJson as { receiptCode: string; attendanceId: string };
    }

    const student = await tx.studentProfile.findFirst({
      where: { institutionId, userId: input.actor.userId },
    });
    if (!student || student.status !== "ACTIVE") throw forbidden("Your student profile is not eligible.");
    const membership = await tx.societyMembership.findFirst({
      where: { societyId: event.societyId, studentProfileId: student.id },
    });
    if (!membership || membership.status !== "ACTIVE") throw forbidden("You are not an active member of this society.");

    const locked = await tx.event.findFirst({
      where: { id: event.id, institutionId },
      include: { formVersion: { include: { fields: true } }, society: { include: { institution: true } } },
    });
    if (!locked) throw notFound();
    assertCollectable(locked);
    if (locked.formVersionId !== input.formVersionId || !locked.formVersion) throw conflict("This form version is stale. Reload the page.");

    const duplicate = await tx.attendanceRecord.findUnique({
      where: {
        institutionId_eventId_studentProfileId: {
          institutionId,
          eventId: locked.id,
          studentProfileId: student.id,
        },
      },
      include: { receipt: true },
    });
    if (duplicate?.receipt) {
      throw conflict("You have already submitted attendance for this event.");
    }

    if (locked.capacity) {
      const count = await tx.attendanceRecord.count({ where: { eventId: locked.id } });
      if (count >= locked.capacity) throw conflict("This event has reached capacity.");
    }

    const verified = {
      registrationNumber: student.registrationNumber,
      fullName: student.fullName,
      department: student.department,
    };
    const cleaned = validateAnswers(locked.formVersion.fields, input.answers, verified);
    const submittedAt = new Date();
    const attendance = await tx.attendanceRecord.create({
      data: {
        institutionId,
        eventId: locked.id,
        studentProfileId: student.id,
        formVersionId: locked.formVersion.id,
        submittedAt,
        answersJson: cleaned,
        originalAnswersJson: cleaned,
      },
    });
    await consumeSubmission(tx, institutionId, locked.society.institution.timezone, attendance.id);
    const receipt = await tx.attendanceReceipt.create({
      data: {
        institutionId,
        attendanceId: attendance.id,
        receiptCode: `AF-${randomToken(6).toUpperCase()}`,
      },
    });
    const response = { receiptCode: receipt.receiptCode, attendanceId: attendance.id };
    await tx.idempotencyRecord.create({
      data: {
        institutionId,
        actorKey: input.actor.userId,
        key: input.idempotencyKey,
        requestHash,
        responseJson: response,
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: input.actor.userId,
      action: "attendance.submit",
      resourceType: "AttendanceRecord",
      resourceId: attendance.id,
      requestId: input.requestId,
    });
    await tx.notificationOutbox.create({
      data: {
        institutionId,
        toEmail: student.verifiedEmail,
        templateKey: "receipt",
        payloadJson: { receiptCode: receipt.receiptCode, eventTitle: locked.title },
        idempotencyKey: `receipt:${attendance.id}`,
      },
    });
    return response;
  });
}

export async function reviewAttendance(
  actor: Actor,
  institutionId: string,
  attendanceId: string,
  next: AttendanceStatus,
  reason: string | undefined,
  requestId: string,
) {
    if (next === "REJECTED" && !reason?.trim()) throw invalid("A rejection reason is required.");
    if (next === "PENDING" && reason !== "reopened") throw invalid("Use the reopen action to return a record to pending review.");
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const record = await tx.attendanceRecord.findFirst({
      where: { id: attendanceId, institutionId },
      include: { event: true },
    });
    if (!record) throw notFound();
    await requireSocietyAccess(actor, institutionId, record.event.societyId);
    const updated = await tx.attendanceRecord.update({
      where: { id: attendanceId },
      data: { status: next, reviewNote: reason ?? null, reviewedById: actor.userId, reviewedAt: new Date() },
    });
    await tx.reviewHistory.create({
      data: {
        institutionId,
        attendanceId,
        actorUserId: actor.userId,
        fromStatus: record.status,
        toStatus: next,
        reason: reason ?? null,
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: `attendance.${next.toLowerCase()}`,
      resourceType: "AttendanceRecord",
      resourceId: attendanceId,
      requestId,
    });
    return updated;
  });
}

export async function bulkReviewAttendance(
  actor: Actor,
  institutionId: string,
  attendanceIds: string[],
  next: AttendanceStatus,
  reason: string | undefined,
  confirmed: boolean,
  requestId: string,
) {
  if (!confirmed) throw invalid("Confirm the bulk review before applying it.");
  if (attendanceIds.length === 0) throw invalid("Select at least one submission.");
  if (attendanceIds.length > 100) throw invalid("Review at most 100 submissions at a time.");
  const results = [];
  for (const attendanceId of attendanceIds) {
    results.push(await reviewAttendance(actor, institutionId, attendanceId, next, reason, requestId));
  }
  return results;
}

export async function reopenReview(
  actor: Actor,
  institutionId: string,
  attendanceId: string,
  requestId: string,
) {
  return reviewAttendance(actor, institutionId, attendanceId, "PENDING", "reopened", requestId);
}

export async function correctAttendance(
  actor: Actor,
  institutionId: string,
  attendanceId: string,
  answers: Record<string, unknown>,
  requestId: string,
) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const record = await tx.attendanceRecord.findFirst({
      where: { id: attendanceId, institutionId },
      include: { event: true, formVersion: { include: { fields: true } }, student: true },
    });
    if (!record) throw notFound();
    await requireSocietyAccess(actor, institutionId, record.event.societyId);
    const cleaned = validateAnswers(record.formVersion.fields, answers, {
      registrationNumber: record.student.registrationNumber,
      fullName: record.student.fullName,
      department: record.student.department,
    });
    const updated = await tx.attendanceRecord.update({
      where: { id: attendanceId },
      data: { answersJson: cleaned },
    });
    await tx.reviewHistory.create({
      data: {
        institutionId,
        attendanceId,
        actorUserId: actor.userId,
        fromStatus: record.status,
        toStatus: record.status,
        reason: "correction",
        correctionJson: cleaned,
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "attendance.correct",
      resourceType: "AttendanceRecord",
      resourceId: attendanceId,
      requestId,
    });
    return updated;
  });
}
