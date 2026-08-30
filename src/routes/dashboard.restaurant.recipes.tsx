import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardList, Loader2, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listMenuItems } from "@/lib/api/restaurantMenu";
import { listDrinks } from "@/lib/api/barDrinks";
import { listMenuItems as listCoffeeShopMenuItems } from "@/lib/api/coffeeShopMenu";
import { listInventoryItems } from "@/lib/api/inventory";
import { listRecipeIngredients, createRecipeIngredient, updateRecipeIngredient, deleteRecipeIngredient } from "@/lib/api/recipes";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// Restaurant Business Unit Program, Phase 11 (inventory/recipe
// integration) — the one screen where a manager links a catalog item to
// the InventoryItems (and how much of each) one serving actually uses.
// Every order for a linked item then auto-deducts stock
// (kitchenService.ts / barOrderService.ts / coffeeShopOrderService.ts —
// all three already consume RecipeIngredient rows for their own
// itemType, see recipeRoutes.ts's own comment); an item left with no
// recipe here is unaffected — recipes are opt-in, not required.
// Generalized alongside Combos & Packages (dashboard.restaurant.combos.tsx)
// so a Bar-only or Coffee-Shop-only tenant can link recipes for their own
// drinks/items, not just Restaurant menu items.
type RecipeItemType = "menu_item" | "bar_drink" | "coffee_shop_menu_item";
const ITEM_TYPE_LABELS: Record<RecipeItemType, string> = {
  menu_item: "Restaurant",
  bar_drink: "Bar",
  coffee_shop_menu_item: "Coffee Shop",
};

export const Route = createFileRoute("/dashboard/restaurant/recipes")({
  head: () => ({ meta: [{ title: "Recipes" }, { name: "robots", content: "noindex" }] }),
  component: RecipesPage,
});

function RecipesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "KITCHEN"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const [itemType, setItemType] = useState<RecipeItemType>("menu_item");
  const [selectedItemId, setSelectedItemId] = useState("");

  const menuItems = useQuery({
    queryKey: ["restaurant", "menu-items", filterPropertyId],
    queryFn: () => listMenuItems(),
    enabled: isReady,
  });
  const barDrinks = useQuery({
    queryKey: ["bar", "drinks", filterPropertyId],
    queryFn: () => listDrinks(),
    enabled: isReady,
  });
  const coffeeShopItems = useQuery({
    queryKey: ["coffee-shop", "menu-items", filterPropertyId],
    queryFn: () => listCoffeeShopMenuItems(),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const activeQuery = itemType === "bar_drink" ? barDrinks : itemType === "coffee_shop_menu_item" ? coffeeShopItems : menuItems;
  const itemRows: { id: string; name: string; price: string; category?: { name: string } }[] = activeQuery.data ?? [];
  const selectedItem = itemRows.find((i) => i.id === selectedItemId);

  return (
    <OpsShell brand="Hospitality" role={`Recipes · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <ClipboardList className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Recipes</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Link a Restaurant, Bar, or Coffee Shop item to what it actually uses from Inventory — every order for it
        then deducts stock automatically. An item with no recipe here is unaffected: nothing is required.
      </p>

      <div className="mt-6 w-48">
        <Select
          value={itemType}
          onValueChange={(v) => {
            setItemType(v as RecipeItemType);
            setSelectedItemId("");
          }}
        >
          <SelectTrigger className="text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(ITEM_TYPE_LABELS) as RecipeItemType[]).map((t) => (
              <SelectItem key={t} value={t}>
                {ITEM_TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title={`${ITEM_TYPE_LABELS[itemType]} items`}>
          {activeQuery.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : itemRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No items yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {itemRows.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setSelectedItemId(item.id)}
                  className={`flex w-full items-center justify-between gap-4 p-4 text-left ${
                    selectedItemId === item.id ? "bg-primary/10" : "hover:bg-stone/50"
                  }`}
                >
                  <div>
                    <div className="font-medium">{item.name}</div>
                    <div className="text-[11px] text-subtle">
                      {currency(Number(item.price))} · {item.category?.name}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel title={selectedItem ? `Recipe — ${selectedItem.name}` : "Recipe"}>
          {!selectedItem ? (
            <p className="p-8 text-center text-sm text-subtle">Select an item on the left to manage its recipe.</p>
          ) : (
            <RecipeEditor itemType={itemType} itemId={selectedItem.id} propertyId={filterPropertyId} />
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

function RecipeEditor({ itemType, itemId, propertyId }: { itemType: RecipeItemType; itemId: string; propertyId?: string }) {
  const [inventoryItemId, setInventoryItemId] = useState("");
  const [quantityPerUnit, setQuantityPerUnit] = useState("");
  const queryClient = useQueryClient();

  const ingredients = useQuery({
    queryKey: ["recipe-ingredients", itemType, itemId],
    queryFn: () => listRecipeIngredients(itemType, itemId),
  });
  const inventoryItems = useQuery({
    queryKey: ["inventory-items", propertyId],
    queryFn: () => listInventoryItems({ propertyId }),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["recipe-ingredients", itemType, itemId] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () =>
      createRecipeIngredient({ itemType, itemId, inventoryItemId, quantityPerUnit: Number(quantityPerUnit) }),
    onSuccess: () => {
      toast.success("Ingredient linked");
      setInventoryItemId("");
      setQuantityPerUnit("");
      invalidate();
    },
    onError,
  });

  const update = useMutation({
    mutationFn: ({ id, value }: { id: string; value: number }) => updateRecipeIngredient(id, { quantityPerUnit: value }),
    onSuccess: invalidate,
    onError,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteRecipeIngredient(id),
    onSuccess: () => {
      toast.success("Ingredient removed");
      invalidate();
    },
    onError,
  });

  const rows = ingredients.data ?? [];
  const linkedIds = new Set(rows.map((r) => r.inventoryItemId));
  const availableInventoryItems = (inventoryItems.data ?? []).filter((i) => !linkedIds.has(i.id));

  return (
    <div className="p-6">
      {ingredients.isLoading ? (
        <div className="grid h-24 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-subtle">No ingredients linked yet — every order for this item is currently a no-op on Inventory.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 border border-hairline p-3 text-sm">
              <div>
                <div className="font-medium">{r.inventoryItem?.name}</div>
                <div className="text-[11px] text-subtle">
                  {Number(r.inventoryItem?.currentQuantity ?? 0).toLocaleString()} {r.inventoryItem?.unit} on hand
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  step="0.001"
                  className="h-8 w-24 text-xs"
                  defaultValue={r.quantityPerUnit}
                  onBlur={(e) => {
                    const value = Number(e.target.value);
                    if (value > 0 && value !== Number(r.quantityPerUnit)) update.mutate({ id: r.id, value });
                  }}
                />
                <span className="text-[11px] text-subtle">{r.inventoryItem?.unit} / serving</span>
                <button onClick={() => remove.mutate(r.id)} className="text-subtle hover:text-destructive">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 border-t border-hairline pt-4 grid gap-2">
        <Label className="text-xs">Link an ingredient</Label>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <select
            value={inventoryItemId}
            onChange={(e) => setInventoryItemId(e.target.value)}
            className="border border-hairline bg-background px-3 py-2 text-sm"
          >
            <option value="">Select an inventory item…</option>
            {availableInventoryItems.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.unit})
              </option>
            ))}
          </select>
          <Input
            type="number"
            min={0}
            step="0.001"
            placeholder="Qty / serving"
            className="w-32"
            value={quantityPerUnit}
            onChange={(e) => setQuantityPerUnit(e.target.value)}
          />
        </div>
        <button
          onClick={() => create.mutate()}
          disabled={!inventoryItemId || !quantityPerUnit || Number(quantityPerUnit) <= 0 || create.isPending}
          className="btn-primary text-xs justify-center disabled:opacity-50"
        >
          {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add ingredient"}
        </button>
        {availableInventoryItems.length === 0 && !inventoryItems.isLoading && (
          <p className="text-[11px] text-subtle">
            {(inventoryItems.data ?? []).length === 0
              ? "No inventory items at this property yet — add some from Inventory first."
              : "Every inventory item at this property is already linked."}
          </p>
        )}
      </div>
    </div>
  );
}
