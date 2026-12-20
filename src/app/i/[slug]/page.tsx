import Link from "next/link";
import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { institutionBySlug, requireActor } from "@/server/access";
import { withScope } from "@/server/db";
import { yearMonthInZone } from "@/server/time";
import { updateInstitutionAction } from "@/app/actions";
import { institutionDashboard } from "@/domain/analytics";
import { featureEnabled } from "@/server/env";

export default async function InstitutionHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  const stats = await institutionDashboard(actor, institution.id);
  const usage = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.usagePeriod.findUnique({
      where: { institutionId_yearMonth: { institutionId: institution.id, yearMonth: yearMonthInZone(new Date(), institution.timezone) } },
    }),
  );
  const links = [
    { href: `/i/${slug}/societies`, label: "Societies" },
    { href: `/i/${slug}/events`, label: "Events" },
    { href: `/i/${slug}/templates`, label: "Templates" },
    { href: `/i/${slug}/plan`, label: "Plan" },
    { href: `/i/${slug}/audit`, label: "Audit" },
  ];
  if (stats.scope.kind === "admin") links.splice(1, 0, { href: `/i/${slug}/members`, label: "Admins" });
  if (featureEnabled("FEATURE_BRANDING")) links.push({ href: `/i/${slug}/branding`, label: "Branding" });
  if (featureEnabled("FEATURE_SUPPORT")) links.push({ href: `/i/${slug}/support`, label: "Support" });
  if (featureEnabled("FEATURE_OVERSIGHT")) links.push({ href: `/i/${slug}/oversight`, label: "Oversight" });
  if (featureEnabled("FEATURE_OIDC") || featureEnabled("FEATURE_ROSTER_API")) links.push({ href: `/i/${slug}/identity`, label: "Identity" });
  return (
    <>
      <AppHeader title={institution.name} links={links} />
      <main id="main" className="page">
        <PageHeader
          kicker="Institution workspace"
          title={institution.name}
          description={<>Timezone {institution.timezone} · <StatusBadge value={institution.status} /></>}
        />
        <div className="grid grid-3">
          <article className="card stat-card"><h2>Active societies</h2><p className="metric">{stats.societies}</p></article>
          <article className="card stat-card"><h2>Events</h2><p className="metric">{stats.events}</p></article>
          <article className="card stat-card"><h2>Eligible members</h2><p className="metric">{stats.eligible}</p></article>
          <article className="card stat-card"><h2>Pending reviews</h2><p className="metric">{stats.pending}</p></article>
          <article className="card stat-card"><h2>Approved</h2><p className="metric">{stats.approved}</p></article>
          <article className="card stat-card"><h2>Rejected</h2><p className="metric">{stats.rejected}</p></article>
        </div>
        <p className="muted">Usage this month: {usage?.eventsPublished ?? 0} {(usage?.eventsPublished ?? 0) === 1 ? "publication" : "publications"}, {usage?.submissionsAccepted ?? 0} accepted {(usage?.submissionsAccepted ?? 0) === 1 ? "submission" : "submissions"}.</p>
        {stats.scope.kind === "admin" ? (
          <form className="card" action={updateInstitutionAction} style={{ marginTop: "1rem" }}>
            <h2>Workspace profile</h2>
            <input type="hidden" name="institutionId" value={institution.id} />
            <input type="hidden" name="slug" value={slug} />
            <label className="field">Name<input name="name" defaultValue={institution.name} /></label>
            <label className="field">Timezone<input name="timezone" defaultValue={institution.timezone} /></label>
            <button className="btn btn-primary" type="submit">Save profile</button>
          </form>
        ) : null}
        <p><Link className="btn btn-secondary" href={`/i/${slug}/societies`}>Manage societies</Link></p>
      </main>
    </>
  );
}
