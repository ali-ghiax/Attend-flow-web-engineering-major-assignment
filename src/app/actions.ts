"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { signIn, signOut } from "@/server/auth";
import { requireActor } from "@/server/access";
import { safeReturnPath } from "@/server/redirects";
import { consumeRateLimit } from "@/server/rate-limit";
import { AppError } from "@/server/errors";
import { createInstitution, createSociety, archiveSociety, assignCoordinator, removeCoordinator, setInstitutionStatus, updateInstitutionProfile } from "@/domain/institutions";
import { createInvitation, acceptInvitation } from "@/domain/invitations";
import { commitRoster, parseRosterCsv, previewRoster, upsertStudent } from "@/domain/roster";
import { createEvent, duplicateEvent, rotateEventLink, transitionEvent } from "@/domain/events";
import { approveTemplateVersion, createTemplateFromUpload, inspectWorkbook, headerValues, suggestMappings } from "@/domain/templates";
import { generateFormFromTemplate, publishForm } from "@/domain/forms";
import { bulkReviewAttendance, correctAttendance, reopenReview, reviewAttendance, submitAttendance } from "@/domain/attendance";
import { enqueueExport, runExportJob } from "@/domain/exports";
import { prisma } from "@/server/db";
import { bindStudentByEmail } from "@/domain/roster";
import { updateEvent } from "@/domain/events";
import { cloneForm, publishForm as publishFormVersion, updateDraftForm } from "@/domain/forms";
import { assignPlan, changeInstitutionPlan } from "@/domain/plans";
import { removeInstitutionAdmin } from "@/domain/institutions";
import { beginMfaEnrollment, confirmMfaEnrollment, requireSignedInUser, verifyMfaChallenge } from "@/server/mfa";
import {
  configureOidc,
  confirmManualPayment,
  createManualInvoice,
  createTicket,
  issueApiCredential,
  replyTicket,
  saveBranding,
  saveFilter,
  startSandboxCheckout,
} from "@/domain/extensions";
import type { ColumnKind } from "@prisma/client";

async function requestId() {
  return (await headers()).get("x-request-id") ?? crypto.randomUUID();
}

function fail(error: unknown): never {
  if (error instanceof AppError) throw error;
  throw error;
}

export async function signInAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const returnTo = safeReturnPath(String(formData.get("returnTo") ?? formData.get("callbackUrl") ?? "/workspaces"));
  await consumeRateLimit(`signin:${email.toLowerCase()}`, 8, 15 * 60 * 1000);
  await signIn("nodemailer", { email, redirectTo: returnTo });
}

export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}

export async function revokeSessionAction(formData: FormData) {
  const actor = await requireActor();
  const sessionId = String(formData.get("sessionId") ?? "");
  await prisma.session.deleteMany({ where: { id: sessionId, userId: actor.userId } });
  revalidatePath("/account/sessions");
}

export async function createInstitutionAction(formData: FormData) {
  const actor = await requireActor();
  await createInstitution(actor, Object.fromEntries(formData), await requestId());
  revalidatePath("/platform/institutions");
}

export async function setInstitutionStatusAction(formData: FormData) {
  const actor = await requireActor();
  await setInstitutionStatus(
    actor,
    String(formData.get("institutionId")),
    String(formData.get("status")) as "ACTIVE" | "SUSPENDED" | "ARCHIVED",
    await requestId(),
  );
  revalidatePath("/platform/institutions");
}

export async function updateInstitutionAction(formData: FormData) {
  const actor = await requireActor();
  await updateInstitutionProfile(actor, String(formData.get("institutionId")), Object.fromEntries(formData), await requestId());
  revalidatePath(`/i/${formData.get("slug")}`);
}

export async function createSocietyAction(formData: FormData) {
  const actor = await requireActor();
  const society = await createSociety(actor, String(formData.get("institutionId")), Object.fromEntries(formData), await requestId());
  redirect(`/i/${formData.get("slug")}/societies/${society.slug}`);
}

export async function archiveSocietyAction(formData: FormData) {
  const actor = await requireActor();
  await archiveSociety(actor, String(formData.get("institutionId")), String(formData.get("societyId")), await requestId());
  revalidatePath(`/i/${formData.get("slug")}/societies`);
}

export async function inviteAction(formData: FormData) {
  const actor = await requireActor();
  await createInvitation(
    actor,
    {
      institutionId: String(formData.get("institutionId")),
      societyId: String(formData.get("societyId") || "") || undefined,
      email: String(formData.get("email")),
      kind: String(formData.get("kind")) as "INSTITUTION_ADMIN" | "COORDINATOR" | "STUDENT_BIND",
    },
    await requestId(),
  );
  revalidatePath(`/i/${formData.get("slug")}`);
}

export async function acceptInviteAction(formData: FormData) {
  const actor = await requireActor();
  await acceptInvitation(actor, String(formData.get("token")), await requestId());
  await bindStudentByEmail(actor.userId, actor.email);
  redirect("/workspaces");
}

export async function assignCoordinatorAction(formData: FormData) {
  const actor = await requireActor();
  await assignCoordinator(
    actor,
    String(formData.get("institutionId")),
    String(formData.get("societyId")),
    String(formData.get("email")),
    await requestId(),
  );
  revalidatePath(`/i/${formData.get("slug")}/societies/${formData.get("societySlug")}`);
}

export async function removeCoordinatorAction(formData: FormData) {
  const actor = await requireActor();
  await removeCoordinator(
    actor,
    String(formData.get("institutionId")),
    String(formData.get("societyId")),
    String(formData.get("userId")),
    await requestId(),
  );
  revalidatePath(`/i/${formData.get("slug")}/societies/${formData.get("societySlug")}`);
}

export async function upsertStudentAction(formData: FormData) {
  const actor = await requireActor();
  await upsertStudent(
    actor,
    String(formData.get("institutionId")),
    String(formData.get("societyId")),
    Object.fromEntries(formData),
    await requestId(),
  );
  revalidatePath(`/i/${formData.get("slug")}/societies/${formData.get("societySlug")}/roster`);
}

export async function importRosterAction(formData: FormData) {
  const actor = await requireActor();
  const file = formData.get("file");
  if (!(file instanceof File)) throw new Error("Choose a CSV file.");
  const text = await file.text();
  const rows = parseRosterCsv(text);
  const mode = String(formData.get("mode")) === "update" ? "update" : "create";
  const preview = await previewRoster(actor, String(formData.get("institutionId")), String(formData.get("societyId")), rows, mode);
  if (String(formData.get("commit")) === "yes") {
    await commitRoster(actor, String(formData.get("institutionId")), String(formData.get("societyId")), preview, mode, await requestId());
  }
  return preview;
}

export async function createEventAction(formData: FormData) {
  const actor = await requireActor();
  const event = await createEvent(
    actor,
    String(formData.get("institutionId")),
    String(formData.get("societyId")),
    Object.fromEntries(formData),
    await requestId(),
  );
  redirect(`/i/${formData.get("slug")}/events/${event.id}`);
}

export async function eventAction(formData: FormData) {
  const actor = await requireActor();
  const institutionId = String(formData.get("institutionId"));
  const eventId = String(formData.get("eventId"));
  const action = String(formData.get("intent"));
  if (action === "duplicate") await duplicateEvent(actor, institutionId, eventId, await requestId());
  else if (action === "rotate") {
    const token = await rotateEventLink(actor, institutionId, eventId, await requestId());
    redirect(`/i/${formData.get("slug")}/events/${eventId}?tab=link&token=${encodeURIComponent(token)}`);
  } else {
    const result = await transitionEvent(actor, institutionId, eventId, action as "publish", await requestId());
    if (result.token) {
      redirect(`/i/${formData.get("slug")}/events/${eventId}?tab=link&token=${encodeURIComponent(result.token)}`);
    }
  }
  revalidatePath(`/i/${formData.get("slug")}/events/${eventId}`);
}

export async function uploadTemplateAction(formData: FormData) {
  const actor = await requireActor();
  const file = formData.get("file");
  if (!(file instanceof File)) throw new Error("Choose an .xlsx file.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const created = await createTemplateFromUpload(
    actor,
    String(formData.get("institutionId")),
    String(formData.get("societyId")),
    { name: file.name, bytes },
    await requestId(),
  );
  redirect(`/i/${formData.get("slug")}/templates/${created.version.id}`);
}

export async function approveTemplateAction(formData: FormData) {
  const actor = await requireActor();
  const versionId = String(formData.get("versionId"));
  const institutionId = String(formData.get("institutionId"));
  const columns = JSON.parse(String(formData.get("columns"))) as Parameters<typeof approveTemplateVersion>[3]["columns"];
  await approveTemplateVersion(
    actor,
    institutionId,
    versionId,
    {
      sheetName: String(formData.get("sheetName")),
      headerRow: Number(formData.get("headerRow")),
      dataStartRow: Number(formData.get("dataStartRow")),
      columns,
    },
    await requestId(),
  );
  const form = await generateFormFromTemplate(actor, institutionId, versionId, await requestId());
  await publishForm(actor, institutionId, form.id, await requestId());
  revalidatePath(`/i/${formData.get("slug")}/templates/${versionId}`);
}

export async function submitAttendanceAction(formData: FormData) {
  const actor = await requireActor();
  const answers: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION")) continue;
    if (!["token", "formVersionId", "idempotencyKey", "studentId"].includes(key)) answers[key] = value;
  }
  const result = await submitAttendance({
    actor,
    token: String(formData.get("token")),
    formVersionId: String(formData.get("formVersionId")),
    answers,
    idempotencyKey: String(formData.get("idempotencyKey")),
    requestId: await requestId(),
    forgedStudentId: String(formData.get("studentId") || "") || undefined,
  });
  redirect(`/me/receipts/${result.attendanceId}`);
}

export async function reviewAction(formData: FormData) {
  const actor = await requireActor();
  await reviewAttendance(
    actor,
    String(formData.get("institutionId")),
    String(formData.get("attendanceId")),
    String(formData.get("status")) as "APPROVED",
    String(formData.get("reason") || "") || undefined,
    await requestId(),
  );
  revalidatePath(`/i/${formData.get("slug")}/events/${formData.get("eventId")}`);
}

export async function exportAction(formData: FormData) {
  const actor = await requireActor();
  const job = await enqueueExport(
    actor,
    String(formData.get("institutionId")),
    String(formData.get("eventId")),
    ["APPROVED"],
    await requestId(),
  );
  await runExportJob(job.id, String(formData.get("institutionId")));
  revalidatePath(`/i/${formData.get("slug")}/events/${formData.get("eventId")}`);
}

export async function inspectTemplatePreview(bytes: Buffer, filename: string, headerRow: number) {
  const workbook = await inspectWorkbook(bytes, filename);
  const sheet = workbook.worksheets[0]!;
  return suggestMappings(headerValues(sheet, headerRow));
}

export async function updateEventAction(formData: FormData) {
  const actor = await requireActor();
  await updateEvent(actor, String(formData.get("institutionId")), String(formData.get("eventId")), Object.fromEntries(formData), await requestId());
  revalidatePath(`/i/${formData.get("slug")}/events/${formData.get("eventId")}`);
}

export async function bulkReviewAction(formData: FormData) {
  const actor = await requireActor();
  const ids = String(formData.get("attendanceIds") ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  await bulkReviewAttendance(
    actor,
    String(formData.get("institutionId")),
    ids,
    String(formData.get("status")) as "APPROVED",
    String(formData.get("reason") || "") || undefined,
    String(formData.get("confirm")) === "yes",
    await requestId(),
  );
  revalidatePath(`/i/${formData.get("slug")}/events/${formData.get("eventId")}`);
}

export async function reopenReviewAction(formData: FormData) {
  const actor = await requireActor();
  await reopenReview(actor, String(formData.get("institutionId")), String(formData.get("attendanceId")), await requestId());
  revalidatePath(`/i/${formData.get("slug")}/events/${formData.get("eventId")}`);
}

export async function correctAttendanceAction(formData: FormData) {
  const actor = await requireActor();
  const answers: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION")) continue;
    if (!["institutionId", "attendanceId", "eventId", "slug"].includes(key)) answers[key] = value;
  }
  await correctAttendance(actor, String(formData.get("institutionId")), String(formData.get("attendanceId")), answers, await requestId());
  revalidatePath(`/i/${formData.get("slug")}/events/${formData.get("eventId")}`);
}

export async function updateFormAction(formData: FormData) {
  const actor = await requireActor();
  const fields = JSON.parse(String(formData.get("fields"))) as Parameters<typeof updateDraftForm>[3];
  await updateDraftForm(actor, String(formData.get("institutionId")), String(formData.get("formVersionId")), fields, await requestId());
  revalidatePath(`/i/${formData.get("slug")}/forms/${formData.get("formVersionId")}`);
}

export async function publishFormAction(formData: FormData) {
  const actor = await requireActor();
  await publishFormVersion(actor, String(formData.get("institutionId")), String(formData.get("formVersionId")), await requestId());
  revalidatePath(`/i/${formData.get("slug")}/forms/${formData.get("formVersionId")}`);
}

export async function cloneFormAction(formData: FormData) {
  const actor = await requireActor();
  const clone = await cloneForm(actor, String(formData.get("institutionId")), String(formData.get("formVersionId")), await requestId());
  redirect(`/i/${formData.get("slug")}/forms/${clone.id}`);
}

export async function changePlanAction(formData: FormData) {
  const actor = await requireActor();
  await changeInstitutionPlan(
    actor.userId,
    String(formData.get("institutionId")),
    String(formData.get("planCode")) as "BASIC",
    await requestId(),
    String(formData.get("mode")) === "downgrade" ? "downgrade" : "upgrade",
  );
  revalidatePath(`/i/${formData.get("slug")}/plan`);
}

export async function assignPlanAction(formData: FormData) {
  const actor = await requireActor();
  await assignPlan(actor.userId, String(formData.get("institutionId")), String(formData.get("planCode")) as "FREE", await requestId(), actor.platformAdmin);
  revalidatePath("/platform/institutions");
}

export async function removeAdminAction(formData: FormData) {
  const actor = await requireActor();
  await removeInstitutionAdmin(actor, String(formData.get("institutionId")), String(formData.get("userId")), await requestId());
  revalidatePath(`/i/${formData.get("slug")}/members`);
}

export async function beginMfaAction() {
  const user = await requireSignedInUser();
  return beginMfaEnrollment(user.id);
}

export async function confirmMfaAction(formData: FormData) {
  const user = await requireSignedInUser();
  return confirmMfaEnrollment(user.id, String(formData.get("code")));
}

export async function verifyMfaAction(formData: FormData) {
  const actor = await requireActor({ allowPendingMfa: true });
  await verifyMfaChallenge(actor.userId, actor.sessionVersion, String(formData.get("code")));
  redirect("/workspaces");
}

export async function billingCheckoutAction(formData: FormData) {
  const actor = await requireActor();
  const checkout = await startSandboxCheckout(actor, String(formData.get("institutionId")), String(formData.get("interval")) === "ANNUAL" ? "ANNUAL" : "MONTHLY");
  redirect(checkout.checkoutUrl);
}

export async function confirmPaymentAction(formData: FormData) {
  const actor = await requireActor();
  await confirmManualPayment(actor, String(formData.get("institutionId")), String(formData.get("invoiceId")), await requestId());
  revalidatePath("/platform/billing");
}

export async function createInvoiceAction(formData: FormData) {
  const actor = await requireActor();
  await createManualInvoice(actor, String(formData.get("institutionId")), Number(formData.get("amountPkr")), String(formData.get("periodLabel")), await requestId());
  revalidatePath("/platform/billing");
}

export async function brandingAction(formData: FormData) {
  const actor = await requireActor();
  await saveBranding(
    actor,
    String(formData.get("institutionId")),
    {
      brandPrimary: String(formData.get("brandPrimary")),
      brandAccent: String(formData.get("brandAccent")),
      localeDefault: String(formData.get("localeDefault") || "en"),
    },
    await requestId(),
  );
  revalidatePath(`/i/${formData.get("slug")}/branding`);
}

export async function ticketAction(formData: FormData) {
  const actor = await requireActor();
  await createTicket(actor, String(formData.get("institutionId")), String(formData.get("subject")), String(formData.get("body")), await requestId());
  revalidatePath(`/i/${formData.get("slug")}/support`);
}

export async function ticketReplyAction(formData: FormData) {
  const actor = await requireActor();
  await replyTicket(actor, String(formData.get("institutionId")), String(formData.get("ticketId")), String(formData.get("body")));
  revalidatePath(`/i/${formData.get("slug")}/support`);
}

export async function savedFilterAction(formData: FormData) {
  const actor = await requireActor();
  await saveFilter(actor, String(formData.get("institutionId")), String(formData.get("name")), { status: String(formData.get("status") || "") });
  revalidatePath(`/i/${formData.get("slug")}/oversight`);
}

export async function apiCredentialAction(formData: FormData) {
  const actor = await requireActor();
  return issueApiCredential(actor, String(formData.get("institutionId")), String(formData.get("name")), await requestId());
}

export async function oidcAction(formData: FormData) {
  const actor = await requireActor();
  await configureOidc(
    actor,
    String(formData.get("institutionId")),
    String(formData.get("issuer")),
    String(formData.get("clientId")),
    String(formData.get("clientSecret")),
  );
  revalidatePath(`/i/${formData.get("slug")}/identity`);
}

export async function approveMappedTemplateAction(formData: FormData) {
  const actor = await requireActor();
  const versionId = String(formData.get("versionId"));
  const institutionId = String(formData.get("institutionId"));
  const columns = JSON.parse(String(formData.get("columns"))) as Array<{
    columnIndex: number;
    headerText: string;
    displayLabel: string;
    kind: ColumnKind;
    sourceKey?: string | null;
    required?: boolean;
  }>;
  await approveTemplateVersion(
    actor,
    institutionId,
    versionId,
    {
      sheetName: String(formData.get("sheetName")),
      headerRow: Number(formData.get("headerRow")),
      dataStartRow: Number(formData.get("dataStartRow")),
      columns,
    },
    await requestId(),
  );
  const form = await generateFormFromTemplate(actor, institutionId, versionId, await requestId());
  redirect(`/i/${formData.get("slug")}/forms/${form.id}`);
}

void fail;
void prisma;
void inspectWorkbook;
void headerValues;
void suggestMappings;
