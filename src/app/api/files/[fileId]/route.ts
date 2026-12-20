import { requireActor, requireSocietyAccess } from "@/server/access";
import { withScope } from "@/server/db";
import { getPrivateObject } from "@/server/storage";
import { notFound } from "@/server/errors";
import { toErrorBody } from "@/server/errors";
import { writeAudit } from "@/server/audit";

export async function GET(_: Request, context: { params: Promise<{ fileId: string }> }) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActor();
    const { fileId } = await context.params;
    const located = await locateFile(actor.userId, fileId);
    if (!located) throw notFound();
    if (located.expiresAt && located.expiresAt < new Date()) throw notFound("This download has expired.");
    if (located.institutionId) {
      const job = await withScope({ userId: actor.userId, institutionId: located.institutionId }, (tx) =>
        tx.exportJob.findFirst({ where: { resultFileId: fileId }, include: { event: true } }),
      );
      if (job) await requireSocietyAccess(actor, located.institutionId, job.event.societyId);
      await withScope({ userId: actor.userId, institutionId: located.institutionId }, (tx) =>
        writeAudit(tx, {
          institutionId: located.institutionId,
          actorUserId: actor.userId,
          action: "file.download",
          resourceType: "StoredFile",
          resourceId: fileId,
          requestId,
        }),
      );
    }
    const bytes = await getPrivateObject(located.objectKey);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": located.contentType,
        "content-disposition": `attachment; filename="${located.purpose.toLowerCase()}-${located.id}.xlsx"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    const mapped = toErrorBody(error, requestId);
    return Response.json(mapped.body, { status: mapped.status });
  }
}

async function locateFile(userId: string, fileId: string) {
  const memberships = await withScope({ userId }, (tx) => tx.institutionMembership.findMany({ where: { userId, status: "ACTIVE" } }));
  const assignments = await withScope({ userId }, (tx) => tx.societyAssignment.findMany({ where: { userId, status: "ACTIVE" } }));
  const institutionIds = [...new Set([...memberships.map((item) => item.institutionId), ...assignments.map((item) => item.institutionId)])];
  for (const institutionId of institutionIds) {
    const file = await withScope({ userId, institutionId }, (tx) => tx.storedFile.findFirst({ where: { id: fileId, institutionId } }));
    if (file) return file;
  }
  return null;
}
