import ExcelJS from "exceljs";
import { sha256 } from "@/server/crypto";
import { withScope } from "@/server/db";
import { invalid, notFound } from "@/server/errors";
import { getPrivateObject, putPrivateObject } from "@/server/storage";
import { writeAudit } from "@/server/audit";
import { formatDateInZone } from "@/server/time";
import type { Actor } from "@/server/actor";
import { requireSocietyAccess } from "@/server/policy";

function literal(value: string): string {
  if (/^[=+\-@]/.test(value)) return `'${value}`;
  return value;
}

function localWallClock(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return new Date(Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"), read("second")));
}

export async function previewExport(
  actor: Actor,
  institutionId: string,
  eventId: string,
  statuses: string[],
) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const event = await tx.event.findFirst({ where: { id: eventId, institutionId } });
    if (!event) throw notFound();
    await requireSocietyAccess(actor, institutionId, event.societyId);
    const rows = await tx.attendanceRecord.findMany({
      where: { eventId, status: { in: statuses as never } },
      orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
    });
    return { rowCount: rows.length, statuses, official: statuses.length === 1 && statuses[0] === "APPROVED" };
  });
}

export async function enqueueExport(
  actor: Actor,
  institutionId: string,
  eventId: string,
  statuses: string[],
  requestId: string,
) {
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const event = await tx.event.findFirst({ where: { id: eventId, institutionId } });
    if (!event?.templateVersionId) throw invalid("This event is not pinned to an approved template.");
    await requireSocietyAccess(actor, institutionId, event.societyId);
    const job = await tx.exportJob.create({
      data: {
        institutionId,
        eventId,
        requestedById: actor.userId,
        filterJson: { statuses },
        includeStatuses: statuses,
        official: statuses.length === 1 && statuses[0] === "APPROVED",
        sourceVersionId: event.templateVersionId,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "export.enqueue",
      resourceType: "ExportJob",
      resourceId: job.id,
      requestId,
    });
    return job;
  });
}

export async function runExportJob(jobId: string, institutionId: string) {
  return withScope({ institutionId }, async (tx) => {
    const job = await tx.exportJob.findFirst({
      where: { id: jobId, institutionId },
      include: {
        event: {
          include: {
            society: { include: { institution: true } },
            templateVersion: { include: { columns: { orderBy: { columnIndex: "asc" } } } },
            attendance: { include: { student: true }, orderBy: [{ submittedAt: "asc" }, { id: "asc" }] },
          },
        },
      },
    });
    if (!job?.event.templateVersion) throw notFound();
    await tx.exportJob.update({ where: { id: jobId }, data: { status: "RUNNING", startedAt: new Date() } });
    const file = await tx.storedFile.findUnique({ where: { id: job.event.templateVersion.originalFileId } });
    if (!file) throw notFound();
    const original = await getPrivateObject(file.objectKey);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(original as unknown as ArrayBuffer);
    const sheet = workbook.getWorksheet(job.event.templateVersion.sheetName);
    if (!sheet) throw invalid("The pinned worksheet is missing from the original workbook.");
    const statuses = job.includeStatuses;
    const rows = job.event.attendance.filter((row) => statuses.includes(row.status));
    const start = job.event.templateVersion.dataStartRow;
    const footer = job.event.templateVersion.footerStartRow;
    if (footer && start + rows.length > footer) {
      throw invalid("The filtered rows would overwrite footer content in the pinned workbook.");
    }
    const sample = sheet.getRow(start);
    rows.forEach((record, index) => {
      const excelRow = sheet.getRow(start + index);
      if (index > 0) {
        sample.eachCell({ includeEmpty: true }, (cell, col) => {
          excelRow.getCell(col).style = { ...cell.style };
        });
      }
      const answers = record.answersJson as Record<string, string>;
      for (const column of job.event.templateVersion!.columns) {
        const cell = excelRow.getCell(column.columnIndex + 1);
        let value: string | number | Date = "";
        if (column.kind === "GENERATED" && column.sourceKey === "rowNumber") value = index + 1;
        else if (column.kind === "VERIFIED_PROFILE" && column.sourceKey === "registrationNumber") value = record.student.registrationNumber;
        else if (column.kind === "VERIFIED_PROFILE" && column.sourceKey === "fullName") value = record.student.fullName;
        else if (column.kind === "VERIFIED_PROFILE" && column.sourceKey === "department") value = record.student.department;
        else if (column.kind === "EVENT_METADATA" && column.sourceKey === "society") value = job.event.society.name;
        else if (column.kind === "EVENT_METADATA" && column.sourceKey === "eventTitle") value = job.event.title;
        else if (column.kind === "GENERATED" && column.sourceKey === "eventDate") value = formatDateInZone(job.event.startsAt, job.event.timezone);
        else if (column.kind === "GENERATED" && column.sourceKey === "submittedAt") {
          value = localWallClock(record.submittedAt, job.event.timezone);
        } else if (column.kind === "STUDENT_INPUT") {
          const key = column.sourceKey || `col_${column.columnLetter}`;
          value = literal(answers[key] ?? answers[column.displayLabel] ?? "");
        } else if (column.kind === "CONSTANT") value = column.constantValue ?? "";
        if (column.sourceKey === "registrationNumber") {
          cell.value = String(value);
          cell.numFmt = "@";
        } else if (column.sourceKey === "submittedAt" && value instanceof Date) {
          cell.value = value;
          cell.numFmt = "yyyy-mm-dd hh:mm:ss";
        } else {
          cell.value = value;
        }
      }
      excelRow.commit();
    });
    const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
    const stored = await putPrivateObject(
      `${institutionId}/exports/${jobId}.xlsx`,
      bytes,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const storedFile = await tx.storedFile.create({
      data: {
        institutionId,
        purpose: "EXPORT",
        bucket: "private",
        objectKey: stored.key,
        contentType: stored.contentType,
        byteSize: bytes.byteLength,
        checksumSha256: stored.checksumSha256,
        expiresAt: job.expiresAt,
      },
    });
    await tx.exportJob.update({
      where: { id: jobId },
      data: {
        status: "SUCCEEDED",
        finishedAt: new Date(),
        rowCount: rows.length,
        checksumSha256: sha256(bytes),
        resultFileId: storedFile.id,
      },
    });
    return { rowCount: rows.length, checksum: stored.checksumSha256 };
  });
}
