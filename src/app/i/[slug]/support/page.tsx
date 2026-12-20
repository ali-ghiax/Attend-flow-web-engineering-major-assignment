import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { institutionBySlug, requireActor, requireInstitutionAdmin } from "@/server/access";
import { withScope } from "@/server/db";
import { ticketAction, ticketReplyAction } from "@/app/actions";
import { featureEnabled } from "@/server/env";
import { notFound } from "next/navigation";

export default async function SupportPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!featureEnabled("FEATURE_SUPPORT")) notFound();
  const { slug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  await requireInstitutionAdmin(actor, institution.id);
  const tickets = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.supportTicket.findMany({ where: { institutionId: institution.id }, include: { replies: true }, orderBy: { createdAt: "desc" } }),
  );
  return (
    <>
      <AppHeader title="Support" links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Support" title="Priority support" description="Open a ticket and keep replies inside this workspace." />
        <form className="card" action={ticketAction}>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="slug" value={slug} />
          <label className="field">Subject<input name="subject" required /></label>
          <label className="field">Message<textarea name="body" required /></label>
          <button className="btn btn-primary" type="submit">Open ticket</button>
        </form>
        {tickets.map((ticket) => (
          <article className="card" key={ticket.id} style={{ marginTop: "1rem" }}>
            <h2>{ticket.subject}</h2>
            <p><StatusBadge value={ticket.status} /></p>
            <ul>{ticket.replies.map((reply) => <li key={reply.id}>{reply.body}</li>)}</ul>
            <form action={ticketReplyAction}>
              <input type="hidden" name="institutionId" value={institution.id} />
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="ticketId" value={ticket.id} />
              <label className="field">Reply<textarea name="body" required /></label>
              <button className="btn btn-secondary" type="submit">Send reply</button>
            </form>
          </article>
        ))}
      </main>
    </>
  );
}
