import Link from "next/link";
import { AppHeader } from "@/components/shell";
import { requireActor } from "@/server/access";
import { forbidden } from "@/server/errors";
import { prisma } from "@/server/db";

export default async function PlatformHome() {
  const actor = await requireActor();
  if (!actor.platformAdmin) throw forbidden();
  const [institutions, plans] = await Promise.all([prisma.institution.count(), prisma.plan.count()]);
  return (
    <>
      <AppHeader title="Platform console" links={[{ href: "/platform/institutions", label: "Institutions" }]} />
      <main id="main" className="page">
        <div className="page-header">
          <p className="page-kicker">Platform</p>
          <h1>Service overview</h1>
        </div>
        <p className="muted">Platform administrators manage tenant lifecycle and plans. Student identities and attendance rows are out of routine scope.</p>
        <div className="grid grid-2">
          <article className="card">
            <h2>Institutions</h2>
            <p className="metric">{institutions}</p>
            <Link href="/platform/institutions">Manage tenants</Link>
          </article>
          <article className="card">
            <h2>Plans</h2>
            <p className="metric">{plans}</p>
            <p className="muted">seeded plans</p>
            <Link href="/pricing">View comparison</Link>
            {" · "}
            <Link href="/platform/billing">Billing</Link>
          </article>
        </div>
      </main>
    </>
  );
}
