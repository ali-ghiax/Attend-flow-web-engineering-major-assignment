import { createHmac, timingSafeEqual } from "node:crypto";
import { hashToken, randomToken } from "@/server/crypto";
import { prisma, withScope } from "@/server/db";
import { forbidden, invalid, notFound, unauthorized } from "@/server/errors";
import { writeAudit } from "@/server/audit";
import { featureEnabled, getEnv } from "@/server/env";
import type { Actor } from "@/server/actor";
import { requireInstitutionAdmin } from "@/server/policy";
import { previewRoster, commitRoster, parseRosterCsv } from "@/domain/roster";
import { activePlan } from "@/domain/plans";

function requireFlag(flag: Parameters<typeof featureEnabled>[0]) {
  if (!featureEnabled(flag)) throw notFound();
}

export async function createManualInvoice(actor: Actor, institutionId: string, amountPkr: number, periodLabel: string, requestId: string) {
  requireFlag("FEATURE_BILLING");
  if (!actor.platformAdmin) throw forbidden();
  return withScope({ userId: actor.userId, institutionId, platformAdmin: true }, async (tx) => {
    const invoice = await tx.billingInvoice.create({
      data: {
        institutionId,
        number: `INV-${Date.now()}`,
        amountPkr,
        status: "OPEN",
        periodLabel,
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "billing.invoice.create",
      resourceType: "BillingInvoice",
      resourceId: invoice.id,
      requestId,
    });
    return invoice;
  });
}

export async function confirmManualPayment(actor: Actor, institutionId: string, invoiceId: string, requestId: string) {
  requireFlag("FEATURE_BILLING");
  if (!actor.platformAdmin) throw forbidden();
  return withScope({ userId: actor.userId, institutionId, platformAdmin: true }, async (tx) => {
    const invoice = await tx.billingInvoice.findFirst({ where: { id: invoiceId, institutionId } });
    if (!invoice) throw notFound();
    if (invoice.status === "PAID") return invoice;
    const payment = await tx.billingPayment.create({
      data: {
        institutionId,
        invoiceId,
        provider: "manual",
        providerRef: `manual:${invoiceId}`,
        amountPkr: invoice.amountPkr,
        status: "CONFIRMED",
      },
    });
    await tx.billingInvoice.update({
      where: { id: invoiceId },
      data: { status: "PAID", paidAt: new Date(), confirmedById: actor.userId },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "billing.payment.confirm",
      resourceType: "BillingPayment",
      resourceId: payment.id,
      requestId,
    });
    return payment;
  });
}

export async function startSandboxCheckout(actor: Actor, institutionId: string, interval: "MONTHLY" | "ANNUAL") {
  requireFlag("FEATURE_BILLING");
  if (getEnv().BILLING_LIVE) throw forbidden("Live billing is disabled.");
  await requireInstitutionAdmin(actor, institutionId);
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const subscription = await tx.subscription.findFirst({ where: { institutionId }, include: { plan: true } });
    if (!subscription) throw notFound();
    const discount = interval === "ANNUAL" ? subscription.plan.annualDiscountBps : 0;
    const monthly = subscription.plan.monthlyPricePkr;
    const amountPkr = interval === "ANNUAL" ? Math.round(monthly * 12 * (1 - discount / 10000)) : monthly;
    const invoice = await tx.billingInvoice.create({
      data: {
        institutionId,
        number: `SBX-${Date.now()}`,
        amountPkr,
        status: "OPEN",
        periodLabel: interval,
      },
    });
    return { invoice, checkoutUrl: `/i/billing/sandbox/${invoice.id}` };
  });
}

export function signSandboxPayload(payload: string) {
  return createHmac("sha256", getEnv().DOWNLOAD_SIGNING_SECRET).update(payload).digest("hex");
}

export async function processBillingWebhook(rawBody: string, signature: string) {
  requireFlag("FEATURE_BILLING");
  const expected = signSandboxPayload(rawBody);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) throw unauthorized("Invalid webhook signature.");
  const event = JSON.parse(rawBody) as { id: string; type: string; invoiceId: string; institutionId: string; created: number };
  const existing = await prisma.billingWebhookEvent.findUnique({
    where: { provider_eventId: { provider: "sandbox", eventId: event.id } },
  });
  if (existing?.processedAt) return { duplicate: true };
  await prisma.billingWebhookEvent.upsert({
    where: { provider_eventId: { provider: "sandbox", eventId: event.id } },
    update: {},
    create: { provider: "sandbox", eventId: event.id, payloadJson: event },
  });
  if (event.type !== "invoice.paid") {
    await prisma.billingWebhookEvent.update({
      where: { provider_eventId: { provider: "sandbox", eventId: event.id } },
      data: { processedAt: new Date() },
    });
    return { ignored: true };
  }
  await withScope({ institutionId: event.institutionId, platformAdmin: true }, async (tx) => {
    const invoice = await tx.billingInvoice.findFirst({ where: { id: event.invoiceId, institutionId: event.institutionId } });
    if (!invoice) throw notFound();
    if (invoice.status !== "PAID") {
      await tx.billingPayment.create({
        data: {
          institutionId: event.institutionId,
          invoiceId: invoice.id,
          provider: "sandbox",
          providerRef: event.id,
          amountPkr: invoice.amountPkr,
          status: "CONFIRMED",
        },
      });
      await tx.billingInvoice.update({ where: { id: invoice.id }, data: { status: "PAID", paidAt: new Date() } });
    }
  });
  await prisma.billingWebhookEvent.update({
    where: { provider_eventId: { provider: "sandbox", eventId: event.id } },
    data: { processedAt: new Date() },
  });
  return { processed: true };
}

export async function saveBranding(actor: Actor, institutionId: string, input: { brandPrimary: string; brandAccent: string; localeDefault: string }, requestId: string) {
  requireFlag("FEATURE_BRANDING");
  await requireInstitutionAdmin(actor, institutionId);
  const plan = await withScope({ userId: actor.userId, institutionId }, (tx) => activePlan(tx, institutionId));
  if (!plan.customBranding) throw forbidden("Custom branding requires the Enterprise plan.");
  if (!/^#[0-9A-Fa-f]{6}$/.test(input.brandPrimary) || !/^#[0-9A-Fa-f]{6}$/.test(input.brandAccent)) {
    throw invalid("Use six-digit hex colours.");
  }
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const institution = await tx.institution.update({
      where: { id: institutionId },
      data: input,
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "branding.update",
      resourceType: "Institution",
      resourceId: institutionId,
      requestId,
    });
    return institution;
  });
}

export async function createTicket(actor: Actor, institutionId: string, subject: string, body: string, requestId: string) {
  requireFlag("FEATURE_SUPPORT");
  await requireInstitutionAdmin(actor, institutionId);
  const plan = await withScope({ userId: actor.userId, institutionId }, (tx) => activePlan(tx, institutionId));
  if (!plan.prioritySupport) throw forbidden("Priority support requires the Enterprise plan.");
  return withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const ticket = await tx.supportTicket.create({
      data: {
        institutionId,
        createdById: actor.userId,
        subject,
        replies: { create: { authorId: actor.userId, body } },
      },
    });
    await writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "support.create",
      resourceType: "SupportTicket",
      resourceId: ticket.id,
      requestId,
    });
    return ticket;
  });
}

export async function replyTicket(actor: Actor, institutionId: string, ticketId: string, body: string) {
  requireFlag("FEATURE_SUPPORT");
  await requireInstitutionAdmin(actor, institutionId);
  return withScope({ userId: actor.userId, institutionId }, (tx) =>
    tx.supportTicketReply.create({ data: { ticketId, authorId: actor.userId, body } }),
  );
}

export async function saveFilter(actor: Actor, institutionId: string, name: string, queryJson: object) {
  requireFlag("FEATURE_OVERSIGHT");
  const plan = await withScope({ userId: actor.userId, institutionId }, (tx) => activePlan(tx, institutionId));
  if (!plan.advancedAnalytics) throw forbidden("Saved filters require Professional or Enterprise.");
  return withScope({ userId: actor.userId, institutionId }, (tx) =>
    tx.savedFilter.create({ data: { institutionId, ownerUserId: actor.userId, name, queryJson } }),
  );
}

export async function issueApiCredential(actor: Actor, institutionId: string, name: string, requestId: string) {
  requireFlag("FEATURE_ROSTER_API");
  await requireInstitutionAdmin(actor, institutionId);
  const token = randomToken(24);
  const credential = await withScope({ userId: actor.userId, institutionId }, (tx) =>
    tx.apiCredential.create({
      data: { institutionId, name, keyHash: hashToken(token), scopes: ["roster.import"] },
    }),
  );
  await withScope({ userId: actor.userId, institutionId }, (tx) =>
    writeAudit(tx, {
      institutionId,
      actorUserId: actor.userId,
      action: "api.credential.create",
      resourceType: "ApiCredential",
      resourceId: credential.id,
      requestId,
    }),
  );
  return { credential, token };
}

export async function importRosterWithCredential(authorization: string | null, societyId: string, csv: string, idempotencyKey: string) {
  requireFlag("FEATURE_ROSTER_API");
  const token = authorization?.replace(/^Bearer\s+/i, "") ?? "";
  if (!token) throw unauthorized();
  const credential = await prisma.apiCredential.findUnique({ where: { keyHash: hashToken(token) } });
  if (!credential || credential.revokedAt || !credential.scopes.includes("roster.import")) throw unauthorized();
  const actor: Actor = {
    userId: credential.id,
    email: "api@attendflow.local",
    name: credential.name,
    platformAdmin: false,
    sessionVersion: 1,
    mfaEnabled: false,
    mfaVerified: true,
  };
  const existing = await withScope({ institutionId: credential.institutionId }, (tx) =>
    tx.idempotencyRecord.findUnique({
      where: { institutionId_actorKey_key: { institutionId: credential.institutionId, actorKey: actor.userId, key: idempotencyKey } },
    }),
  );
  if (existing) return existing.responseJson;
  const society = await withScope({ institutionId: credential.institutionId }, (tx) =>
    tx.society.findFirst({ where: { id: societyId, institutionId: credential.institutionId, status: "ACTIVE" } }),
  );
  if (!society) throw notFound();
  const rows = parseRosterCsv(csv);
  const preview = await previewRoster(actor, credential.institutionId, societyId, rows, "create", { skipActorCheck: true });
  if (preview.some((row) => row.errors.length > 0)) {
    throw invalid("The roster import has row errors.", preview);
  }
  const imported = await commitRoster(actor, credential.institutionId, societyId, preview, "create", idempotencyKey, { skipActorCheck: true });
  const response = { importId: imported.id, rows: preview.length };
  await withScope({ institutionId: credential.institutionId }, (tx) =>
    tx.idempotencyRecord.create({
      data: {
        institutionId: credential.institutionId,
        actorKey: actor.userId,
        key: idempotencyKey,
        requestHash: hashToken(csv),
        responseJson: response,
      },
    }),
  );
  await withScope({ institutionId: credential.institutionId }, (tx) =>
    tx.apiCredential.update({ where: { id: credential.id }, data: { lastUsedAt: new Date() } }),
  );
  return response;
}

export async function configureOidc(actor: Actor, institutionId: string, issuer: string, clientId: string, clientSecret: string) {
  requireFlag("FEATURE_OIDC");
  await requireInstitutionAdmin(actor, institutionId);
  return withScope({ userId: actor.userId, institutionId }, (tx) =>
    tx.oidcConnection.upsert({
      where: { institutionId },
      update: { issuer, clientId, clientSecretEnc: clientSecret, enabled: issuer.includes("localhost") || issuer.includes("127.0.0.1") },
      create: {
        institutionId,
        issuer,
        clientId,
        clientSecretEnc: clientSecret,
        enabled: issuer.includes("localhost") || issuer.includes("127.0.0.1"),
      },
    }),
  );
}

void commitRoster;
