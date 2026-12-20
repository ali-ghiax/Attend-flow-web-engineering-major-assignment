import { PublicHeader } from "@/components/shell";
import { listPlans } from "@/domain/plans";

export default async function PricingPage() {
  const plans = await listPlans();
  return (
    <>
      <PublicHeader />
      <main id="main" className="page">
        <div className="page-header">
          <p className="page-kicker">Plans</p>
          <h1>Proposed plans</h1>
          <p className="muted">Prices are editable proposals in PKR per organisation. Students never pay. Higher tiers inherit lower-tier features.</p>
        </div>
        <div className="grid grid-2">
          {plans.map((plan) => (
            <article className="card" key={plan.id}>
              <p className="page-kicker">{plan.name}</p>
              <p className="metric">PKR {plan.monthlyPricePkr.toLocaleString("en-PK")}</p>
              <p className="muted">Monthly</p>
              <p>{plan.maxActiveSocieties} active {plan.maxActiveSocieties === 1 ? "society" : "societies"}</p>
              <p>{plan.maxEventsPerMonth} events / month</p>
              <p>{plan.maxSubmissionsPerMonth} accepted submissions / month</p>
              <p className="muted">
                {[
                  plan.customTemplates ? "Custom Excel templates" : "Built-in workbook",
                  plan.advancedAnalytics ? "Advanced analytics" : "Basic reporting",
                  plan.multipleAdmins ? "Multiple admins" : "Core admin roles",
                  plan.customBranding ? "Custom branding" : null,
                  plan.prioritySupport ? "Priority support" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </article>
          ))}
        </div>
      </main>
    </>
  );
}
