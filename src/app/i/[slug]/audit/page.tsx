import { AppHeader, PageHeader } from "@/components/shell";
import { institutionBySlug, requireActor } from "@/server/access";
import { withScope } from "@/server/db";

export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { slug } = await params;
  const { q } = await searchParams;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  const entries = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.auditEntry.findMany({
      where: { institutionId: institution.id, action: q ? { contains: q, mode: "insensitive" } : undefined },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  );
  return (
    <>
      <AppHeader title="Audit" links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Protection" title="Audit history" description="Recent workspace actions, resources, and request identifiers." />
        <form method="get" className="card">
          <label className="field">Filter action<input name="q" defaultValue={q} /></label>
          <button className="btn btn-secondary" type="submit">Search</button>
        </form>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Time (UTC)</th><th>Action</th><th>Resource</th><th>Request</th></tr></thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{entry.createdAt.toISOString()}</td>
                  <td>{entry.action}</td>
                  <td>{entry.resourceType}</td>
                  <td>{entry.requestId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </>
  );
}
