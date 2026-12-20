import { AppHeader } from "@/components/shell";
import { requireActor } from "@/server/access";
import { featureEnabled } from "@/server/env";
import { notFound } from "next/navigation";

export default async function SandboxCheckoutPage({ params }: { params: Promise<{ invoiceId: string }> }) {
  if (!featureEnabled("FEATURE_BILLING")) notFound();
  await requireActor();
  const { invoiceId } = await params;
  return (
    <>
      <AppHeader title="Sandbox checkout" links={[{ href: "/workspaces", label: "Workspaces" }]} />
      <main id="main" className="page">
        <div className="card">
          <p className="page-kicker">Billing sandbox</p>
          <h1>Sandbox checkout</h1>
          <p>Invoice {invoiceId} is awaiting a signed webhook or manual confirmation.</p>
          <p>Returning to this page does not grant plan access.</p>
        </div>
      </main>
    </>
  );
}
