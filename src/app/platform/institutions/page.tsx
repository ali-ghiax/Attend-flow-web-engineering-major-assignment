import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { requireActor } from "@/server/access";
import { forbidden } from "@/server/errors";
import { withScope } from "@/server/db";
import { createInstitutionAction, setInstitutionStatusAction } from "@/app/actions";

export default async function PlatformInstitutionsPage() {
  const actor = await requireActor();
  if (!actor.platformAdmin) throw forbidden();
  const institutions = await withScope({ userId: actor.userId, platformAdmin: true }, (tx) =>
    tx.institution.findMany({ orderBy: { name: "asc" }, include: { subscriptions: { include: { plan: true } } } }),
  );
  return (
    <>
      <AppHeader title="Platform console" links={[{ href: "/platform", label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Platform" title="Institutions" description="Create tenants and manage lifecycle without opening student attendance rows." />
        <form className="card" action={createInstitutionAction} style={{ marginBottom: "1rem" }}>
          <h2>Create workspace</h2>
          <label className="field">Name<input name="name" required /></label>
          <label className="field">Slug<input name="slug" required pattern="[a-z0-9-]+" /></label>
          <label className="field">Timezone<input name="timezone" defaultValue="Asia/Karachi" required /></label>
          <button className="btn btn-primary" type="submit">Create</button>
        </form>
        <div className="card table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Slug</th><th>Status</th><th>Plan</th><th>Lifecycle</th></tr>
            </thead>
            <tbody>
              {institutions.map((institution) => (
                <tr key={institution.id}>
                  <td>{institution.name}</td>
                  <td>{institution.slug}</td>
                  <td><StatusBadge value={institution.status} /></td>
                  <td>{institution.subscriptions[0]?.plan.name ?? "None"}</td>
                  <td>
                    <form action={setInstitutionStatusAction} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <input type="hidden" name="institutionId" value={institution.id} />
                      <button className="btn btn-secondary" name="status" value="SUSPENDED" type="submit">Suspend</button>
                      <button className="btn btn-secondary" name="status" value="ACTIVE" type="submit">Activate</button>
                      <button className="btn btn-danger" name="status" value="ARCHIVED" type="submit">Archive</button>
                    </form>
                    <p className="muted">Suspending blocks new activity and keeps historical records.</p>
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
