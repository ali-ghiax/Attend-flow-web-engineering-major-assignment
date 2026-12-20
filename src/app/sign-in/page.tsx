import { PublicHeader } from "@/components/shell";
import { signInAction } from "@/app/actions";
import { safeReturnPath } from "@/server/redirects";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string; error?: string }>;
}) {
  const params = await searchParams;
  const returnTo = safeReturnPath(params.returnTo, "/workspaces");
  return (
    <>
      <PublicHeader />
      <main id="main" className="page auth-wrap">
        <div className="card auth-card">
          <p className="page-kicker">Secure access</p>
          <h1>Sign in</h1>
          <p>Enter your verified email. AttendFlow sends a one-time link that expires in 15 minutes.</p>
          {params.error ? <div className="banner banner-error">Sign-in could not be completed. Request a new link.</div> : null}
          <form action={signInAction}>
            <input type="hidden" name="returnTo" value={returnTo} />
            <input type="hidden" name="callbackUrl" value={returnTo} />
            <label className="field">
              Email
              <input name="email" type="email" required autoComplete="email" />
            </label>
            <button className="btn btn-primary" type="submit">
              Email me a sign-in link
            </button>
          </form>
          <p className="muted">
            Local development: open <a href="/dev/mailbox">the mailbox</a> after requesting a link.
          </p>
        </div>
      </main>
    </>
  );
}
