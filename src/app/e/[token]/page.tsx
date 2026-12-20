import { PublicHeader } from "@/components/shell";
import { resolvePublicEvent } from "@/domain/events";
import Link from "next/link";

export default async function PublicEventPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { event, view } = await resolvePublicEvent(token);
  return (
    <>
      <PublicHeader />
      <main id="main" className="page">
        <div className="card">
          <p className="page-kicker">Public event</p>
          <h1>{event.title}</h1>
          <p>{event.society.name}</p>
          <p className="muted">Status: {view}. Sign in to submit an attendance claim.</p>
          <Link className="btn btn-primary" href={`/attend/${token}`}>Continue</Link>
        </div>
      </main>
    </>
  );
}
