import { AppHeader, PageHeader } from "@/components/shell";
import { institutionBySlug, requireActor, requireInstitutionAdmin } from "@/server/access";
import { withScope } from "@/server/db";
import { yearMonthInZone } from "@/server/time";
import { listPlans } from "@/domain/plans";
import { billingCheckoutAction, changePlanAction } from "@/app/actions";
import { featureEnabled } from "@/server/env";

export default async function PlanPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  await requireInstitutionAdmin(actor, institution.id);
  const plans = await listPlans();
  const data = await withScope({ userId: actor.userId, institutionId: institution.id }, async (tx) => {
    const subscription = await tx.subscription.findFirst({
      where: { institutionId: institution.id },
      include: { plan: true },
      orderBy: { createdAt: "desc" },
    });
    const usage = await tx.usagePeriod.findUnique({
      where: { institutionId_yearMonth: { institutionId: institution.id, yearMonth: yearMonthInZone(new Date(), institution.timezone) } },
    });
    const history = await tx.usagePeriod.findMany({ where: { institutionId: institution.id }, orderBy: { yearMonth: "desc" }, take: 12 });
    return { subscription, usage, history };
  });
  return (
    <>
      <AppHeader title="Plan" links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Subscription" title="Plan and usage" description="Students never pay. Course mode records plan changes without opening a live checkout." />
        <div className="card">
          <p>Current plan: {data.subscription?.plan.name ?? "None"}</p>
          <p>Events published this month: {data.usage?.eventsPublished ?? 0} / {data.subscription?.plan.maxEventsPerMonth ?? 0}</p>
          <p>Accepted submissions this month: {data.usage?.submissionsAccepted ?? 0} / {data.subscription?.plan.maxSubmissionsPerMonth ?? 0}</p>
          {data.subscription?.scheduledPlanId ? <p>A downgrade is scheduled for the next period. Existing records stay available.</p> : null}
          <p className="muted">Students never pay. Course mode records plan changes without opening a live checkout.</p>
        </div>
        <div className="grid grid-2" style={{ marginTop: "1rem" }}>
          {plans.map((plan) => (
            <article className="card" key={plan.id}>
              <p className="page-kicker">{plan.name}</p>
              <p className="metric">PKR {plan.monthlyPricePkr.toLocaleString("en-PK")}</p>
              <form action={changePlanAction}>
                <input type="hidden" name="institutionId" value={institution.id} />
                <input type="hidden" name="slug" value={slug} />
                <input type="hidden" name="planCode" value={plan.code} />
                <button className="btn btn-secondary" name="mode" value="upgrade" type="submit">Upgrade now</button>
                <button className="btn btn-secondary" name="mode" value="downgrade" type="submit">Schedule downgrade</button>
              </form>
            </article>
          ))}
        </div>
        {featureEnabled("FEATURE_BILLING") ? (
          <form className="card" action={billingCheckoutAction} style={{ marginTop: "1rem" }}>
            <h2>Sandbox checkout</h2>
            <p>Access is never granted from a browser success redirect. A signed webhook or manual confirmation is required.</p>
            <input type="hidden" name="institutionId" value={institution.id} />
            <label className="field">Interval
              <select name="interval"><option>MONTHLY</option><option>ANNUAL</option></select>
            </label>
            <button className="btn btn-primary" type="submit">Start sandbox checkout</button>
          </form>
        ) : null}
        <div className="card table-wrap" style={{ marginTop: "1rem" }}>
          <h2>Period history</h2>
          <table>
            <thead><tr><th>Month</th><th>Events</th><th>Submissions</th></tr></thead>
            <tbody>
              {data.history.map((period) => (
                <tr key={period.id}><td>{period.yearMonth}</td><td>{period.eventsPublished}</td><td>{period.submissionsAccepted}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </>
  );
}
