import { AppHeader, PageHeader } from "@/components/shell";
import { requireActor } from "@/server/access";
import { MfaEnroll } from "@/components/mfa-enroll";
import { verifyMfaAction } from "@/app/actions";

export default async function MfaPage() {
  const actor = await requireActor({ allowPendingMfa: true });
  return (
    <>
      <AppHeader title="Security" links={[{ href: "/workspaces", label: "Workspaces" }, { href: "/account/sessions", label: "Sessions" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Account" title="Multi-factor authentication" description="Privileged production accounts require an authenticator app and recovery codes." />
        {actor.mfaEnabled && !actor.mfaVerified ? (
          <form className="card" action={verifyMfaAction}>
            <label className="field">Authenticator or recovery code<input name="code" required /></label>
            <button className="btn btn-primary" type="submit">Verify</button>
          </form>
        ) : (
          <MfaEnroll />
        )}
      </main>
    </>
  );
}
