import ExcelJS from "exceljs";
import { unzipSync } from "fflate";
import { sha256 } from "@/server/crypto";
import { withScope } from "@/server/db";
import { invalid, notFound } from "@/server/errors";
import { putPrivateObject } from "@/server/storage";
import { writeAudit } from "@/server/audit";
import type { Actor } from "@/server/actor";
import { requireSocietyAccess } from "@/server/policy";
import { activePlan } from "@/domain/plans";
import type { ColumnKind } from "@prisma/client";
import { columnLetter, suggestMappings, type MappingSuggestion } from "@/domain/mapping";

export { columnLetter, suggestMappings, type MappingSuggestion };

const MAX_BYTES = 2_000_000;
const MAX_EXPANDED = 8_000_000;
const MAX_SHEETS = 12;
const MAX_ROWS = 2000;
const MAX_COLS = 40;

export async function inspectWorkbook(buffer: Buffer, filename: string) {
  if (!filename.toLowerCase().endsWith(".xlsx")) throw invalid("Upload a .xlsx workbook.");
  if (buffer.byteLength > MAX_BYTES) throw invalid("The workbook exceeds the 2 MB upload limit.");
  if (buffer.subarray(0, 2).toString() !== "PK") throw invalid("The file is not a valid Office Open XML package.");
  let unpacked: Record<string, Uint8Array>;
  try {
    unpacked = unzipSync(new Uint8Array(buffer));
  } catch {
    throw invalid("The workbook package is malformed or encrypted.");
  }
  const names = Object.keys(unpacked);
  if (names.some((name) => name.startsWith("xl/vbaProject") || name.endsWith(".bin") && name.includes("vba"))) {
    throw invalid("Workbooks with VBA macros are not supported.");
  }
  if (names.some((name) => name.includes("encryption") || name.includes("EncryptedPackage"))) {
    throw invalid("Encrypted workbooks are not supported.");
  }
  const expanded = Object.values(unpacked).reduce((sum, part) => sum + part.byteLength, 0);
  if (expanded > MAX_EXPANDED) throw invalid("The workbook expands beyond the safe size limit.");
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw invalid("The workbook could not be read. It may be encrypted or malformed.");
  }
  if (workbook.worksheets.length === 0) throw invalid("The workbook has no worksheets.");
  if (workbook.worksheets.length > MAX_SHEETS) throw invalid(`Workbooks may contain at most ${MAX_SHEETS} sheets.`);
  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount > MAX_ROWS) throw invalid(`Sheet ${sheet.name} exceeds ${MAX_ROWS} rows.`);
    if (sheet.columnCount > MAX_COLS) throw invalid(`Sheet ${sheet.name} exceeds ${MAX_COLS} columns.`);
    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.formula) throw invalid(`Sheet ${sheet.name} cell ${cell.address} contains a formula. Remove formulas before upload.`);
        if (typeof cell.value === "object" && cell.value && "hyperlink" in cell.value) {
          throw invalid(`Sheet ${sheet.name} cell ${cell.address} contains an external link.`);
        }
      });
    });
    const merges = sheet.model.merges ?? [];
    for (const merge of merges) {
      const start = merge.split(":")[0] ?? merge;
      const rowNumber = Number(/\d+/.exec(start)?.[0] ?? "0");
      if (rowNumber > 2) {
        throw invalid(`Sheet ${sheet.name} has a merged region at ${merge}. Only decorative title rows above the table may be merged.`);
      }
    }
  }
  return workbook;
}

export function assertUniqueHeaders(headers: string[], sheetName: string, headerRow: number) {
  const seen = new Map<string, string>();
  headers.forEach((header, index) => {
    const key = header.trim().toLowerCase();
    if (!key) return;
    if (seen.has(key)) {
      throw invalid(`Sheet ${sheetName} row ${headerRow} has duplicate header "${header}" in columns ${seen.get(key)} and ${columnLetter(index)}.`);
    }
    seen.set(key, columnLetter(index));
  });
}

export function detectHeaderRow(sheet: ExcelJS.Worksheet): number {
  for (let rowNumber = 1; rowNumber <= Math.min(10, sheet.rowCount); rowNumber += 1) {
    const values = headerValues(sheet, rowNumber);
    if (values.filter(Boolean).length >= 3) return rowNumber;
  }
  return 1;
}

export function headerValues(sheet: ExcelJS.Worksheet, headerRow: number): string[] {
  const row = sheet.getRow(headerRow);
  const values: string[] = [];
  row.eachCell({ includeEmpty: true }, (cell, col) => {
    values[col - 1] = String(cell.text ?? cell.value ?? "").trim();
  });
  return values;
}

export async function createTemplateFromUpload(
  actor: Actor,
  institutionId: string,
  societyId: string,
  file: { name: string; bytes: Buffer },
  requestId: string,
) {
  await requireSocietyAccess(actor, institutionId, societyId);
  const workbook = await inspectWorkbook(file.bytes, file.name);
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const plan = await activePlan(tx, institutionId);
    if (!plan.customTemplates) throw invalid("Custom Excel templates require the Basic plan or higher.");
    const stored = await putPrivateObject(
      `${institutionId}/templates/${crypto.randomUUID()}.xlsx`,
      file.bytes,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const fileRow = await tx.storedFile.create({
      data: {
        institutionId,
        purpose: "TEMPLATE_ORIGINAL",
        bucket: "private",
        objectKey: stored.key,
        contentType: stored.contentType,
        byteSize: file.bytes.byteLength,
        checksumSha256: stored.checksumSha256,
        createdById: actor.userId,
      },
    });
    const template = await tx.workbookTemplate.create({
      data: { institutionId, name: file.name.replace(/\.xlsx$/i, ""), createdById: actor.userId },
    });
    const sheet = workbook.worksheets[0]!;
    const headerRow = detectHeaderRow(sheet);
    const version = await tx.templateVersion.create({
      data: {
        institutionId,
        templateId: template.id,
        versionNumber: 1,
        originalFileId: fileRow.id,
        checksumSha256: stored.checksumSha256,
        sheetName: sheet.name,
        headerRow,
        dataStartRow: headerRow + 1,
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "template.upload",
      resourceType: "TemplateVersion",
      resourceId: version.id,
      requestId,
      details: { checksum: stored.checksumSha256 },
    });
    return { template, version, sheets: workbook.worksheets.map((item) => item.name), headerRow };
  });
}

export async function approveTemplateVersion(
  actor: Actor,
  institutionId: string,
  versionId: string,
  input: {
    sheetName: string;
    headerRow: number;
    dataStartRow: number;
    columns: Array<{ columnIndex: number; headerText: string; displayLabel: string; kind: ColumnKind; sourceKey?: string | null; constantValue?: string | null; required?: boolean }>;
  },
  requestId: string,
) {
  if (input.dataStartRow <= input.headerRow) throw invalid("The first data row must be below the header row.");
  assertUniqueHeaders(input.columns.map((column) => column.headerText), input.sheetName, input.headerRow);
  if (input.columns.some((column) => !column.kind)) throw invalid("Classify every column before approval.");
  if (input.columns.some((column) => column.kind === "STUDENT_INPUT" && !column.displayLabel)) {
    throw invalid("Every student input column needs a display label.");
  }
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const version = await tx.templateVersion.findFirst({ where: { id: versionId, institutionId } });
    if (!version) throw notFound();
    await tx.templateColumn.deleteMany({ where: { templateVersionId: versionId } });
    for (const column of input.columns) {
      await tx.templateColumn.create({
        data: {
          institutionId,
          templateVersionId: versionId,
          columnIndex: column.columnIndex,
          columnLetter: columnLetter(column.columnIndex),
          headerText: column.headerText,
          displayLabel: column.displayLabel || column.headerText,
          kind: column.kind,
          sourceKey: column.sourceKey ?? null,
          constantValue: column.constantValue ?? null,
          required: Boolean(column.required),
        },
      });
    }
    const approved = await tx.templateVersion.update({
      where: { id: versionId },
      data: {
        sheetName: input.sheetName,
        headerRow: input.headerRow,
        dataStartRow: input.dataStartRow,
        status: "APPROVED",
        approvedById: actor.userId,
        approvedAt: new Date(),
      },
    });
    await tx.workbookTemplate.update({ where: { id: version.templateId }, data: { status: "APPROVED" } });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "template.approve",
      resourceType: "TemplateVersion",
      resourceId: versionId,
      requestId,
    });
    return approved;
  });
}

export { sha256 };
