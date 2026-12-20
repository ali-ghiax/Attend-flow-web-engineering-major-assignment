import { z } from "zod";
import { withScope } from "@/server/db";
import { conflict, invalid, notFound } from "@/server/errors";
import { writeAudit } from "@/server/audit";
import { normalizeEmail, normalizeRegistrationNumber } from "@/lib/registration";
import type { Actor } from "@/server/actor";
import { requireSocietyAccess } from "@/server/policy";

const rowSchema = z.object({
  registrationNumber: z.string(),
  fullName: z.string(),
  verifiedEmail: z.string(),
  department: z.string(),
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED", "EXPIRED"]).default("ACTIVE"),
});

export type RosterPreviewRow = {
  rowNumber: number;
  registrationNumber: string;
  fullName: string;
  verifiedEmail: string;
  department: string;
  status: string;
  errors: string[];
  action: "create" | "update" | "none";
};

export function parseRosterCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) throw invalid("The roster file needs a header row and at least one data row.");
  const headers = splitCsv(lines[0]!).map((header) => header.trim());
  return lines.slice(1).map((line) => {
    const cells = splitCsv(line);
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? "";
    });
    return row;
  });
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      out.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  out.push(current);
  return out;
}

export async function previewRoster(
  actor: Actor,
  institutionId: string,
  societyId: string,
  rows: Record<string, string>[],
  mode: "create" | "update",
  options?: { skipActorCheck?: boolean },
) {
  if (!options?.skipActorCheck) await requireSocietyAccess(actor, institutionId, societyId);
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const preview: RosterPreviewRow[] = [];
    const seenReg = new Map<string, number>();
    const seenEmail = new Map<string, number>();
    for (const [index, raw] of rows.entries()) {
      const rowNumber = index + 2;
      const registrationNumber = normalizeRegistrationNumber(raw.registrationNumber ?? raw["Registration No."] ?? "");
      const fullName = (raw.fullName ?? raw["Student Name"] ?? "").trim();
      const verifiedEmail = normalizeEmail(raw.verifiedEmail ?? raw.Email ?? "");
      const department = (raw.department ?? raw.Department ?? "").trim();
      const status = ((raw.status ?? raw.Status ?? "ACTIVE").trim().toUpperCase() || "ACTIVE") as RosterPreviewRow["status"];
      const errors: string[] = [];
      const parsed = rowSchema.safeParse({ registrationNumber, fullName, verifiedEmail, department, status });
      if (!parsed.success) errors.push("One or more required fields are missing or invalid.");
      if (!registrationNumber) errors.push("Registration number is required.");
      if (!fullName) errors.push("Student name is required.");
      if (!verifiedEmail.includes("@")) errors.push("A verified institutional email is required.");
      if (seenReg.has(registrationNumber)) errors.push(`Duplicate registration number also on row ${seenReg.get(registrationNumber)}.`);
      if (seenEmail.has(verifiedEmail)) errors.push(`Duplicate email also on row ${seenEmail.get(verifiedEmail)}.`);
      seenReg.set(registrationNumber, rowNumber);
      seenEmail.set(verifiedEmail, rowNumber);
      const existing = registrationNumber
        ? await tx.studentProfile.findUnique({
            where: { institutionId_registrationNumber: { institutionId, registrationNumber } },
          })
        : null;
      if (existing && existing.verifiedEmail !== verifiedEmail && existing.fullName !== fullName) {
        errors.push("This registration number belongs to a different student identity.");
      }
      if (existing && existing.verifiedEmail !== verifiedEmail) {
        errors.push("Identity conflict: registration number and email do not match the existing record.");
      }
      let action: RosterPreviewRow["action"] = "none";
      if (errors.length === 0) {
        if (!existing && mode === "create") action = "create";
        else if (existing && mode === "update") action = "update";
        else if (!existing && mode === "update") errors.push("No existing student matches this registration number.");
        else if (existing && mode === "create") errors.push("This registration number already exists. Use update mode.");
      }
      preview.push({ rowNumber, registrationNumber, fullName, verifiedEmail, department, status, errors, action });
    }
    return preview;
  });
}

export async function commitRoster(
  actor: Actor,
  institutionId: string,
  societyId: string,
  preview: RosterPreviewRow[],
  mode: "create" | "update",
  requestId: string,
  options?: { skipActorCheck?: boolean },
) {
  if (!options?.skipActorCheck) await requireSocietyAccess(actor, institutionId, societyId);
  if (preview.some((row) => row.errors.length > 0)) {
    throw invalid("Fix row errors before committing the import.");
  }
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const imported = await tx.rosterImport.create({
      data: {
        institutionId,
        societyId,
        mode,
        status: "COMMITTED",
        createdById: actor.userId,
        summaryJson: { rows: preview.length },
        committedAt: new Date(),
      },
    });
    for (const row of preview) {
      let student = await tx.studentProfile.findUnique({
        where: { institutionId_registrationNumber: { institutionId, registrationNumber: row.registrationNumber } },
      });
      if (!student) {
        student = await tx.studentProfile.create({
          data: {
            institutionId,
            registrationNumber: row.registrationNumber,
            fullName: row.fullName,
            verifiedEmail: row.verifiedEmail,
            department: row.department,
            status: row.status as "ACTIVE",
          },
        });
      } else if (mode === "update") {
        student = await tx.studentProfile.update({
          where: { id: student.id },
          data: { fullName: row.fullName, department: row.department, status: row.status as "ACTIVE" },
        });
      }
      await tx.societyMembership.upsert({
        where: { societyId_studentProfileId: { societyId, studentProfileId: student.id } },
        update: { status: row.status as "ACTIVE" },
        create: { institutionId, societyId, studentProfileId: student.id, status: row.status as "ACTIVE" },
      });
      await tx.rosterImportRow.create({
        data: {
          importId: imported.id,
          rowNumber: row.rowNumber,
          rawJson: row,
          normalizedJson: row,
          errorsJson: [],
          action: row.action,
        },
      });
    }
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "roster.import",
      resourceType: "RosterImport",
      resourceId: imported.id,
      requestId,
      details: { societyId, rows: preview.length, mode },
    });
    return imported;
  });
}

export async function upsertStudent(
  actor: Actor,
  institutionId: string,
  societyId: string,
  raw: unknown,
  requestId: string,
) {
  await requireSocietyAccess(actor, institutionId, societyId);
  const input = rowSchema.parse(raw);
  const registrationNumber = normalizeRegistrationNumber(input.registrationNumber);
  const verifiedEmail = normalizeEmail(input.verifiedEmail);
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const existing = await tx.studentProfile.findUnique({
      where: { institutionId_registrationNumber: { institutionId, registrationNumber } },
    });
    if (existing && existing.verifiedEmail !== verifiedEmail) {
      throw conflict("A different student already uses this registration number.");
    }
    const student = existing
      ? await tx.studentProfile.update({
          where: { id: existing.id },
          data: { fullName: input.fullName, department: input.department, status: input.status },
        })
      : await tx.studentProfile.create({
          data: {
            institutionId,
            registrationNumber,
            fullName: input.fullName,
            verifiedEmail,
            department: input.department,
            status: input.status,
          },
        });
    await tx.societyMembership.upsert({
      where: { societyId_studentProfileId: { societyId, studentProfileId: student.id } },
      update: { status: input.status },
      create: { institutionId, societyId, studentProfileId: student.id, status: input.status },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "roster.upsert",
      resourceType: "StudentProfile",
      resourceId: student.id,
      requestId,
    });
    return student;
  });
}

export async function bindStudentByEmail(userId: string, email: string) {
  const profiles = await withScope({ userId }, (tx) =>
    tx.studentProfile.findMany({ where: { verifiedEmail: email.toLowerCase(), userId: null } }),
  );
  for (const profile of profiles) {
    await withScope({ userId, institutionId: profile.institutionId }, (tx) =>
      tx.studentProfile.update({ where: { id: profile.id }, data: { userId } }),
    );
  }
}

export async function requireStudentProfile(userId: string, institutionId: string) {
  const profile = await withScope({ userId, institutionId }, (tx) =>
    tx.studentProfile.findFirst({ where: { institutionId, userId } }),
  );
  if (!profile) throw notFound();
  return profile;
}
