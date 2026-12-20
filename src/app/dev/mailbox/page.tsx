import { listCaughtMail } from "@/server/mail";
import { PublicHeader } from "@/components/shell";
import { notFound } from "next/navigation";

export default async function MailboxPage() {
  if (process.env.MAIL_MODE !== "catcher" || process.env.ALLOW_DEMO_SEED !== "true") notFound();
  const messages = await listCaughtMail();
  return (
    <>
      <PublicHeader />
      <main id="main" className="page">
        <div className="page-header">
          <p className="page-kicker">Local development</p>
          <h1>Local mailbox</h1>
          <p className="muted">This page is unavailable in production. Messages are stored under var/mail.</p>
        </div>
        {messages.length === 0 ? <div className="card">No messages yet.</div> : null}
        {messages.map((message) => (
          <article className="card" key={message.id} style={{ marginBottom: "1rem" }}>
            <h2>{message.subject}</h2>
            <p className="muted">
              To {message.to} · {message.receivedAt}
            </p>
            <pre style={{ whiteSpace: "pre-wrap" }}>{message.text}</pre>
          </article>
        ))}
      </main>
    </>
  );
}
