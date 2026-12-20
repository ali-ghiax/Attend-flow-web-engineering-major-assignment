import Link from "next/link";
import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { institutionBySlug, requireActor } from "@/server/access";
import { withScope } from "@/server/db";
import { uploadTemplateAction } from "@/app/actions";

export default async function TemplatesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  const data = await withScope({ userId: actor.userId, institutionId: institution.id }, async (tx) => ({
    templates: await tx.workbookTemplate.findMany({ where: { institutionId: institution.id }, include: { versions: true } }),
    societies: await tx.society.findMany({ where: { institutionId: institution.id, status: "ACTIVE" } }),
  }));
  return (
    <>
      <AppHeader title="Templates" links={[{ href: `/i/${slug}`, label: "Overview" }]} />
      <main id="main" className="page">
        <PageHeader
          kicker="Reporting"
          title="Workbook templates"
          description="Supported layout: optional decorative title rows, one header row, then data. Encrypted files, macros, formulas and duplicate headers are rejected."
        />
        <form className="card" action={uploadTemplateAction}>
          <input type="hidden" name="institutionId" value={institution.id} />
          <input type="hidden" name="slug" value={slug} />
          <label className="field">Society
            <select name="societyId">{data.societies.map((society) => <option key={society.id} value={society.id}>{society.name}</option>)}</select>
          </label>
          <label className="field">Workbook<input type="file" name="file" accept=".xlsx" required /></label>
          <button className="btn btn-primary" type="submit">Upload</button>
        </form>
        <div className="card" style={{ marginTop: "1rem" }}>
          {data.templates.map((template) => (
            <p key={template.id} className="inline-actions">
              <strong>{template.name}</strong> <StatusBadge value={template.status} />
              {template.versions[0] ? <Link className="btn btn-secondary" href={`/i/${slug}/templates/${template.versions[0].id}`}>Open version</Link> : null}
            </p>
          ))}
        </div>
      </main>
    </>
  );
}
