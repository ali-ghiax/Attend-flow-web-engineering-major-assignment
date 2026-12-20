import { AppHeader, PageHeader } from "@/components/shell";
import { institutionBySlug, requireActor, requireInstitutionAdmin } from "@/server/access";
import { brandingAction } from "@/app/actions";
import { featureEnabled } from "@/server/env";
import { notFound } from "next/navigation";

export default async function BrandingPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!featureEnabled("FEATURE_BRANDING") && !featureEnabled("FEATURE_I18N")) notFound();
  const { slug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  await requireInstitutionAdmin(actor, institution.id);
  return (
    <>
      <AppHeader title="Branding" links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page" dir={institution.localeDefault === "ur" ? "rtl" : "ltr"}>
        <PageHeader kicker="Workspace" title="Branding and locale" description="Preview colours stay local to this institution." />
        <form className="card" action={brandingAction}>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="slug" value={slug} />
          <label className="field">Primary colour<input name="brandPrimary" defaultValue={institution.brandPrimary} /></label>
          <label className="field">Accent colour<input name="brandAccent" defaultValue={institution.brandAccent} /></label>
          <label className="field">Default locale
            <select name="localeDefault" defaultValue={institution.localeDefault}>
              <option value="en">English</option>
              <option value="ur">Urdu</option>
            </select>
          </label>
          <button className="btn btn-primary" type="submit">Save branding</button>
        </form>
        <form className="card" action={brandingAction}>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="brandPrimary" value="#0B1F3A" />
          <input type="hidden" name="brandAccent" value="#0F766E" />
          <input type="hidden" name="localeDefault" value="en" />
          <button className="btn btn-secondary" type="submit">Reset branding</button>
        </form>
        <section className="card" style={{ borderColor: institution.brandAccent }}>
          <h2>Preview</h2>
          <p style={{ color: institution.brandPrimary }}>AttendFlow workspace preview</p>
        </section>
      </main>
    </>
  );
}
