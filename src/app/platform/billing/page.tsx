import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { requireActor } from "@/server/access";
import { forbidden, notFound } from "@/server/errors";
import { withScope } from "@/server/db";
import { confirmPaymentAction, createInvoiceAction } from "@/app/actions";
import { featureEnabled } from "@/server/env";

export default async function PlatformBillingPage() {
  if (!featureEnabled("FEATURE_BILLING")) notFound();
  const actor = await requireActor();
  if (!actor.platformAdmin) throw forbidden();
  const institutions = await withScope({ userId: actor.userId, platformAdmin: true }, (tx) =>
    tx.institution.findMany({ orderBy: { name: "asc" } }),
  );
  const invoices = [];
  for (const institution of institutions) {
    const rows = await withScope({ userId: actor.userId, institutionId: institution.id, platformAdmin: true }, (tx) =>
      tx.billingInvoice.findMany({ where: { institutionId: institution.id }, orderBy: { issuedAt: "desc" } }),
    );
    invoices.push(...rows);
  }
  return (
    <>
      <AppHeader title="Billing" links={[{ href: "/platform", label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Billing" title="Institutional invoicing" description="Access is never granted from a browser success redirect." />
        <form className="card" action={createInvoiceAction}>
          <label className="field">Institution
            <select name="institutionId">
              {institutions.map((institution) => <option key={institution.id} value={institution.id}>{institution.name}</option>)}
            </select>
          </label>
          <label className="field">Amount PKR<input name="amountPkr" type="number" required /></label>
          <label className="field">Period<input name="periodLabel" required /></label>
          <button className="btn btn-primary" type="submit">Issue invoice</button>
        </form>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Number</th><th>Amount</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>{invoice.number}</td>
                  <td>{invoice.amountPkr}</td>
                  <td><StatusBadge value={invoice.status} /></td>
                  <td>
                    {invoice.status !== "PAID" ? (
                      <form action={confirmPaymentAction}>
                        <input type="hidden" name="institutionId" value={invoice.institutionId} />
                        <input type="hidden" name="invoiceId" value={invoice.id} />
                        <button className="btn btn-secondary" type="submit">Confirm payment</button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </>
  );
}
