import Link from "next/link";
import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { institutionBySlug, organiserScope, requireActor, societyFilter } from "@/server/access";
import { withScope } from "@/server/db";
import { deriveEventView, formatInZone } from "@/server/time";
import { createEventAction } from "@/app/actions";

export default async function EventsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ society?: string; status?: string; view?: string }>;
}) {
  const { slug } = await params;
  const filters = await searchParams;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  const scope = await organiserScope(actor, institution.id);
  const data = await withScope({ userId: actor.userId, institutionId: institution.id }, async (tx) => {
    const societies = await tx.society.findMany({
      where: { institutionId: institution.id, status: "ACTIVE", id: societyFilter(scope) as never },
    });
    const events = await tx.event.findMany({
      where: {
        institutionId: institution.id,
        societyId: societyFilter(scope, filters.society) as never,
        status: filters.status ? (filters.status as never) : undefined,
      },
      include: { society: true },
      orderBy: { startsAt: "asc" },
    });
    const forms = await tx.formVersion.findMany({ where: { institutionId: institution.id, status: "PUBLISHED" } });
    return { societies, events, forms };
  });
  return (
    <>
      <AppHeader title={institution.name} links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader
          kicker="Event operations"
          title={filters.view === "calendar" ? "Event calendar" : "Events"}
          description="Create drafts, filter by society or status, and open a workspace for review and export."
        />
        <nav className="tabs" aria-label="Event views">
          <Link href={`/i/${slug}/events`} aria-current={filters.view === "calendar" ? undefined : "page"}>List</Link>
          <Link href={`/i/${slug}/events?view=calendar`} aria-current={filters.view === "calendar" ? "page" : undefined}>Calendar</Link>
        </nav>
        <form className="card" method="get">
          <label className="field">Society
            <select name="society" defaultValue={filters.society}>
              <option value="">All</option>
              {data.societies.map((society) => <option key={society.id} value={society.id}>{society.name}</option>)}
            </select>
          </label>
          <label className="field">Status
            <select name="status" defaultValue={filters.status}>
              <option value="">All</option>
              <option>DRAFT</option>
              <option>PUBLISHED</option>
              <option>PAUSED</option>
              <option>CLOSED</option>
            </select>
          </label>
          <button className="btn btn-secondary" type="submit">Apply filters</button>
        </form>
        <form className="card" action={createEventAction} style={{ margin: "1rem 0" }}>
          <h2>Create event</h2>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="slug" value={slug} />
          <label className="field">Society
            <select name="societyId" required>
              {data.societies.map((society) => <option key={society.id} value={society.id}>{society.name}</option>)}
            </select>
          </label>
          <label className="field">Title<input name="title" required /></label>
          <label className="field">Venue<input name="venue" /></label>
          <label className="field">Starts<input name="startsAt" type="datetime-local" required /></label>
          <label className="field">Ends<input name="endsAt" type="datetime-local" required /></label>
          <label className="field">Opens<input name="opensAt" type="datetime-local" required /></label>
          <label className="field">Closes<input name="closesAt" type="datetime-local" required /></label>
          <label className="field">Published form
            <select name="formVersionId">
              <option value="">Select later</option>
              {data.forms.map((form) => <option key={form.id} value={form.id}>{form.id}</option>)}
            </select>
          </label>
          <button className="btn btn-primary" type="submit">Create draft</button>
        </form>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Title</th><th>Society</th><th>Window</th><th>View</th></tr></thead>
            <tbody>
              {data.events.map((event) => (
                <tr key={event.id}>
                  <td><Link href={`/i/${slug}/events/${event.id}`}>{event.title}</Link></td>
                  <td>{event.society.name}</td>
                  <td>{formatInZone(event.opensAt, institution.timezone)} – {formatInZone(event.closesAt, institution.timezone)}</td>
                  <td><StatusBadge value={deriveEventView(event)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </>
  );
}
