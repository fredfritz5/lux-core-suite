import { createFileRoute } from "@tanstack/react-router";
import { CreditCard } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";

export const Route = createFileRoute("/super/billing")({
  component: Billing,
});

// Deliberately honest: no billing/subscription model has been decided yet
// (plan tiers, pricing, how a tenant actually pays us) — this is a real
// open business decision, not something to invent a fake plan/price for.
// Matches how OTA Sync and Forecast were left as plain "not built yet"
// pages earlier, rather than faked.
function Billing() {
  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Platform · Internal"
        title="Billing"
        description="Not configured yet — no subscription or billing model has been decided."
      />
      <GlassPanel className="flex flex-col items-center gap-3 p-12 text-center">
        <CreditCard className="h-6 w-6 text-muted-foreground" />
        <p className="max-w-md text-sm text-muted-foreground">
          Tenants aren't billed through the platform yet. Once a billing model is decided (subscription tiers, a
          flat setup fee, manual M-Pesa invoicing — whatever it ends up being), this page tracks each tenant's plan
          and payment status.
        </p>
      </GlassPanel>
    </div>
  );
}
