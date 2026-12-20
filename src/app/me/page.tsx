import Link from "next/link";
import { AppHeader, EmptyState, PageHeader, StatusBadge } from "@/components/shell";
import { requireActor, loadWorkspaces } from "@/server/access";
import { withScope } from "@/server/db";
import { deriveEventView, formatInZone } from "@/server/time";

export default async function StudentHome() {
  const actor = await requireActor();
  const workspaces = await loadWorkspaces(actor);
  const profiles = workspaces.students;
  const cards = [];
  for (const profile of profiles) {
    const data = await withScope({ userId: actor.userId, institutionId: profile.institutionId }, async (tx) => {
      const memberships = await tx.societyMembership.findMany({ where: { studentProfileId: profile.id, status: "ACTIVE" } });
      const events = await tx.event.findMany({
        where: { societyId: { in: memberships.map((item) => item.societyId) }, status: { in: ["PUBLISHED", "PAUSED"] } },
        include: { links: { where: { active: true } }, society: true },
      });
      const history = await tx.attendanceRecord.findMany({
        where: { studentProfileId: profile.id },
        include: { event: true, receipt: true },
        orderBy: { submittedAt: "desc" },
      });
      return { events, history };
    });
    cards.push({ profile, ...data });
  }
  return (
    <>
      <AppHeader title="Student portal" links={[{ href: "/workspaces", label: "Workspaces" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Student portal" title="Your events" description="Open events from an organiser QR or link. A receipt confirms a digital claim, not physical presence." />
        {cards.length === 0 ? <EmptyState title="No verified profile" body="Ask your society to add your institutional email, then sign in again." /> : null}
        {cards.map((card) => (
          <section key={card.profile.id} className="card">
            <h2>{card.profile.institution.name}</h2>
            <p>Registration {card.profile.registrationNumber}</p>
            <h3>Eligible events</h3>
            <ul className="record-list">
              {card.events.map((event) => (
                <li key={event.id}>
                  <strong>{event.title}</strong>
                  <p className="muted">{event.society.name} · <StatusBadge value={deriveEventView(event)} /> · {formatInZone(event.opensAt, event.timezone)}</p>
                  {event.links[0] ? <p className="muted">Use the organiser QR or link to submit.</p> : null}
                </li>
              ))}
            </ul>
            <h3>History</h3>
            <ul className="record-list">
              {card.history.map((row) => (
                <li key={row.id}>
                  <Link href={`/me/receipts/${row.id}`}>{row.event.title}</Link>
                  <p className="muted"><StatusBadge value={row.status} /> · {row.receipt?.receiptCode}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </>
  );
}
