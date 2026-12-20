import Link from "next/link";
import { PublicHeader } from "@/components/shell";
import { listPlans } from "@/domain/plans";

export default async function HomePage() {
  const plans = await listPlans().catch(() => []);
  return (
    <>
      <PublicHeader />
      <main id="main" className="page">
        <section className="hero">
          <p className="page-kicker">University event attendance for Pakistan</p>
          <h1>Collect attendance claims and export the workbook your office already uses.</h1>
          <p>
            AttendFlow gives each institution a workspace, verified society rosters, authenticated student
            submissions, organiser review and Excel exports that keep the approved template. A QR code opens
            the form. It does not prove physical presence.
          </p>
          <div className="hero-actions">
            <Link className="btn btn-secondary" href="/sign-in">
              Sign in
            </Link>
            <Link className="btn btn-header" href="/pricing">
              Compare plans
            </Link>
          </div>
        </section>
        <section className="grid grid-3">
          {plans.map((plan) => (
            <article className="card" key={plan.id}>
              <p className="page-kicker">{plan.name}</p>
              <p className="metric">PKR {plan.monthlyPricePkr.toLocaleString("en-PK")}</p>
              <p className="muted">per organisation / month</p>
              <p className="muted">
                {plan.maxActiveSocieties} {plan.maxActiveSocieties === 1 ? "society" : "societies"} · {plan.maxEventsPerMonth} events · {plan.maxSubmissionsPerMonth} submissions
              </p>
            </article>
          ))}
        </section>
      </main>
    </>
  );
}
