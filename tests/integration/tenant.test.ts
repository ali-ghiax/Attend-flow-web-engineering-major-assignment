import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { withScope } from "../../src/server/db";

const migrator = new PrismaClient({ datasources: { db: { url: process.env.MIGRATE_DATABASE_URL } } });

describe("tenant isolation with the application role", () => {
  it("hides another institution's students when scope is set", async () => {
    const institutions = await migrator.institution.findMany({ orderBy: { slug: "asc" } });
    if (institutions.length < 2) return;
    const [first, second] = institutions;
    const visible = await withScope({ institutionId: first!.id }, (tx) =>
      tx.studentProfile.findMany({ where: { registrationNumber: "001682" } }),
    );
    expect(visible.every((row) => row.institutionId === first!.id)).toBe(true);
    const leaked = await withScope({ institutionId: first!.id }, (tx) =>
      tx.studentProfile.findMany({ where: { institutionId: second!.id } }),
    );
    expect(leaked).toHaveLength(0);
  });

  it("does not reuse a previous tenant on a later pooled transaction", async () => {
    const institutions = await migrator.institution.findMany({ take: 2 });
    if (institutions.length < 2) return;
    await withScope({ institutionId: institutions[0]!.id }, (tx) => tx.event.count());
    const second = await withScope({ institutionId: institutions[1]!.id }, (tx) =>
      tx.studentProfile.findMany({ where: { registrationNumber: "001682" } }),
    );
    expect(second.every((row) => row.institutionId === institutions[1]!.id)).toBe(true);
  });
});

afterAll(async () => {
  await migrator.$disconnect();
});
