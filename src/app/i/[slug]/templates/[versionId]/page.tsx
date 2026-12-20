import { AppHeader, PageHeader } from "@/components/shell";
import { institutionBySlug, requireActor } from "@/server/access";
import { withScope } from "@/server/db";
import { notFound } from "next/navigation";
import { getPrivateObject } from "@/server/storage";
import { headerValues, inspectWorkbook, suggestMappings } from "@/domain/templates";
import { TemplateMapper } from "@/components/template-mapper";

export default async function TemplateVersionPage({
  params,
}: {
  params: Promise<{ slug: string; versionId: string }>;
}) {
  const { slug, versionId } = await params;
  const actor = await requireActor();
  const institution = await institutionBySlug(actor, slug);
  const version = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.templateVersion.findFirst({ where: { id: versionId, institutionId: institution.id }, include: { columns: true, template: true } }),
  );
  if (!version) notFound();
  const file = await withScope({ userId: actor.userId, institutionId: institution.id }, (tx) =>
    tx.storedFile.findUnique({ where: { id: version.originalFileId } }),
  );
  const bytes = file ? await getPrivateObject(file.objectKey) : null;
  const workbook = bytes ? await inspectWorkbook(bytes, "template.xlsx") : null;
  const sheet = workbook?.getWorksheet(version.sheetName) ?? workbook?.worksheets[0];
  const suggestions = sheet ? suggestMappings(headerValues(sheet, version.headerRow)) : [];
  return (
    <>
      <AppHeader title={version.template.name} links={[{ href: `/i/${slug}/templates`, label: "Templates" }]} />
      <main id="main" className="page">
        <PageHeader kicker="Template mapping" title="Map workbook" description={`Checksum ${version.checksumSha256}. Original file is immutable. Classify every column, including ambiguous headers.`} />
        <TemplateMapper
          institutionId={institution.id}
          versionId={version.id}
          slug={slug}
          sheetName={version.sheetName}
          headerRow={version.headerRow}
          dataStartRow={version.dataStartRow}
          suggestions={suggestions}
        />
      </main>
    </>
  );
}
