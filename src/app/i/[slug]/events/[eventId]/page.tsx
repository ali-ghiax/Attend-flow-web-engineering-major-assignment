import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { institutionBySlug, requireActor, requireSocietyAccess } from "@/server/access";
import { withScope } from "@/server/db";
import { deriveEventView, formatInZone } from "@/server/time";
import { bulkReviewAction, correctAttendanceAction, eventAction, exportAction, reopenReviewAction, reviewAction, updateEventAction } from "@/app/actions";
import { notFound } from "next/navigation";
import { previewExport } from "@/domain/exports";
import { nextEventAction } from "@/domain/events";
import { participationRate } from "@/domain/analytics";
import { CopyButton } from "@/components/copy-button";
import Link from "next/link";

export default async function EventWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; eventId: string }>;
  searchParams: Promise<{ tab?: string; status?: string; token?: string }>;
}) {
  const { slug, eventId } = await params;
  const { tab = "overview", status, token } = await searchParams;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  const event = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.event.findFirst({
      where: { id: eventId, institutionId: institution.id },
      include: {
        society: true,
        links: { where: { active: true } },
        formVersion: { include: { fields: { orderBy: { sortOrder: "asc" } } } },
        attendance: { include: { student: true, receipt: true }, orderBy: { submittedAt: "desc" } },
        exportJobs: { orderBy: { createdAt: "desc" }, take: 10 },
      },
    }),
  );
  if (!event) notFound();
  await requireSocietyAccess(actor, institution.id, event.societyId);
  const view = deriveEventView(event);
  const exportPreview = tab === "reports" ? await previewExport(actor, institution.id, event.id, ["APPROVED"]) : null;
  const participation = tab === "overview" ? await participationRate(actor, institution.id, event.id) : null;
  const rows = status ? event.attendance.filter((row) => row.status === status) : event.attendance;
  const attendanceUrl = token ? `${process.env.APP_URL}/attend/${token}` : null;
  return (
    <>
      <AppHeader title={event.title} links={[{ href: `/i/${slug}/events`, label: "Events" }]} />
      <main id="main" className="page">
        <PageHeader
          kicker="Event workspace"
          title={event.title}
          description={<>{event.society.name} · <StatusBadge value={view} /> · {nextEventAction(event.status, view)}</>}
        />
        <nav className="tabs" aria-label="Event workspace">
          {["overview", "form", "link", "submissions", "reports", "activity"].map((item) => (
            <a key={item} href={`?tab=${item}`} aria-current={tab === item ? "page" : undefined}>
              {item === "link" ? "QR & Link" : item[0]!.toUpperCase() + item.slice(1)}
            </a>
          ))}
        </nav>
        {tab === "overview" ? (
          <section className="card">
            <p>{event.description || "No description."}</p>
            <p>Venue: {event.venue || "Not set"}</p>
            <p>Collection: {formatInZone(event.opensAt, institution.timezone)} to {formatInZone(event.closesAt, institution.timezone)}</p>
            <p>
              Approved participation: {participation?.approvedDistinct ?? 0} / {participation?.snapshotSize ?? 0}
              {participation?.rate == null ? " · rate unavailable because the published roster snapshot is empty" : ` · ${(participation.rate * 100).toFixed(1)}%`}
            </p>
            <p className="muted">{participation?.note}</p>
            {["DRAFT", "PAUSED"].includes(event.status) ? (
              <form action={updateEventAction}>
                <input type="hidden" name="institutionId" value={institution.id} />
                <input type="hidden" name="eventId" value={event.id} />
                <input type="hidden" name="slug" value={slug} />
                <label className="field">Title<input name="title" defaultValue={event.title} required /></label>
                <label className="field">Venue<input name="venue" defaultValue={event.venue} /></label>
                <label className="field">Starts<input name="startsAt" type="datetime-local" required /></label>
                <label className="field">Ends<input name="endsAt" type="datetime-local" required /></label>
                <label className="field">Opens<input name="opensAt" type="datetime-local" required /></label>
                <label className="field">Closes<input name="closesAt" type="datetime-local" required /></label>
                <button className="btn btn-secondary" type="submit">Save changes</button>
              </form>
            ) : null}
            <form action={eventAction} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input type="hidden" name="institutionId" value={institution.id} />
              <input type="hidden" name="eventId" value={event.id} />
              <input type="hidden" name="slug" value={slug} />
              {event.status === "DRAFT" ? <button className="btn btn-primary" name="intent" value="publish">Publish</button> : null}
              {event.status === "PUBLISHED" ? <button className="btn btn-secondary" name="intent" value="pause">Pause</button> : null}
              {event.status === "PAUSED" ? <button className="btn btn-primary" name="intent" value="resume">Resume</button> : null}
              {["PUBLISHED", "PAUSED"].includes(event.status) ? <button className="btn btn-secondary" name="intent" value="close">Close</button> : null}
              <button className="btn btn-secondary" name="intent" value="duplicate">Duplicate</button>
              <button className="btn btn-danger" name="intent" value="cancel">Cancel</button>
              <button className="btn btn-danger" name="intent" value="archive">Archive</button>
            </form>
          </section>
        ) : null}
        {tab === "form" ? (
          <section className="card">
            <h2>Pinned form</h2>
            {event.formVersion ? (
              <>
                <ul>
                  {event.formVersion.fields.map((field) => (
                    <li key={field.id}>{field.labelEn} · {field.fieldType} · export {field.exportColumn}{field.readOnly ? " · verified" : ""}</li>
                  ))}
                </ul>
                <Link href={`/i/${slug}/forms/${event.formVersion.id}`}>Open form builder</Link>
              </>
            ) : <p>No form is pinned. Approve a template to generate one.</p>}
          </section>
        ) : null}
        {tab === "link" ? (
          <section className="card">
            <h2>QR and link</h2>
            <p>Public URLs expose minimal event information. A QR grants no permissions.</p>
            {attendanceUrl ? (
              <>
                <p>Current attendance URL:</p>
                <p><a href={`/attend/${token}`}>{attendanceUrl}</a></p>
                <CopyButton value={attendanceUrl} label="Copy link" />
                <p>
                  <a href={`/api/events/${event.id}/qr?token=${encodeURIComponent(token!)}&format=png`}>Download PNG</a>
                  {" · "}
                  <a href={`/api/events/${event.id}/qr?token=${encodeURIComponent(token!)}&format=svg`}>Download SVG</a>
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img alt="Event attendance QR code" src={`/api/events/${event.id}/qr?token=${encodeURIComponent(token!)}&format=png`} width={180} height={180} />
              </>
            ) : event.links[0] ? (
              <p>An active link exists (hint {event.links[0].tokenHint}…). Rotate the link to display a new URL and QR. Seeded local tokens are listed in docs/local-login.md.</p>
            ) : <p>Publish the event to create a link.</p>}
            <form action={eventAction}>
              <input type="hidden" name="institutionId" value={institution.id} />
              <input type="hidden" name="eventId" value={event.id} />
              <input type="hidden" name="slug" value={slug} />
              <button className="btn btn-danger" name="intent" value="rotate">Rotate link</button>
            </form>
          </section>
        ) : null}
        {tab === "submissions" ? (
          <section className="card table-wrap">
            <form method="get">
              <input type="hidden" name="tab" value="submissions" />
              <label className="field">Status
                <select name="status" defaultValue={status}>
                  <option value="">All</option>
                  <option>PENDING</option>
                  <option>APPROVED</option>
                  <option>REJECTED</option>
                  <option>FLAGGED</option>
                </select>
              </label>
              <button className="btn btn-secondary" type="submit">Filter</button>
            </form>
            <form action={bulkReviewAction} className="card">
              <h2>Bulk review</h2>
              <input type="hidden" name="institutionId" value={institution.id} />
              <input type="hidden" name="eventId" value={event.id} />
              <input type="hidden" name="slug" value={slug} />
              <label className="field">Attendance IDs, comma separated
                <input name="attendanceIds" defaultValue={rows.map((row) => row.id).join(",")} />
              </label>
              <label className="field">Rejection reason<input name="reason" /></label>
              <label><input type="checkbox" name="confirm" value="yes" /> I confirm this scoped bulk action</label>
              <button className="btn btn-primary" name="status" value="APPROVED">Approve selected</button>
              <button className="btn btn-danger" name="status" value="REJECTED">Reject selected</button>
            </form>
            <table>
              <thead><tr><th>Student</th><th>Registration</th><th>Status</th><th>Submitted</th><th>Review</th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.student.fullName}</td>
                    <td>{row.student.registrationNumber}</td>
                    <td><StatusBadge value={row.status} /></td>
                    <td>{formatInZone(row.submittedAt, institution.timezone)}</td>
                    <td>
                      <form action={reviewAction} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <input type="hidden" name="institutionId" value={institution.id} />
                        <input type="hidden" name="attendanceId" value={row.id} />
                        <input type="hidden" name="eventId" value={event.id} />
                        <input type="hidden" name="slug" value={slug} />
                        <button className="btn btn-primary" name="status" value="APPROVED">Approve</button>
                        <button className="btn btn-secondary" name="status" value="FLAGGED">Flag</button>
                        <input name="reason" placeholder="Rejection reason" />
                        <button className="btn btn-danger" name="status" value="REJECTED">Reject</button>
                      </form>
                      <form action={reopenReviewAction}>
                        <input type="hidden" name="institutionId" value={institution.id} />
                        <input type="hidden" name="attendanceId" value={row.id} />
                        <input type="hidden" name="eventId" value={event.id} />
                        <input type="hidden" name="slug" value={slug} />
                        <button className="btn btn-secondary" type="submit">Reopen review</button>
                      </form>
                      <form action={correctAttendanceAction}>
                        <input type="hidden" name="institutionId" value={institution.id} />
                        <input type="hidden" name="attendanceId" value={row.id} />
                        <input type="hidden" name="eventId" value={event.id} />
                        <input type="hidden" name="slug" value={slug} />
                        {event.formVersion?.fields.filter((field) => !field.readOnly).map((field) => (
                          <label className="field" key={field.id}>{field.labelEn}
                            <input name={field.stableKey} defaultValue={String((row.answersJson as Record<string, string>)[field.stableKey] ?? "")} />
                          </label>
                        ))}
                        <button className="btn btn-secondary" type="submit">Save correction</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
        {tab === "reports" ? (
          <section className="card">
            <h2>Official export</h2>
            <p>Default official reports include approved rows only. Current preview: {exportPreview?.rowCount ?? 0} {(exportPreview?.rowCount ?? 0) === 1 ? "row" : "rows"}. Statuses: APPROVED.</p>
            <form action={exportAction}>
              <input type="hidden" name="institutionId" value={institution.id} />
              <input type="hidden" name="eventId" value={event.id} />
              <input type="hidden" name="slug" value={slug} />
              <button className="btn btn-primary" type="submit">Generate approved workbook</button>
            </form>
            <ul>
              {event.exportJobs.map((job) => (
                <li key={job.id}>
                  {job.status} · {job.rowCount ?? 0} rows · {job.checksumSha256 ?? "pending"}
                  {job.resultFileId ? <> · <a href={`/api/files/${job.resultFileId}`}>Download</a></> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {tab === "activity" ? (
          <section className="card">
            <p>Audit entries for this workspace are listed on the audit page.</p>
            <a href={`/i/${slug}/audit`}>Open audit</a>
          </section>
        ) : null}
      </main>
    </>
  );
}
