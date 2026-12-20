import Link from "next/link";
import { AppHeader, EmptyState, PageHeader, StatusBadge } from "@/components/shell";
import { loadWorkspaces, requireActor } from "@/server/access";
import { bindStudentByEmail } from "@/domain/roster";

export default async function WorkspacesPage() {
  const actor = await requireActor();
  await bindStudentByEmail(actor.userId, actor.email);
  const workspaces = await loadWorkspaces(actor);
  return (
    <>
      <AppHeader title={actor.email} links={[{ href: "/me", label: "Student portal" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Signed in" title="Workspaces" description="Open an institution, society, or student portal assigned to this account." />
        {actor.platformAdmin ? (
          <p>
            <Link className="btn btn-primary" href="/platform">
              Platform console
            </Link>
          </p>
        ) : null}
        <section className="grid grid-2">
          {workspaces.memberships.map((item) => (
            <article className="card" key={item.id}>
              <h2>{item.institution.name}</h2>
              <p className="muted">Institution administrator · <StatusBadge value={item.institution.status} /></p>
              <Link className="btn btn-primary" href={`/i/${item.institution.slug}`}>Open workspace</Link>
            </article>
          ))}
          {workspaces.assignments.map((item) => (
            <article className="card" key={item.id}>
              <h2>{item.society.name}</h2>
              <p className="muted">
                Coordinator · {item.society.institution.name}
              </p>
              <Link className="btn btn-primary" href={`/i/${item.society.institution.slug}/societies/${item.society.slug}`}>Open society</Link>
            </article>
          ))}
          {workspaces.students.map((item) => (
            <article className="card" key={item.id}>
              <h2>{item.fullName}</h2>
              <p className="muted">
                Student {item.registrationNumber} · {item.institution.name}
              </p>
              <Link className="btn btn-secondary" href="/me">Open student portal</Link>
            </article>
          ))}
        </section>
        {workspaces.memberships.length + workspaces.assignments.length + workspaces.students.length === 0 && !actor.platformAdmin ? (
          <EmptyState title="No workspace yet" body="Accept an invitation or ask an administrator to bind your verified email." />
        ) : null}
      </main>
    </>
  );
}
