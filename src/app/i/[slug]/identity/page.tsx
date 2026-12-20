import { AppHeader, PageHeader } from "@/components/shell";
import { institutionBySlug, requireActor, requireInstitutionAdmin } from "@/server/access";
import { oidcAction } from "@/app/actions";
import { ApiCredentialForm } from "@/components/api-credential-form";
import { featureEnabled } from "@/server/env";
import { notFound } from "next/navigation";

export default async function IdentityPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!featureEnabled("FEATURE_OIDC") && !featureEnabled("FEATURE_ROSTER_API")) notFound();
  const { slug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  await requireInstitutionAdmin(actor, institution.id);
  return (
    <>
      <AppHeader title="Identity" links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Identity" title="University identity and import API" description="Local OIDC and roster credentials stay scoped to this institution." />
        {featureEnabled("FEATURE_OIDC") ? (
          <form className="card" action={oidcAction}>
            <h2>OIDC</h2>
            <p>Live campus issuers stay disabled. A localhost issuer can be enabled for the local test identity provider.</p>
            <input type="hidden" name="institutionId" value={institution.id} />
            <input type="hidden" name="slug" value={slug} />
            <label className="field">Issuer<input name="issuer" defaultValue="http://localhost:3000/dev/idp" /></label>
            <label className="field">Client ID<input name="clientId" defaultValue="attendflow-local" /></label>
            <label className="field">Client secret<input name="clientSecret" type="password" /></label>
            <button className="btn btn-primary" type="submit">Save connection</button>
          </form>
        ) : null}
        {featureEnabled("FEATURE_ROSTER_API") ? <ApiCredentialForm institutionId={institution.id} /> : null}
      </main>
    </>
  );
}
