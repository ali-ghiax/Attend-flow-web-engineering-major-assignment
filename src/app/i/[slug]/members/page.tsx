import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { institutionBySlug, requireActor, requireInstitutionAdmin } from "@/server/access";
import { withScope } from "@/server/db";
import { inviteAction, removeAdminAction } from "@/app/actions";

export default async function MembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  await requireInstitutionAdmin(actor, institution.id);
  const members = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.institutionMembership.findMany({ where: { institutionId: institution.id }, include: { user: true } }),
  );
  return (
    <>
      <AppHeader title="Administrators" links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Access" title="Institution administrators" description="Invite or remove administrators for this workspace." />
        <form className="card" action={inviteAction}>
          <h2>Invite administrator</h2>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="kind" value="INSTITUTION_ADMIN" />
          <label className="field">Email<input name="email" type="email" required /></label>
          <button className="btn btn-primary" type="submit">Send invitation</button>
        </form>
        <div className="card table-wrap" style={{ marginTop: "1rem" }}>
          <table>
            <thead><tr><th>Email</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id}>
                  <td>{member.user.email}</td>
                  <td><StatusBadge value={member.status} /></td>
                  <td>
                    {member.status === "ACTIVE" ? (
                      <form action={removeAdminAction}>
                        <input type="hidden" name="institutionId" value={institution.id} />
                        <input type="hidden" name="userId" value={member.userId} />
                        <input type="hidden" name="slug" value={slug} />
                        <button className="btn btn-danger" type="submit">Remove administrator</button>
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
