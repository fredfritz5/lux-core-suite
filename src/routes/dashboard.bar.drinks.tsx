import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Layers, Loader2, Martini, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listDrinkCategories } from "@/lib/api/barDrinks";
import { createDrink, deleteDrink, listDrinks, updateDrink } from "@/lib/api/barDrinks";
import { createItemVariant, deleteItemVariant, listItemVariants } from "@/lib/api/pricing";
import { listRecipeIngredients, createRecipeIngredient, updateRecipeIngredient, deleteRecipeIngredient } from "@/lib/api/recipes";
import { listInventoryItems } from "@/lib/api/inventory";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import type { BarDrink } from "@/lib/api/barDrinks";

export const Route = createFileRoute("/dashboard/bar/drinks")({
  head: () => ({ meta: [{ title: "Drinks — Bar & Lounge" }, { name: "robots", content: "noindex" }] }),
  component: DrinksPage,
});

function DrinksPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const categories = useQuery({
    queryKey: ["bar", "drink-categories", filterPropertyId],
    queryFn: listDrinkCategories,
    enabled: isReady,
  });
  const [categoryFilter, setCategoryFilter] = useState("");
  const drinks = useQuery({
    queryKey: ["bar", "drinks", categoryFilter, filterPropertyId],
    queryFn: () => listDrinks(categoryFilter || undefined),
    enabled: isReady,
  });

  const [categoryId, setCategoryId] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [isAlcoholic, setIsAlcoholic] = useState(true);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["bar", "drinks"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createDrink({ categoryId, name, price: Number(price), isAlcoholic }),
    onSuccess: () => {
      toast.success("Drink created");
      setName("");
      setPrice("");
      setIsAlcoholic(true);
      invalidate();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { isAvailable?: boolean; isAlcoholic?: boolean } }) => updateDrink(id, patch),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteDrink(id),
    onSuccess: () => {
      toast.success("Drink removed");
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

  const categoryRows = categories.data ?? [];
  const drinkRows = drinks.data ?? [];

  if (!categories.isLoading && categoryRows.length === 0) {
    return (
      <OpsShell brand="Hospitality" role={`Bar & Lounge · ${user!.email}`} items={navItems} propertySwitcher>
        <div className="flex items-center gap-3">
          <Martini className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Drinks</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create a drink category first — every drink belongs to one.</p>
          <Link to="/dashboard/bar/drink-categories" className="btn-primary mt-2">
            Go to Categories
          </Link>
        </div>
      </OpsShell>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Bar & Lounge · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Martini className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Drinks</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        "Unavailable" keeps a drink on the menu but hides it from ordering today — it's never deleted just because you're out of something.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New drink">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !categoryId || !price) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Category</span>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select a category</option>
                {categoryRows.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Old Fashioned" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Price</span>
              <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={isAlcoholic} onChange={(e) => setIsAlcoholic(e.target.checked)} />
              <span className="text-subtle">Contains alcohol</span>
            </label>
            <button type="submit" disabled={create.isPending || !name.trim() || !categoryId || !price} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add drink
            </button>
          </form>
        </Panel>

        <Panel
          title="Drinks"
          action={
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="border border-hairline bg-background px-2 py-1 text-xs">
              <option value="">All categories</option>
              {categoryRows.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          }
        >
          {drinks.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : drinkRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No drinks yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {drinkRows.map((drink) => (
                <div key={drink.id} className="flex flex-wrap items-center justify-between gap-y-2 gap-x-4 p-4">
                  <div>
                    <div className="font-medium">
                      {drink.name}
                      {!drink.isAlcoholic && <Badge variant="neutral" className="ml-2 text-[9px] uppercase tracking-wide">Non-alcoholic</Badge>}
                    </div>
                    <div className="text-[11px] text-subtle">
                      {currency(Number(drink.price))} · {drink.category?.name}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Dialog>
                      <DialogTrigger className="btn-ghost text-xs">Photo</DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle className="font-sans">Photo — {drink.name}</DialogTitle>
                        </DialogHeader>
                        <MediaUploader category="BAR_DRINK" linkedToId={drink.id} label="Photo" />
                      </DialogContent>
                    </Dialog>
                    <ManageVariantsDialog drink={drink} />
                    <ManageRecipeDialog drink={drink} propertyId={filterPropertyId} />
                    <button
                      onClick={() => toggle.mutate({ id: drink.id, patch: { isAlcoholic: !drink.isAlcoholic } })}
                      title="Click to switch"
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        drink.isAlcoholic ? "bg-amber-500/15 text-amber-600" : "bg-blue-500/15 text-blue-600"
                      }`}
                    >
                      {drink.isAlcoholic ? "Alcoholic" : "Non-Alcoholic"}
                    </button>
                    <button
                      onClick={() => toggle.mutate({ id: drink.id, patch: { isAvailable: !drink.isAvailable } })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        drink.isAvailable ? "bg-primary text-primary-foreground" : "bg-destructive/15 text-destructive"
                      }`}
                    >
                      {drink.isAvailable ? "Available" : "Unavailable"}
                    </button>
                    <button onClick={() => remove.mutate(drink.id)} className="text-subtle hover:text-destructive">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

// Bottle/glass/shot/portion pricing — itemType "bar_drink" reusing the
// exact same ItemVariant table Restaurant's own variants (Small/Medium/
// Large) already use. Mirrors dashboard.restaurant.menu.tsx's
// ManageVariantsDialog closely on purpose — same underlying table, same
// interaction, different itemType.
function ManageVariantsDialog({ drink }: { drink: BarDrink }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const queryClient = useQueryClient();

  const variants = useQuery({
    queryKey: ["item-variants", "bar_drink", drink.id],
    queryFn: () => listItemVariants("bar_drink", drink.id),
    enabled: open,
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["item-variants", "bar_drink", drink.id] });

  const create = useMutation({
    mutationFn: () => createItemVariant({ itemType: "bar_drink", itemId: drink.id, name, priceOverride: Number(price) }),
    onSuccess: () => {
      setName("");
      setPrice("");
      invalidate();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not add that variant."),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteItemVariant(id),
    onSuccess: invalidate,
    onError: () => toast.error("Could not remove that variant."),
  });

  const rows = variants.data ?? [];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-xs inline-flex items-center gap-1.5">
        <Layers className="h-3.5 w-3.5" /> Variants
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">{drink.name} — bottle/glass/shot pricing</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">A real variant has its own price (Single/Double, Glass/Bottle) — leave empty if this drink is only ever sold one way.</p>
        <div className="space-y-2 max-h-[40vh] overflow-y-auto">
          {rows.map((v) => (
            <div key={v.id} className="flex items-center justify-between border border-hairline p-3 text-sm">
              <div className="font-medium">{v.name}</div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-subtle">{currency(Number(v.priceOverride))}</span>
                <button onClick={() => remove.mutate(v.id)} className="text-subtle hover:text-destructive">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
          {rows.length === 0 && !variants.isLoading && <p className="text-sm text-subtle">No variants yet.</p>}
        </div>
        <div className="border-t border-hairline pt-4 grid grid-cols-[1fr_auto_auto] gap-2">
          <Input placeholder="Double" className="text-sm" value={name} onChange={(e) => setName(e.target.value)} />
          <Input type="number" step="0.01" placeholder="Price" className="text-sm w-24" value={price} onChange={(e) => setPrice(e.target.value)} />
          <button onClick={() => create.mutate()} disabled={!name.trim() || !price || create.isPending} className="btn-primary text-xs disabled:opacity-50">
            {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Pour recipe — itemType "bar_drink" reusing the exact same
// RecipeIngredient table Restaurant's recipe consumption already uses
// (e.g. "Mojito = 50ml White Rum"). Every order for a linked drink
// auto-deducts stock; a drink with no recipe defined is a total no-op.
function ManageRecipeDialog({ drink, propertyId }: { drink: BarDrink; propertyId?: string }) {
  const [open, setOpen] = useState(false);
  const [inventoryItemId, setInventoryItemId] = useState("");
  const [quantityPerUnit, setQuantityPerUnit] = useState("");
  const queryClient = useQueryClient();

  const ingredients = useQuery({
    queryKey: ["recipe-ingredients", "bar_drink", drink.id],
    queryFn: () => listRecipeIngredients("bar_drink", drink.id),
    enabled: open,
  });
  const inventoryItems = useQuery({
    queryKey: ["inventory-items", propertyId],
    queryFn: () => listInventoryItems({ propertyId }),
    enabled: open,
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["recipe-ingredients", "bar_drink", drink.id] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createRecipeIngredient({ itemType: "bar_drink", itemId: drink.id, inventoryItemId, quantityPerUnit: Number(quantityPerUnit) }),
    onSuccess: () => {
      setInventoryItemId("");
      setQuantityPerUnit("");
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteRecipeIngredient(id),
    onSuccess: invalidate,
    onError,
  });

  const rows = ingredients.data ?? [];
  const linkedIds = new Set(rows.map((r) => r.inventoryItemId));
  const availableInventoryItems = (inventoryItems.data ?? []).filter((i) => !linkedIds.has(i.id));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-xs inline-flex items-center gap-1.5">
        <Martini className="h-3.5 w-3.5" /> Recipe
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">{drink.name} — pour recipe</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Link the ingredients one pour actually uses — every order for this drink then deducts stock automatically.</p>
        <div className="space-y-2 max-h-[40vh] overflow-y-auto">
          {rows.map((r) => (
            <div key={r.id} className="flex items-center justify-between border border-hairline p-3 text-sm">
              <div>
                <div className="font-medium">{r.inventoryItem?.name}</div>
                <div className="text-[11px] text-subtle">{Number(r.quantityPerUnit)} {r.inventoryItem?.unit} / pour</div>
              </div>
              <button onClick={() => remove.mutate(r.id)} className="text-subtle hover:text-destructive">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {rows.length === 0 && !ingredients.isLoading && <p className="text-sm text-subtle">No ingredients linked yet.</p>}
        </div>
        <div className="border-t border-hairline pt-4 grid gap-2">
          <Label className="text-xs">Link an ingredient</Label>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <select value={inventoryItemId} onChange={(e) => setInventoryItemId(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm">
              <option value="">Select an inventory item…</option>
              {availableInventoryItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.unit})
                </option>
              ))}
            </select>
            <Input type="number" min={0} step="0.001" placeholder="Qty / pour" className="w-28" value={quantityPerUnit} onChange={(e) => setQuantityPerUnit(e.target.value)} />
          </div>
          <button
            onClick={() => create.mutate()}
            disabled={!inventoryItemId || !quantityPerUnit || create.isPending}
            className="btn-primary text-xs justify-center disabled:opacity-50"
          >
            {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add ingredient"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
