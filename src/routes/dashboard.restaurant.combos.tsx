import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Package, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { listMenuItems } from "@/lib/api/restaurantMenu";
import { listDrinks } from "@/lib/api/barDrinks";
import { listMenuItems as listCoffeeShopMenuItems } from "@/lib/api/coffeeShopMenu";
import { createCombo, deleteCombo, listCombos, updateCombo } from "@/lib/api/pricing";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/dashboard/restaurant/combos")({
  head: () => ({ meta: [{ title: "Combos & Packages" }, { name: "robots", content: "noindex" }] }),
  component: CombosPage,
});

// Combo/ComboComponent are genuinely shared, polymorphic infrastructure —
// not Restaurant-owned (see pricingRoutes.ts's own comment on why it's
// mounted platform-level, always-on, not gated behind
// requireBusinessUnit("restaurant")). A Bar-only or Coffee-Shop-only
// tenant can already sell a combo through their own order flow
// (buildBarComboLine/buildCoffeeShopComboLine); this page just used to
// only let you build one out of Restaurant menu items. Component type
// is picked per-row, not once for the whole combo, since the data model
// itself allows mixing (unusual in practice, but not wrong).
type ComboItemType = "menu_item" | "bar_drink" | "coffee_shop_menu_item";
const ITEM_TYPE_LABELS: Record<ComboItemType, string> = {
  menu_item: "Restaurant",
  bar_drink: "Bar",
  coffee_shop_menu_item: "Coffee Shop",
};
const ITEM_TYPE_BUSINESS_UNIT: Record<ComboItemType, string> = {
  menu_item: "restaurant",
  bar_drink: "bar",
  coffee_shop_menu_item: "coffee_shop",
};

interface ComponentDraft {
  key: string;
  itemType: ComboItemType;
  itemId: string;
  quantity: number;
  // Two rows sharing the same choiceGroup are alternatives — the guest
  // picks exactly one at order time (e.g. "Coke" and "Sprite" both set to
  // "drink"). Leave blank for a fixed, always-included component.
  choiceGroup: string;
}

function CombosPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();

  const combos = useQuery({ queryKey: ["restaurant", "combos"], queryFn: listCombos, enabled: isReady });
  const menuItems = useQuery({ queryKey: ["restaurant", "menu-items", "", undefined], queryFn: () => listMenuItems(), enabled: isReady });
  const barDrinks = useQuery({ queryKey: ["bar", "drinks", "", undefined], queryFn: () => listDrinks(), enabled: isReady });
  const coffeeShopItems = useQuery({ queryKey: ["coffee-shop", "menu-items", "", undefined], queryFn: () => listCoffeeShopMenuItems(), enabled: isReady });

  const itemsForType = (type: ComboItemType): { id: string; name: string }[] => {
    if (type === "bar_drink") return barDrinks.data ?? [];
    if (type === "coffee_shop_menu_item") return coffeeShopItems.data ?? [];
    return menuItems.data ?? [];
  };

  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [components, setComponents] = useState<ComponentDraft[]>([]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["restaurant", "combos"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const addComponentRow = () =>
    setComponents((c) => [...c, { key: `${Date.now()}-${c.length}`, itemType: "menu_item", itemId: "", quantity: 1, choiceGroup: "" }]);
  const updateRow = (key: string, patch: Partial<ComponentDraft>) =>
    setComponents((c) => c.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const removeRow = (key: string) => setComponents((c) => c.filter((r) => r.key !== key));

  const create = useMutation({
    mutationFn: () => {
      const usedComponents = components.filter((c) => c.itemId);
      return createCombo({
        name,
        price: Number(price),
        // Ownership follows the first component's Business Unit, matching
        // pricingRoutes.ts's own convention for which permission a combo
        // create checks.
        businessUnitId: usedComponents[0] ? ITEM_TYPE_BUSINESS_UNIT[usedComponents[0].itemType] : undefined,
        components: usedComponents.map((c) => ({
          itemType: c.itemType,
          itemId: c.itemId,
          quantity: c.quantity,
          choiceGroupId: c.choiceGroup.trim() || undefined,
        })),
      });
    },
    onSuccess: () => {
      toast.success("Combo created");
      setName("");
      setPrice("");
      setComponents([]);
      invalidate();
    },
    onError,
  });

  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateCombo(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteCombo(id),
    onSuccess: () => {
      toast.success("Combo removed");
      invalidate();
    },
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const comboRows = combos.data ?? [];
  const canCreate = name.trim() && price && components.some((c) => c.itemId);

  return (
    <OpsShell brand="Hospitality" role={`Combos & Packages · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Package className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Combos &amp; Packages</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        A bundle sold at one fixed price — e.g. "Burger Combo" = Burger + Fries + a choice of Coke or Sprite. Mix
        Restaurant, Bar, and Coffee Shop items freely; give two components the same choice group to make them
        alternatives, or leave it blank for something always included.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New combo">
          <div className="grid gap-4 p-6">
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <div>
                <Label className="text-xs">Name</Label>
                <Input className="mt-1" placeholder="Burger Combo" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="w-28">
                <Label className="text-xs">Price</Label>
                <Input type="number" step="0.01" className="mt-1" value={price} onChange={(e) => setPrice(e.target.value)} />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <Label className="text-xs">Components</Label>
                <button type="button" onClick={addComponentRow} className="btn-ghost text-xs">
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
              <div className="mt-2 grid gap-2">
                {components.map((row) => (
                  <div key={row.key} className="grid grid-cols-[100px_1fr_60px_100px_auto] gap-2 items-end">
                    <Select
                      value={row.itemType}
                      onValueChange={(v) => updateRow(row.key, { itemType: v as ComboItemType, itemId: "" })}
                    >
                      <SelectTrigger className="text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(ITEM_TYPE_LABELS) as ComboItemType[]).map((t) => (
                          <SelectItem key={t} value={t}>
                            {ITEM_TYPE_LABELS[t]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={row.itemId} onValueChange={(v) => updateRow(row.key, { itemId: v })}>
                      <SelectTrigger className="text-xs">
                        <SelectValue placeholder="Item…" />
                      </SelectTrigger>
                      <SelectContent>
                        {itemsForType(row.itemType).map((i) => (
                          <SelectItem key={i.id} value={i.id}>
                            {i.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      min={1}
                      className="text-xs"
                      value={row.quantity}
                      onChange={(e) => updateRow(row.key, { quantity: Number(e.target.value) || 1 })}
                    />
                    <Input
                      placeholder="Choice group"
                      className="text-xs"
                      value={row.choiceGroup}
                      onChange={(e) => updateRow(row.key, { choiceGroup: e.target.value })}
                    />
                    <button type="button" onClick={() => removeRow(row.key)} className="text-subtle hover:text-destructive p-2">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {components.length === 0 && <p className="text-xs text-subtle">No components yet — add at least one.</p>}
              </div>
            </div>

            <button onClick={() => create.mutate()} disabled={!canCreate || create.isPending} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create combo
            </button>
          </div>
        </Panel>

        <Panel title="Combos">
          {combos.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : comboRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No combos yet — build your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {comboRows.map((combo) => {
                const fixed = combo.components.filter((c) => !c.choiceGroupId);
                const groups = [...new Set(combo.components.filter((c) => c.choiceGroupId).map((c) => c.choiceGroupId!))];
                return (
                  <div key={combo.id} className="p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="font-medium">{combo.name}</div>
                        <div className="text-[11px] text-subtle">{currency(Number(combo.price))}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => toggleActive.mutate({ id: combo.id, isActive: !combo.isActive })}
                          className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                            combo.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                          }`}
                        >
                          {combo.isActive ? "Active" : "Inactive"}
                        </button>
                        <button onClick={() => remove.mutate(combo.id)} className="text-subtle hover:text-destructive">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 text-[11px] text-subtle">
                      {fixed.map((c) => `${c.quantity}× ${c.itemName}`).join(", ")}
                      {groups.map((g) => {
                        const alts = combo.components.filter((c) => c.choiceGroupId === g);
                        return `${fixed.length > 0 || g !== groups[0] ? ", " : ""}${alts.map((a) => a.itemName).join(" OR ")}`;
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
