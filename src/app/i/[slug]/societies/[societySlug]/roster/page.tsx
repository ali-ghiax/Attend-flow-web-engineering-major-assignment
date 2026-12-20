import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { institutionBySlug, requireActor, requireSocietyAccess } from "@/server/access";
import { withScope } from "@/server/db";
import { upsertStudentAction } from "@/app/actions";
import { notFound } from "next/navigation";
import { RosterImportForm } from "@/components/roster-import-form";

export default async function RosterPage({
  params,
}: {
  params: Promise<{ slug: string; societySlug: string }>;
}) {
  const { slug, societySlug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  const data = await withScope({ userId: actor.userId, institutionId: institution.id }, async (tx) => {
    const society = await tx.society.findFirst({ where: { institutionId: institution.id, slug: societySlug } });
    if (!society) return null;
    const memberships = await tx.societyMembership.findMany({
      where: { societyId: society.id },
      include: { student: true },
      orderBy: { student: { registrationNumber: "asc" } },
    });
    return { society, memberships };
  });
  if (!data) notFound();
  await requireSocietyAccess(actor, institution.id, data.society.id);
  return (
    <>
      <AppHeader title="Roster" links={[{ href: `/i/${slug}/societies/${societySlug}`, label: "Society" }]} />
      <main id="main" className="page">
        <PageHeader
          kicker="Eligibility"
          title={`Roster · ${data.society.name}`}
          description="Add verified students manually or preview a CSV before committing."
          actions={<a className="btn btn-secondary" href="/api/roster/example">Download example CSV</a>}
        />
        <form className="card" action={upsertStudentAction}>
          <h2>Manual entry</h2>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="societyId" value={data.society.id} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="societySlug" value={societySlug} />
          <label className="field">Registration number<input name="registrationNumber" required /></label>
          <label className="field">Full name<input name="fullName" required /></label>
          <label className="field">Verified email<input name="verifiedEmail" type="email" required /></label>
          <label className="field">Department<input name="department" required /></label>
          <label className="field">Status
            <select name="status" defaultValue="ACTIVE">
              <option>ACTIVE</option>
              <option>INACTIVE</option>
              <option>SUSPENDED</option>
              <option>EXPIRED</option>
            </select>
          </label>
          <button className="btn btn-primary" type="submit">Save student</button>
        </form>
        <RosterImportForm institutionId={institution.id} societyId={data.society.id} />
        <div className="card table-wrap" style={{ marginTop: "1rem" }}>
          <table>
            <thead><tr><th>Registration</th><th>Name</th><th>Email</th><th>Department</th><th>Status</th></tr></thead>
            <tbody>
              {data.memberships.map((row) => (
                <tr key={row.id}>
                  <td>{row.student.registrationNumber}</td>
                  <td>{row.student.fullName}</td>
                  <td>{row.student.verifiedEmail}</td>
                  <td>{row.student.department}</td>
                  <td><StatusBadge value={row.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </>
  );
}
