import { AppHeader, PageHeader, StatusBadge } from "@/components/shell";
import { FormEditor } from "@/components/form-editor";
import { institutionBySlug, requireActor } from "@/server/access";
import { withScope } from "@/server/db";
import { cloneFormAction } from "@/app/actions";
import { notFound } from "next/navigation";

export default async function FormBuilderPage({ params }: { params: Promise<{ slug: string; formVersionId: string }> }) {
  const { slug, formVersionId } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  const version = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.formVersion.findFirst({
      where: { id: formVersionId, institutionId: institution.id },
      include: { fields: { orderBy: { sortOrder: "asc" } }, attendance: { take: 1 } },
    }),
  );
  if (!version) notFound();
  return (
    <>
      <AppHeader title="Form builder" links={[{ href: `/i/${slug}/templates`, label: "Templates" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Form builder" title={`Form version ${version.versionNumber}`} description={<>Status <StatusBadge value={version.status} />. Changing a label never changes the export column identity.</>} />
        {version.attendance.length > 0 || version.status !== "DRAFT" ? (
          <form action={cloneFormAction} className="card" style={{ marginBottom: "1rem" }}>
            <input type="hidden" name="institutionId" value={institution.id} />
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="formVersionId" value={version.id} />
            <button className="btn btn-secondary" type="submit">Clone into a new draft</button>
          </form>
        ) : null}
        <FormEditor
          institutionId={institution.id}
          slug={slug}
          formVersionId={version.id}
          status={version.status}
          fields={version.fields.map((field) => ({
            stableKey: field.stableKey,
            labelEn: field.labelEn,
            labelUr: field.labelUr,
            helpTextEn: field.helpTextEn,
            fieldType: field.fieldType,
            required: field.required,
            readOnly: field.readOnly,
            sortOrder: field.sortOrder,
            minLength: field.minLength,
            maxLength: field.maxLength,
            choices: Array.isArray(field.choicesJson) ? field.choicesJson.map(String) : [],
            exportColumn: field.exportColumn,
          }))}
        />
      </main>
    </>
  );
}
