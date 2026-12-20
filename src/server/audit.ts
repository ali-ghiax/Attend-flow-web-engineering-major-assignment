import type { Tx } from "@/server/db";
import { prisma } from "@/server/db";

export async function writeAudit(
  tx: Tx | typeof prisma,
  input: {
    institutionId?: string | null;
    actorUserId?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    requestId: string;
    details?: Record<string, unknown>;
  },
) {
  await tx.auditEntry.create({
    data: {
      institutionId: input.institutionId ?? null,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      requestId: input.requestId,
      detailsJson: (input.details ?? {}) as object,
    },
  });
}
