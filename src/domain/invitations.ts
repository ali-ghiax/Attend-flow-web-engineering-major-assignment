import { hashToken, randomToken } from "@/server/crypto";
import { prisma, withScope } from "@/server/db";
import { conflict, invalid, notFound } from "@/server/errors";
import { sendMail } from "@/server/mail";
import { writeAudit } from "@/server/audit";
import type { Actor } from "@/server/actor";
import type { InvitationKind } from "@prisma/client";

export async function createInvitation(
  actor: Actor,
  input: {
    institutionId: string;
    societyId?: string;
    email: string;
    kind: InvitationKind;
    studentProfileId?: string;
  },
  requestId: string,
) {
  const token = randomToken();
  const invitation = await withScope({ userId: actor.userId, institutionId: input.institutionId }, async (tx) => {
    const created = await tx.invitation.create({
      data: {
        institutionId: input.institutionId,
        societyId: input.societyId,
        email: input.email.trim().toLowerCase(),
        kind: input.kind,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        invitedById: actor.userId,
        studentProfileId: input.studentProfileId,
      },
    });
    await writeAudit(tx, {
      institutionId: input.institutionId,
      actorUserId: actor.userId,
      action: "invitation.create",
      resourceType: "Invitation",
      resourceId: created.id,
      requestId,
      details: { kind: input.kind },
    });
    await tx.notificationOutbox.create({
      data: {
        institutionId: input.institutionId,
        toEmail: created.email,
        templateKey: "invitation",
        payloadJson: { invitationId: created.id, kind: created.kind },
        idempotencyKey: `invite:${created.id}`,
      },
    });
    return created;
  });
  const url = `${process.env.APP_URL}/invite/${token}`;
  await sendMail({
    to: invitation.email,
    subject: "AttendFlow invitation",
    text: `You have been invited to AttendFlow. Accept within 7 days:\n${url}`,
  });
  return { invitation, token };
}

export async function resolveInvitation(token: string) {
  const rows = await prisma.$queryRaw<Array<{ invitation_id: string; institution_id: string }>>`
    SELECT invitation_id, institution_id FROM attendflow_resolve_invitation(${hashToken(token)})
  `;
  const row = rows[0];
  if (!row) throw notFound("This invitation is invalid or has expired.");
  return withScope({ institutionId: row.institution_id }, (tx) =>
    tx.invitation.findUnique({ where: { id: row.invitation_id }, include: { institution: true, society: true } }),
  );
}

export async function acceptInvitation(actor: Actor, token: string, requestId: string) {
  const invitation = await resolveInvitation(token);
  if (!invitation) throw notFound();
  if (invitation.status !== "PENDING" || invitation.expiresAt < new Date()) {
    throw conflict("This invitation is no longer valid.");
  }
  if (invitation.email !== actor.email.toLowerCase()) {
    throw invalid("Sign in with the invited email address to accept this invitation.");
  }
  return withScope({ userId: actor.userId, institutionId: invitation.institutionId }, async (tx) => {
    if (invitation.kind === "INSTITUTION_ADMIN") {
      await tx.institutionMembership.upsert({
        where: { institutionId_userId: { institutionId: invitation.institutionId, userId: actor.userId } },
        update: { status: "ACTIVE", role: "INSTITUTION_ADMIN" },
        create: { institutionId: invitation.institutionId, userId: actor.userId, role: "INSTITUTION_ADMIN" },
      });
    }
    if (invitation.kind === "COORDINATOR" && invitation.societyId) {
      await tx.societyAssignment.upsert({
        where: { societyId_userId: { societyId: invitation.societyId, userId: actor.userId } },
        update: { status: "ACTIVE" },
        create: { institutionId: invitation.institutionId, societyId: invitation.societyId, userId: actor.userId },
      });
    }
    if (invitation.kind === "STUDENT_BIND" && invitation.studentProfileId) {
      await tx.studentProfile.update({
        where: { id: invitation.studentProfileId },
        data: { userId: actor.userId },
      });
    }
    await tx.invitation.update({
      where: { id: invitation.id },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });
    await writeAudit(tx, {
      institutionId: invitation.institutionId,
      actorUserId: actor.userId,
      action: "invitation.accept",
      resourceType: "Invitation",
      resourceId: invitation.id,
      requestId,
    });
    return invitation;
  });
}
