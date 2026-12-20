import { AppHeader, PageHeader } from "@/components/shell";
import { requireActor } from "@/server/access";
import { prisma } from "@/server/db";
import { revokeSessionAction } from "@/app/actions";

export default async function SessionsPage() {
  const actor = await requireActor();
  const sessions = await prisma.session.findMany({
    where: { userId: actor.userId },
    orderBy: { lastSeenAt: "desc" },
  });
  return (
    <>
      <AppHeader title="Account" links={[{ href: "/workspaces", label: "Workspaces" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Account" title="Sessions" description="Revoking a session signs that browser out immediately." />
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Created</th>
                <th>Expires</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td>{session.createdAt.toISOString()}</td>
                  <td>{session.expires.toISOString()}</td>
                  <td>
                    <form action={revokeSessionAction}>
                      <input type="hidden" name="sessionId" value={session.id} />
                      <button className="btn btn-danger" type="submit">
                        Revoke
                      </button>
                    </form>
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
