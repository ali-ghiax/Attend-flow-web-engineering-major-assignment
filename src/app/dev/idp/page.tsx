import { PublicHeader } from "@/components/shell";
import { featureEnabled } from "@/server/env";
import { notFound } from "next/navigation";

export default function LocalIdpPage() {
  if (!featureEnabled("FEATURE_OIDC")) notFound();
  return (
    <>
      <PublicHeader />
      <main id="main" className="page">
        <div className="card">
          <p className="page-kicker">Local development</p>
          <h1>Local test identity provider</h1>
          <p>This issuer exists only for local OIDC linking tests. Campus production connections stay disabled until configured.</p>
          <p>Issuer: http://localhost:3000/dev/idp</p>
        </div>
      </main>
    </>
  );
}
