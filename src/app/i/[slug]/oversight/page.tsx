import { AppHeader, PageHeader } from "@/components/shell";
import { institutionBySlug, requireActor, requireInstitutionAdmin } from "@/server/access";
import { withScope } from "@/server/db";
import { savedFilterAction } from "@/app/actions";
import { featureEnabled } from "@/server/env";
import { notFound } from "next/navigation";

export default async function OversightPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!featureEnabled("FEATURE_OVERSIGHT")) notFound();
  const { slug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  await requireInstitutionAdmin(actor, institution.id);
  const data = await withScope({ userId: actor.userId, institutionId: institution.id }, async (tx) => ({
    filters: await tx.savedFilter.findMany({ where: { institutionId: institution.id, ownerUserId: actor.userId } }),
    societies: await tx.society.findMany({
      where: { institutionId: institution.id },
      include: { events: { include: { attendance: true } } },
    }),
  }));
  return (
    <>
      <AppHeader title="Oversight" links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Oversight" title="Society comparison" description="Event volume and approved attendance across societies in this institution." />
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Society</th><th>Events</th><th>Approved</th></tr></thead>
            <tbody>
              {data.societies.map((society) => (
                <tr key={society.id}>
                  <td>{society.name}</td>
                  <td>{society.events.length}</td>
                  <td>{society.events.reduce((sum, event) => sum + event.attendance.filter((row) => row.status === "APPROVED").length, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form className="card" action={savedFilterAction}>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="slug" value={slug} />
          <label className="field">Filter name<input name="name" required /></label>
          <label className="field">Status<input name="status" /></label>
          <button className="btn btn-primary" type="submit">Save filter</button>
        </form>
        <ul>{data.filters.map((filter) => <li key={filter.id}>{filter.name}</li>)}</ul>
      </main>
    </>
  );
}
