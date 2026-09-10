import { createFileRoute } from "@tanstack/react-router";
import { Boxes, Loader2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { BusinessUnitInventoryPanel } from "@/components/ops/BusinessUnitInventoryPanel";
import { BusinessUnitStockCountPanel } from "@/components/ops/BusinessUnitStockCountPanel";
import { BusinessUnitInventoryTransferPanel } from "@/components/ops/BusinessUnitInventoryTransferPanel";
import { BusinessUnitEquipmentPanel } from "@/components/ops/BusinessUnitEquipmentPanel";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/laundry-services/inventory")({
  head: () => ({ meta: [{ title: "Inventory | Laundry Services" }, { name: "robots", content: "noindex" }] }),
  component: LaundryServicesInventoryPage,
});

function LaundryServicesInventoryPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "LAUNDRY", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Laundry Services · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Boxes className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Inventory</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Detergents and laundry supplies: stock on hand, logged usage, and what needs reordering.</p>

      <BusinessUnitInventoryPanel businessUnitId="laundry_services" businessUnitLabel="Laundry Services" />
      <BusinessUnitStockCountPanel businessUnitId="laundry_services" businessUnitLabel="Laundry Services" />
      <BusinessUnitInventoryTransferPanel businessUnitId="laundry_services" businessUnitLabel="Laundry Services" />
      <BusinessUnitEquipmentPanel businessUnitId="laundry_services" businessUnitLabel="Laundry Services" />
    </OpsShell>
  );
}
