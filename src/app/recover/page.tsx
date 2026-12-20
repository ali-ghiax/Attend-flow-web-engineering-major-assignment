import { PublicHeader } from "@/components/shell";
import { signInAction } from "@/app/actions";

export default function RecoverPage() {
  return (
    <>
      <PublicHeader />
      <main id="main" className="page auth-wrap">
        <div className="card auth-card">
          <p className="page-kicker">Account recovery</p>
          <h1>Recover access</h1>
          <p>AttendFlow uses one-time email links. Request a new link for the verified address on your account.</p>
          <form action={signInAction}>
            <input type="hidden" name="returnTo" value="/workspaces" />
            <label className="field">Email<input name="email" type="email" required /></label>
            <button className="btn btn-primary" type="submit">Send recovery link</button>
          </form>
        </div>
      </main>
    </>
  );
}
