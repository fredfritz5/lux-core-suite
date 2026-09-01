import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Boxes, Loader2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { listProperties } from "@/lib/api/tenants";
import { listInventoryItems } from "@/lib/api/inventory";
import { useNavForRole } from "@/lib/role-nav";
import type { InventoryItem } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/owner/inventory")({
  head: () => ({ meta: [{ title: "Inventory | Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerInventoryPage,
});

// Same duplicated-per-file label map convention dashboard.inventory.tsx
// itself uses (see that file's own comment) rather than a shared
// constants module — small enough that sharing isn't worth the coupling.
const BUSINESS_UNIT_LABELS: Record<string, string> = {
  restaurant: "Restaurant",
  bar: "Bar & Lounge",
  coffee_shop: "Coffee Shop",
  spa: "Spa & Wellness",
  gym: "Gym & Fitness",
};

function isLowStock(item: InventoryItem): boolean {
  return Number(item.currentQuantity) <= Number(item.parLevel);
}
function isOutOfStock(item: InventoryItem): boolean {
  return Number(item.currentQuantity) <= 0;
}

function OwnerInventoryPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  // Both called with no propertyId — an OWNER is unrestricted (see
  // getUserBranchScope), so these two calls return every branch's own
  // properties/items in one shot, same as dashboard.owner.revenue.tsx's
  // listProperties()/listPayments() pair.
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  const items = useQuery({ queryKey: ["inventory-items", "owner-rollup"], queryFn: () => listInventoryItems(), enabled: isReady });

  const byProperty = useMemo(() => {
    return (properties.data ?? []).map((p) => {
      const propertyItems = (items.data ?? []).filter((i) => i.propertyId === p.id);
      return {
        property: p,
        total: propertyItems.length,
        lowStock: propertyItems.filter(isLowStock).length,
        outOfStock: propertyItems.filter(isOutOfStock).length,
      };
    });
  }, [properties.data, items.data]);

  const byBusinessUnit = useMemo(() => {
    const groups = new Map<string, { label: string; total: number; lowStock: number }>();
    for (const item of items.data ?? []) {
      const key = item.businessUnitId ?? "ungrouped";
      const label = item.businessUnitId ? (BUSINESS_UNIT_LABELS[item.businessUnitId] ?? item.businessUnitId) : "Housekeeping / Laundry / Front Desk";
      if (!groups.has(key)) groups.set(key, { label, total: 0, lowStock: 0 });
      const g = groups.get(key)!;
      g.total += 1;
      if (isLowStock(item)) g.lowStock += 1;
    }
    return [...groups.values()].sort((a, b) => b.total - a.total);
  }, [items.data]);

  const lowStockItems = useMemo(
    () =>
      (items.data ?? [])
        .filter(isLowStock)
        .sort((a, b) => Number(a.currentQuantity) / Math.max(Number(a.parLevel), 1) - Number(b.currentQuantity) / Math.max(Number(b.parLevel), 1))
        .slice(0, 20),
    [items.data],
  );

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const busy = properties.isLoading || items.isLoading;
  const totalItems = (items.data ?? []).length;
  const totalLowStock = (items.data ?? []).filter(isLowStock).length;
  const totalOutOfStock = (items.data ?? []).filter(isOutOfStock).length;

  const propertyName = (id: string) => properties.data?.find((p) => p.id === id)?.name ?? "–";

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Boxes className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Inventory</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Stock levels across every branch and Business Unit, computed live.</p>

      {busy ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <StatCard label="Total items tracked" value={String(totalItems)} tone="dark" />
            <StatCard label="Low stock" value={String(totalLowStock)} tone={totalLowStock > 0 ? "primary" : "dark"} />
            <StatCard label="Out of stock" value={String(totalOutOfStock)} tone={totalOutOfStock > 0 ? "primary" : "dark"} />
          </div>

          <div className="mt-8 grid gap-8 lg:grid-cols-2">
            <Panel title="Inventory by branch">
              {byProperty.length === 0 ? (
                <p className="p-8 text-center text-sm text-subtle">No branches yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                        <th className="px-6 py-3">Branch</th>
                        <th className="px-6 py-3 text-right">Items</th>
                        <th className="px-6 py-3 text-right">Low stock</th>
                        <th className="px-6 py-3 text-right">Out of stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {byProperty.map((r) => (
                        <tr key={r.property.id} className="hover:bg-stone/60 transition">
                          <td className="px-6 py-3 font-medium">{r.property.name}</td>
                          <td className="px-6 py-3 text-right tabular-nums">{r.total}</td>
                          <td className={`px-6 py-3 text-right tabular-nums ${r.lowStock > 0 ? "text-amber-600 font-semibold" : ""}`}>{r.lowStock}</td>
                          <td className={`px-6 py-3 text-right tabular-nums ${r.outOfStock > 0 ? "text-destructive font-semibold" : ""}`}>{r.outOfStock}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="Inventory by Business Unit">
              {byBusinessUnit.length === 0 ? (
                <p className="p-8 text-center text-sm text-subtle">No inventory items yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                        <th className="px-6 py-3">Business Unit</th>
                        <th className="px-6 py-3 text-right">Items</th>
                        <th className="px-6 py-3 text-right">Low stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {byBusinessUnit.map((g) => (
                        <tr key={g.label} className="hover:bg-stone/60 transition">
                          <td className="px-6 py-3 font-medium">{g.label}</td>
                          <td className="px-6 py-3 text-right tabular-nums">{g.total}</td>
                          <td className={`px-6 py-3 text-right tabular-nums ${g.lowStock > 0 ? "text-amber-600 font-semibold" : ""}`}>{g.lowStock}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>

          <div className="mt-8">
            <Panel title={`Needs reordering · ${lowStockItems.length}`}>
              {lowStockItems.length === 0 ? (
                <p className="p-8 text-center text-sm text-subtle">Nothing below par level right now.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                        <th className="px-6 py-3">Item</th>
                        <th className="px-6 py-3">Branch</th>
                        <th className="px-6 py-3 text-right">On hand</th>
                        <th className="px-6 py-3 text-right">Par level</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {lowStockItems.map((item) => (
                        <tr key={item.id} className="hover:bg-stone/60 transition">
                          <td className="px-6 py-3 font-medium">
                            {item.name}
                            {item.businessUnitId && (
                              <span className="ml-2 text-[10px] uppercase tracking-wide text-subtle">
                                {BUSINESS_UNIT_LABELS[item.businessUnitId] ?? item.businessUnitId}
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-3 text-subtle">{propertyName(item.propertyId)}</td>
                          <td className={`px-6 py-3 text-right tabular-nums ${Number(item.currentQuantity) <= 0 ? "text-destructive font-semibold" : "text-amber-600 font-semibold"}`}>
                            {item.currentQuantity} {item.unit}
                          </td>
                          <td className="px-6 py-3 text-right tabular-nums text-subtle">
                            {item.parLevel} {item.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
