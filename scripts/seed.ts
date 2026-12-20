import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { hashToken } from "../src/server/crypto";
import { PLAN_SEED } from "../src/domain/plans";
import { putPrivateObject } from "../src/server/storage";
import ExcelJS from "exceljs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

if (process.env.NODE_ENV === "production" || process.env.ALLOW_DEMO_SEED !== "true") {
  throw new Error("Demo seeding is disabled.");
}

const prisma = new PrismaClient({
  datasources: { db: { url: process.env.MIGRATE_DATABASE_URL } },
});

async function workbookBytes() {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Attendance");
  sheet.getCell("A1").value = "AttendFlow sample workshop";
  sheet.mergeCells("A1:F1");
  sheet.getRow(3).values = ["Sr. No.", "Registration No.", "Student Name", "Department", "Workshop Track", "Submission Time"];
  sheet.getRow(3).font = { bold: true };
  sheet.getColumn(2).numFmt = "@";
  const notes = wb.addWorksheet("Notes");
  notes.getCell("A1").value = "Keep this sheet unchanged.";
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function upsertUser(email: string, name: string, platform = false) {
  return prisma.user.upsert({
    where: { email },
    update: { name, emailVerified: new Date(), platformRole: platform ? "PLATFORM_ADMIN" : "NONE" },
    create: { email, name, emailVerified: new Date(), platformRole: platform ? "PLATFORM_ADMIN" : "NONE" },
  });
}

async function main() {
  for (const plan of PLAN_SEED) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      update: plan,
      create: plan,
    });
  }

  const platform = await upsertUser("zara.a@example.net", "Platform Admin", true);
  const cusitAdmin = await upsertUser("walter.r@example.net", "CUSIT Admin");
  const cusitCoord = await upsertUser("qrstuv.w@example.org", "CUSIT Coordinator");
  const student = await upsertUser("aaron.s@example.org", "Amina Khan");
  const inactiveStudent = await upsertUser("fiona.g@example.net", "Inactive Student");
  const nustAdmin = await upsertUser("xena.w@example.org", "NUST Admin");
  const nustCoord = await upsertUser("yosef.c@example.com", "NUST Coordinator");
  const nustStudent = await upsertUser("nathan.k@example.net", "NUST Student");

  const enterprise = await prisma.plan.findUniqueOrThrow({ where: { code: "ENTERPRISE" } });
  const free = await prisma.plan.findUniqueOrThrow({ where: { code: "FREE" } });

  const cusit = await prisma.institution.upsert({
    where: { slug: "cusit-demo" },
    update: { name: "CUSIT Demo University", status: "ACTIVE" },
    create: { name: "CUSIT Demo University", slug: "cusit-demo", timezone: "Asia/Karachi" },
  });
  const nust = await prisma.institution.upsert({
    where: { slug: "nust-demo" },
    update: { name: "NUST Demo College", status: "ACTIVE" },
    create: { name: "NUST Demo College", slug: "nust-demo", timezone: "Asia/Karachi" },
  });

  const now = new Date();
  const later = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  for (const [institution, plan] of [
    [cusit, enterprise],
    [nust, free],
  ] as const) {
    const existing = await prisma.subscription.findFirst({ where: { institutionId: institution.id } });
    if (!existing) {
      await prisma.subscription.create({
        data: {
          institutionId: institution.id,
          planId: plan.id,
          currentPeriodStart: now,
          currentPeriodEnd: later,
        },
      });
    }
    await prisma.institutionMembership.upsert({
      where: { institutionId_userId: { institutionId: institution.id, userId: institution.slug === "cusit-demo" ? cusitAdmin.id : nustAdmin.id } },
      update: { status: "ACTIVE" },
      create: {
        institutionId: institution.id,
        userId: institution.slug === "cusit-demo" ? cusitAdmin.id : nustAdmin.id,
        role: "INSTITUTION_ADMIN",
      },
    });
  }

  const computing = await prisma.society.upsert({
    where: { institutionId_slug: { institutionId: cusit.id, slug: "computing" } },
    update: {},
    create: { institutionId: cusit.id, name: "Computing Society", slug: "computing", description: "Workshops and tech talks" },
  });
  await prisma.society.upsert({
    where: { institutionId_slug: { institutionId: cusit.id, slug: "literary" } },
    update: {},
    create: { institutionId: cusit.id, name: "Literary Society", slug: "literary" },
  });
  const nustSoc = await prisma.society.upsert({
    where: { institutionId_slug: { institutionId: nust.id, slug: "media" } },
    update: {},
    create: { institutionId: nust.id, name: "Media Society", slug: "media" },
  });

  await prisma.societyAssignment.upsert({
    where: { societyId_userId: { societyId: computing.id, userId: cusitCoord.id } },
    update: { status: "ACTIVE" },
    create: { institutionId: cusit.id, societyId: computing.id, userId: cusitCoord.id },
  });
  await prisma.societyAssignment.upsert({
    where: { societyId_userId: { societyId: nustSoc.id, userId: nustCoord.id } },
    update: { status: "ACTIVE" },
    create: { institutionId: nust.id, societyId: nustSoc.id, userId: nustCoord.id },
  });

  const amina = await prisma.studentProfile.upsert({
    where: { institutionId_registrationNumber: { institutionId: cusit.id, registrationNumber: "001682" } },
    update: { userId: student.id, status: "ACTIVE" },
    create: {
      institutionId: cusit.id,
      userId: student.id,
      registrationNumber: "001682",
      fullName: "Amina Khan",
      verifiedEmail: student.email,
      department: "Computer Science",
    },
  });
  const inactive = await prisma.studentProfile.upsert({
    where: { institutionId_registrationNumber: { institutionId: cusit.id, registrationNumber: "001700" } },
    update: { userId: inactiveStudent.id, status: "INACTIVE" },
    create: {
      institutionId: cusit.id,
      userId: inactiveStudent.id,
      registrationNumber: "001700",
      fullName: "Inactive Student",
      verifiedEmail: inactiveStudent.email,
      department: "Computer Science",
      status: "INACTIVE",
    },
  });
  const shared = await prisma.studentProfile.upsert({
    where: { institutionId_registrationNumber: { institutionId: nust.id, registrationNumber: "001682" } },
    update: { userId: nustStudent.id },
    create: {
      institutionId: nust.id,
      userId: nustStudent.id,
      registrationNumber: "001682",
      fullName: "NUST Student",
      verifiedEmail: nustStudent.email,
      department: "Software Engineering",
    },
  });

  for (const [societyId, studentId, status] of [
    [computing.id, amina.id, "ACTIVE"],
    [computing.id, inactive.id, "INACTIVE"],
    [nustSoc.id, shared.id, "ACTIVE"],
  ] as const) {
    await prisma.societyMembership.upsert({
      where: { societyId_studentProfileId: { societyId, studentProfileId: studentId } },
      update: { status },
      create: {
        institutionId: societyId === nustSoc.id ? nust.id : cusit.id,
        societyId,
        studentProfileId: studentId,
        status,
      },
    });
  }

  const bytes = await workbookBytes();
  await mkdir(path.join(process.cwd(), "fixtures"), { recursive: true });
  await writeFile(path.join(process.cwd(), "fixtures", "workshop-title-row.xlsx"), bytes);

  async function ensureTemplate(institutionId: string, createdById: string) {
    const existing = await prisma.templateVersion.findFirst({ where: { institutionId, status: "APPROVED" } });
    if (existing) return existing;
    const stored = await putPrivateObject(`${institutionId}/templates/seed.xlsx`, bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const file = await prisma.storedFile.create({
      data: {
        institutionId,
        purpose: "TEMPLATE_ORIGINAL",
        bucket: "private",
        objectKey: stored.key,
        contentType: stored.contentType,
        byteSize: bytes.byteLength,
        checksumSha256: stored.checksumSha256,
        createdById,
      },
    });
    const template = await prisma.workbookTemplate.create({
      data: { institutionId, name: "Built-in workshop register", status: "APPROVED", createdById },
    });
    const version = await prisma.templateVersion.create({
      data: {
        institutionId,
        templateId: template.id,
        versionNumber: 1,
        originalFileId: file.id,
        checksumSha256: stored.checksumSha256,
        sheetName: "Attendance",
        headerRow: 3,
        dataStartRow: 4,
        status: "APPROVED",
        approvedById: createdById,
        approvedAt: new Date(),
      },
    });
    const columns = [
      ["Sr. No.", "GENERATED", "rowNumber"],
      ["Registration No.", "VERIFIED_PROFILE", "registrationNumber"],
      ["Student Name", "VERIFIED_PROFILE", "fullName"],
      ["Department", "VERIFIED_PROFILE", "department"],
      ["Workshop Track", "STUDENT_INPUT", "workshopTrack"],
      ["Submission Time", "GENERATED", "submittedAt"],
    ] as const;
    for (const [index, column] of columns.entries()) {
      await prisma.templateColumn.create({
        data: {
          institutionId,
          templateVersionId: version.id,
          columnIndex: index,
          columnLetter: String.fromCharCode(65 + index),
          headerText: column[0],
          displayLabel: column[0],
          kind: column[1],
          sourceKey: column[2],
          required: column[1] === "STUDENT_INPUT",
        },
      });
    }
    const form = await prisma.formDefinition.create({
      data: { institutionId, templateVersionId: version.id, status: "PUBLISHED" },
    });
    const formVersion = await prisma.formVersion.create({
      data: {
        institutionId,
        formId: form.id,
        versionNumber: 1,
        status: "PUBLISHED",
        publishedAt: new Date(),
        schemaJson: {},
      },
    });
    const fields = [
      { stableKey: "registrationNumber", labelEn: "Registration No.", readOnly: true, required: true, fieldType: "TEXT" as const, exportColumn: "B" },
      { stableKey: "fullName", labelEn: "Student Name", readOnly: true, required: true, fieldType: "TEXT" as const, exportColumn: "C" },
      { stableKey: "department", labelEn: "Department", readOnly: true, required: true, fieldType: "TEXT" as const, exportColumn: "D" },
      { stableKey: "workshopTrack", labelEn: "Workshop Track", readOnly: false, required: true, fieldType: "SELECT" as const, exportColumn: "E", choicesJson: ["Web", "Networking", "AI", "Design"] },
    ];
    for (const [index, field] of fields.entries()) {
      await prisma.formField.create({
        data: { institutionId, formVersionId: formVersion.id, sortOrder: index, helpTextEn: "", labelUr: "", helpTextUr: "", ...field },
      });
    }
    return { version, formVersion };
  }

  const cusitTemplate = await ensureTemplate(cusit.id, cusitAdmin.id);
  await ensureTemplate(nust.id, nustAdmin.id);
  const formVersionId = "formVersion" in cusitTemplate ? cusitTemplate.formVersion.id : (await prisma.formVersion.findFirstOrThrow({ where: { institutionId: cusit.id, status: "PUBLISHED" } })).id;
  const templateVersionId = "version" in cusitTemplate ? cusitTemplate.version.id : cusitTemplate.id;

  async function ensureEvent(title: string, status: "PUBLISHED" | "PAUSED" | "CLOSED", opens: Date, closes: Date, token: string) {
    const existing = await prisma.event.findFirst({ where: { institutionId: cusit.id, title } });
    const event =
      existing ??
      (await prisma.event.create({
        data: {
          institutionId: cusit.id,
          societyId: computing.id,
          title,
          venue: "Lab 2",
          timezone: "Asia/Karachi",
          startsAt: opens,
          endsAt: closes,
          opensAt: opens,
          closesAt: closes,
          status,
          formVersionId,
          templateVersionId,
          publishedAt: now,
          createdById: cusitCoord.id,
          closedManually: status === "CLOSED",
          usageCounted: true,
        },
      }));
    const active = await prisma.eventLink.findFirst({ where: { eventId: event.id, active: true } });
    if (!active) {
      await prisma.eventLink.create({
        data: { institutionId: cusit.id, eventId: event.id, tokenHash: hashToken(token), tokenHint: token.slice(0, 6) },
      });
    }
    const members = await prisma.societyMembership.findMany({
      where: { societyId: computing.id, status: "ACTIVE" },
      include: { student: true },
    });
    for (const member of members) {
      await prisma.eventRosterSnapshot.upsert({
        where: { eventId_studentProfileId: { eventId: event.id, studentProfileId: member.studentProfileId } },
        update: {},
        create: {
          institutionId: cusit.id,
          eventId: event.id,
          studentProfileId: member.studentProfileId,
          registrationNumber: member.student.registrationNumber,
        },
      });
    }
    return event;
  }

  const hour = 60 * 60 * 1000;
  await ensureEvent("Open workshop", "PUBLISHED", new Date(now.getTime() - hour), new Date(now.getTime() + 6 * hour), "cusit-open-workshop-token");
  await ensureEvent("Upcoming seminar", "PUBLISHED", new Date(now.getTime() + 24 * hour), new Date(now.getTime() + 30 * hour), "cusit-upcoming-seminar-token");
  await ensureEvent("Paused clinic", "PAUSED", new Date(now.getTime() - hour), new Date(now.getTime() + 6 * hour), "cusit-paused-clinic-token");
  await ensureEvent("Closed briefing", "CLOSED", new Date(now.getTime() - 8 * hour), new Date(now.getTime() - hour), "cusit-closed-briefing-token");

  await prisma.platformSetting.upsert({
    where: { key: "service" },
    update: { valueJson: { name: "AttendFlow" } },
    create: { key: "service", valueJson: { name: "AttendFlow" } },
  });

  console.log("Seed complete. Platform user:", platform.email);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
