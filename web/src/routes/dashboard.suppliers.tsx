import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Truck } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { BusinessUnitSuppliersPanel } from "@/components/ops/BusinessUnitSuppliersPanel";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/suppliers")({
  head: () => ({ meta: [{ title: "Suppliers | Admin" }, { name: "robots", content: "noindex" }] }),
  component: SuppliersPage,
});

// Phase D-inventory — this used to be its own duplicate implementation
// of what's now BusinessUnitSuppliersPanel (quick-PO only, no
// SupplierItem management). Reusing the shared panel with no
// businessUnitId (an undefined filter, tenant-wide across every unit)
// gives this rollup page the same multi-line PO / partial-receiving /
// SupplierItem roster every per-BU Finance page already has, instead
// of silently falling behind them.
function SuppliersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Truck className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Suppliers</h1>
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">Vendors and every purchase order, from request through payment, across every Business Unit.</p>

      <BusinessUnitSuppliersPanel businessUnitLabel="Tenant-wide" />
    </OpsShell>
  );
}
