import { createFileRoute } from "@tanstack/react-router";
import { CreditCard, Loader2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireSuperAuth, useSuperLogout } from "@/hooks/use-super-auth";
import { SUPER_NAV } from "@/lib/super-nav";

export const Route = createFileRoute("/platform/billing")({
  head: () => ({
    meta: [{ title: "Billing — Platform Console" }, { name: "robots", content: "noindex" }],
  }),
  component: BillingPage,
});

function BillingPage() {
  const { superAdmin, isLoading, isReady } = useRequireSuperAuth();
  const logout = useSuperLogout();

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell
      brand="Platform"
      role={`Super Admin · ${superAdmin!.email}`}
      items={SUPER_NAV}
      accent="ink"
      onSignOut={() => logout.mutate()}
      search={false}
      notifications={false}
    >
      <h1 className="font-sans text-2xl font-semibold tracking-tight text-white">Billing</h1>
      <p className="mt-2 text-sm text-white/60">
        Not configured yet — no subscription or billing model has been decided.
      </p>

      <div className="mt-8 flex flex-col items-center gap-3 border border-white/10 bg-card p-12 text-center">
        <CreditCard className="h-6 w-6 text-subtle" />
        <p className="max-w-md text-sm text-subtle">
          Tenants aren't billed through the platform yet. Once a billing model is decided
          (subscription tiers, a flat setup fee, manual M-Pesa invoicing — whatever it ends up
          being), this page tracks each tenant's plan and payment status.
        </p>
      </div>
    </OpsShell>
  );
}
