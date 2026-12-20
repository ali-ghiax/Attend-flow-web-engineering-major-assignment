import { PublicHeader } from "@/components/shell";
import { resolveInvitation } from "@/domain/invitations";
import { acceptInviteAction } from "@/app/actions";
import { auth } from "@/server/auth";
import Link from "next/link";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invitation = await resolveInvitation(token);
  const session = await auth();
  return (
    <>
      <PublicHeader />
      <main id="main" className="page">
        <div className="card">
          <p className="page-kicker">Workspace access</p>
          <h1>Invitation</h1>
          {!invitation ? <p>This invitation is invalid.</p> : null}
          {invitation ? (
            <>
              <p>
                {invitation.institution.name} invited {invitation.email} as {invitation.kind.replaceAll("_", " ").toLowerCase()}.
              </p>
              <p className="muted">Status: {invitation.status}</p>
              {session?.user ? (
                <form action={acceptInviteAction}>
                  <input type="hidden" name="token" value={token} />
                  <button className="btn btn-primary" type="submit">
                    Accept invitation
                  </button>
                </form>
              ) : (
                <Link className="btn btn-primary" href={`/sign-in?returnTo=/invite/${token}`}>
                  Sign in to accept
                </Link>
              )}
            </>
          ) : null}
        </div>
      </main>
    </>
  );
}
