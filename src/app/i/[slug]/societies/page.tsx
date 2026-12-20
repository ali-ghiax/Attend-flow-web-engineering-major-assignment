import Link from "next/link";
import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { institutionBySlug, organiserScope, requireActor, societyFilter } from "@/server/access";
import { withScope } from "@/server/db";
import { createSocietyAction } from "@/app/actions";

export default async function SocietiesPage({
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
  const scope = await organiserScope(actor, institution.id);
  const societies = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.society.findMany({
      where: {
        institutionId: institution.id,
        id: societyFilter(scope) as never,
        name: q ? { contains: q, mode: "insensitive" } : undefined,
      },
      orderBy: { name: "asc" },
    }),
  );
  return (
    <>
      <AppHeader title={institution.name} links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Organisation" title="Societies" description="Verified society workspaces, coordinators, and roster ownership." />
        <form className="card" method="get">
          <label className="field">Search<input name="q" defaultValue={q} /></label>
          <button className="btn btn-secondary" type="submit">Filter</button>
        </form>
        {scope.kind === "admin" ? (
        <form className="card" action={createSocietyAction} style={{ margin: "1rem 0" }}>
          <h2>Create society</h2>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="slug" value={slug} />
          <label className="field">Name<input name="name" required /></label>
          <label className="field">Description<textarea name="description" /></label>
          <button className="btn btn-primary" type="submit">Create</button>
        </form>
        ) : null}
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {societies.map((society) => (
                <tr key={society.id}>
                  <td>{society.name}</td>
                  <td><StatusBadge value={society.status} /></td>
                  <td><Link className="btn btn-secondary" href={`/i/${slug}/societies/${society.slug}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </>
  );
}
