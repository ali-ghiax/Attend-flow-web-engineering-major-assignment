import { z } from "zod";
import { withScope } from "@/server/db";
import { conflict, invalid, notFound } from "@/server/errors";
import { writeAudit } from "@/server/audit";
import type { Actor } from "@/server/actor";
import type { FieldType } from "@prisma/client";

export const fieldSchema = z.object({
  stableKey: z.string(),
  labelEn: z.string().min(1),
  labelUr: z.string().optional(),
  helpTextEn: z.string().optional(),
  fieldType: z.enum(["TEXT", "MULTILINE", "DATE", "NUMBER", "EMAIL", "SELECT", "RADIO", "CHECKBOX"]),
  required: z.boolean(),
  readOnly: z.boolean(),
  sortOrder: z.number(),
  minLength: z.number().nullable().optional(),
  maxLength: z.number().nullable().optional(),
  minValue: z.number().nullable().optional(),
  maxValue: z.number().nullable().optional(),
  choices: z.array(z.string()).optional(),
  exportColumn: z.string(),
});

export type FormFieldInput = z.infer<typeof fieldSchema>;

export function defaultFieldType(kind: string): FieldType {
  if (kind === "STUDENT_INPUT") return "TEXT";
  return "TEXT";
}

export async function generateFormFromTemplate(actor: Actor, institutionId: string, templateVersionId: string, requestId: string) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const version = await tx.templateVersion.findFirst({
      where: { id: templateVersionId, institutionId, status: "APPROVED" },
      include: { columns: { orderBy: { columnIndex: "asc" } } },
    });
    if (!version) throw notFound();
    const form = await tx.formDefinition.create({
      data: { institutionId, templateVersionId, status: "DRAFT" },
    });
    const fields = version.columns
      .filter((column) => column.kind === "STUDENT_INPUT" || column.kind === "VERIFIED_PROFILE")
      .map((column, index) => ({
        institutionId,
        stableKey: column.sourceKey || `col_${column.columnLetter}`,
        labelEn: column.displayLabel,
        fieldType: (column.kind === "STUDENT_INPUT" ? "TEXT" : "TEXT") as FieldType,
        required: column.kind === "STUDENT_INPUT" ? column.required : true,
        readOnly: column.kind === "VERIFIED_PROFILE",
        sortOrder: index,
        exportColumn: column.columnLetter,
        choicesJson: column.displayLabel.toLowerCase().includes("track")
          ? ["Web", "Networking", "AI", "Design"]
          : undefined,
      }));
    const formVersion = await tx.formVersion.create({
      data: {
        institutionId,
        formId: form.id,
        versionNumber: 1,
        status: "DRAFT",
        schemaJson: { fields },
        fields: {
          create: fields.map((field) => ({
            ...field,
            choicesJson: field.choicesJson ?? undefined,
            fieldType: field.choicesJson ? "SELECT" : field.fieldType,
          })),
        },
      },
      include: { fields: true },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "form.generate",
      resourceType: "FormVersion",
      resourceId: formVersion.id,
      requestId,
    });
    return formVersion;
  });
}

export async function updateDraftForm(
  actor: Actor,
  institutionId: string,
  formVersionId: string,
  fields: FormFieldInput[],
  requestId: string,
) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const version = await tx.formVersion.findFirst({
      where: { id: formVersionId, institutionId },
      include: { attendance: { take: 1 } },
    });
    if (!version) throw notFound();
    if (version.attendance.length > 0) throw conflict("This form already has submissions. Clone it into a new draft.");
    if (version.status !== "DRAFT") throw conflict("Only draft forms can be edited.");
    await tx.formField.deleteMany({ where: { formVersionId } });
    for (const field of fields) {
      await tx.formField.create({
        data: {
          institutionId,
          formVersionId,
          stableKey: field.stableKey,
          labelEn: field.labelEn,
          labelUr: field.labelUr ?? "",
          helpTextEn: field.helpTextEn ?? "",
          fieldType: field.fieldType,
          required: field.required,
          readOnly: field.readOnly,
          sortOrder: field.sortOrder,
          minLength: field.minLength ?? null,
          maxLength: field.maxLength ?? null,
          minValue: field.minValue ?? null,
          maxValue: field.maxValue ?? null,
          choicesJson: field.choices ?? undefined,
          exportColumn: field.exportColumn,
        },
      });
    }
    await tx.formVersion.update({ where: { id: formVersionId }, data: { schemaJson: { fields } } });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "form.update",
      resourceType: "FormVersion",
      resourceId: formVersionId,
      requestId,
    });
  });
}

export async function cloneForm(actor: Actor, institutionId: string, formVersionId: string, requestId: string) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const version = await tx.formVersion.findFirst({
      where: { id: formVersionId, institutionId },
      include: { fields: { orderBy: { sortOrder: "asc" } } },
    });
    if (!version) throw notFound();
    const latest = await tx.formVersion.findFirst({ where: { formId: version.formId }, orderBy: { versionNumber: "desc" } });
    const clone = await tx.formVersion.create({
      data: {
        institutionId,
        formId: version.formId,
        versionNumber: (latest?.versionNumber ?? version.versionNumber) + 1,
        status: "DRAFT",
        schemaJson: version.schemaJson ?? {},
        fields: {
          create: version.fields.map((field) => ({
            institutionId,
            stableKey: field.stableKey,
            labelEn: field.labelEn,
            labelUr: field.labelUr,
            helpTextEn: field.helpTextEn,
            helpTextUr: field.helpTextUr,
            fieldType: field.fieldType,
            required: field.required,
            readOnly: field.readOnly,
            sortOrder: field.sortOrder,
            minLength: field.minLength,
            maxLength: field.maxLength,
            minValue: field.minValue,
            maxValue: field.maxValue,
            choicesJson: field.choicesJson ?? undefined,
            exportColumn: field.exportColumn,
          })),
        },
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "form.clone",
      resourceType: "FormVersion",
      resourceId: clone.id,
      requestId,
    });
    return clone;
  });
}

export async function publishForm(actor: Actor, institutionId: string, formVersionId: string, requestId: string) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const version = await tx.formVersion.findFirst({
      where: { id: formVersionId, institutionId },
      include: { fields: true, form: true },
    });
    if (!version) throw notFound();
    if (version.fields.length === 0) throw invalid("Add at least one field before publishing the form.");
    const published = await tx.formVersion.update({
      where: { id: formVersionId },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    });
    await tx.formDefinition.update({ where: { id: version.formId }, data: { status: "PUBLISHED" } });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "form.publish",
      resourceType: "FormVersion",
      resourceId: formVersionId,
      requestId,
    });
    return published;
  });
}

export function validateAnswers(
  fields: Array<{
    stableKey: string;
    fieldType: FieldType;
    required: boolean;
    readOnly: boolean;
    minLength: number | null;
    maxLength: number | null;
    minValue: number | null;
    maxValue: number | null;
    choicesJson: unknown;
  }>,
  answers: Record<string, unknown>,
  verified: Record<string, string>,
) {
  const known = new Set(fields.map((field) => field.stableKey));
  for (const key of Object.keys(answers)) {
    if (!known.has(key)) throw invalid(`Unknown field: ${key}`);
  }
  const cleaned: Record<string, string> = {};
  for (const field of fields) {
    if (field.readOnly) {
      cleaned[field.stableKey] = verified[field.stableKey] ?? "";
      continue;
    }
    const raw = answers[field.stableKey];
    const value = raw == null ? "" : String(raw).trim();
    if (field.required && !value) throw invalid(`${field.stableKey} is required.`);
    if (field.maxLength && value.length > field.maxLength) throw invalid(`${field.stableKey} is too long.`);
    if (field.minLength && value && value.length < field.minLength) throw invalid(`${field.stableKey} is too short.`);
    if (field.fieldType === "EMAIL" && value && !value.includes("@")) throw invalid("Enter a valid email address.");
    if (field.fieldType === "NUMBER" && value && Number.isNaN(Number(value))) throw invalid("Enter a valid number.");
    if (field.fieldType === "NUMBER" && value && field.minValue != null && Number(value) < field.minValue) throw invalid("Enter a number in the allowed range.");
    if (field.fieldType === "NUMBER" && value && field.maxValue != null && Number(value) > field.maxValue) throw invalid("Enter a number in the allowed range.");
    if (field.fieldType === "DATE" && value && Number.isNaN(Date.parse(value))) throw invalid("Enter a valid date.");
    if (field.fieldType === "CHECKBOX" && value && !["true", "on", "yes", "1"].includes(value.toLowerCase()) && value !== "false") {
      throw invalid("Choose a valid checkbox value.");
    }
    const choices = Array.isArray(field.choicesJson) ? field.choicesJson.map(String) : [];
    if ((field.fieldType === "SELECT" || field.fieldType === "RADIO") && value && choices.length && !choices.includes(value)) {
      throw invalid("Choose one of the allowed options.");
    }
    if (/^[=+\-@]/.test(value)) {
      cleaned[field.stableKey] = `'${value}`;
    } else {
      cleaned[field.stableKey] = value;
    }
  }
  return cleaned;
}
