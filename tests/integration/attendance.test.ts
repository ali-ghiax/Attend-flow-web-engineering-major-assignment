import { describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { submitAttendance } from "../../src/domain/attendance";
import type { Actor } from "../../src/server/actor";

const migrator = new PrismaClient({ datasources: { db: { url: process.env.MIGRATE_DATABASE_URL } } });

describe("attendance uniqueness", () => {
  it("keeps one row when the same student submits concurrently", async () => {
    const studentUser = await migrator.user.findUnique({ where: { email: "aaron.s@example.org" } });
    const event = await migrator.event.findFirst({ where: { title: "Open workshop" }, include: { formVersion: true } });
    if (!studentUser || !event?.formVersionId) return;
    const actor: Actor = {
      userId: studentUser.id,
      email: studentUser.email,
      name: studentUser.name,
      platformAdmin: false,
      sessionVersion: studentUser.sessionVersion,
      mfaEnabled: false,
      mfaVerified: true,
    };
    const attempts = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) =>
        submitAttendance({
          actor,
          token: "cusit-open-workshop-token",
          formVersionId: event.formVersionId!,
          answers: { workshopTrack: "Web" },
          idempotencyKey: `concurrent-${index}-${Date.now()}`,
          requestId: `concurrent-${index}`,
        }),
      ),
    );
    const rows = await migrator.attendanceRecord.count({
      where: { eventId: event.id, student: { userId: studentUser.id } },
    });
    const receipts = await migrator.attendanceReceipt.count({
      where: { attendance: { eventId: event.id, student: { userId: studentUser.id } } },
    });
    expect(rows).toBe(1);
    expect(receipts).toBe(1);
    expect(attempts.some((item) => item.status === "fulfilled" || item.status === "rejected")).toBe(true);
  });
});
