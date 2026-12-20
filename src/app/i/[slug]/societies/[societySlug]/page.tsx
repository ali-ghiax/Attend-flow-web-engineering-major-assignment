import Link from "next/link";
import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { institutionBySlug, requireActor, requireSocietyAccess } from "@/server/access";
import { withScope } from "@/server/db";
import { archiveSocietyAction, assignCoordinatorAction, inviteAction, removeCoordinatorAction } from "@/app/actions";
import { notFound } from "next/navigation";

export default async function SocietyDetailPage({
  params,
}: {
  params: Promise<{ slug: string; societySlug: string }>;
}) {
  const { slug, societySlug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  const society = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.society.findFirst({
      where: { institutionId: institution.id, slug: societySlug },
      include: { assignments: { include: { user: true } }, memberships: true },
    }),
  );
  if (!society) notFound();
  await requireSocietyAccess(actor, institution.id, society.id);
  return (
    <>
      <AppHeader title={society.name} links={[{ href: `/i/${slug}/societies`, label: "Societies" }]} />
      <main id="main" className="page">
        <PageHeader
          kicker="Society"
          title={society.name}
          description={<><StatusBadge value={society.status} /> · {society.memberships.length} roster rows</>}
          actions={
            <div className="inline-actions">
              <Link className="btn btn-primary" href={`/i/${slug}/societies/${societySlug}/roster`}>Roster</Link>
              <Link className="btn btn-secondary" href={`/i/${slug}/events?society=${society.id}`}>Events</Link>
            </div>
          }
        />
        <form className="card" action={inviteAction}>
          <h2>Invite coordinator</h2>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="societyId" value={society.id} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="kind" value="COORDINATOR" />
          <label className="field">Email<input name="email" type="email" required /></label>
          <button className="btn btn-primary" type="submit">Send invitation</button>
        </form>
        <form className="card" action={assignCoordinatorAction} style={{ marginTop: "1rem" }}>
          <h2>Assign existing account</h2>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="societyId" value={society.id} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="societySlug" value={societySlug} />
          <label className="field">Coordinator email<input name="email" type="email" required /></label>
          <button className="btn btn-secondary" type="submit">Assign</button>
        </form>
        <div className="card table-wrap" style={{ marginTop: "1rem" }}>
          <h2>Coordinators</h2>
          <table>
            <thead><tr><th>Email</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {society.assignments.map((assignment) => (
                <tr key={assignment.id}>
                  <td>{assignment.user.email}</td>
                  <td><StatusBadge value={assignment.status} /></td>
                  <td>
                    {assignment.status === "ACTIVE" ? (
                      <form action={removeCoordinatorAction}>
                        <input type="hidden" name="institutionId" value={institution.id} />
                        <input type="hidden" name="societyId" value={society.id} />
                        <input type="hidden" name="userId" value={assignment.userId} />
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="societySlug" value={societySlug} />
                        <button className="btn btn-danger" type="submit">Remove and revoke sessions</button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form className="card" action={archiveSocietyAction} style={{ marginTop: "1rem" }}>
          <h2>Archive society</h2>
          <p>Archiving blocks new events and roster changes. Historical attendance remains available to authorised reviewers.</p>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="societyId" value={society.id} />
          <input type="hidden" name="slug" value={slug} />
          <button className="btn btn-danger" type="submit">Archive society</button>
        </form>
      </main>
    </>
  );
}
