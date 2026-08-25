import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Coffee, Loader2, Plus, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import {
  listMenuCategories,
  createMenuItem,
  deleteMenuItem,
  listMenuItems,
  updateMenuItem,
  linkModifierGroupToItem,
  unlinkModifierGroupFromItem,
  type CoffeeShopMenuItem,
} from "@/lib/api/coffeeShopMenu";
import { listModifierGroups } from "@/lib/api/coffeeShopModifiers";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/coffee-shop/menu")({
  head: () => ({ meta: [{ title: "Menu — Coffee Shop" }, { name: "robots", content: "noindex" }] }),
  component: MenuPage,
});

function MenuPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const categories = useQuery({
    queryKey: ["coffee-shop", "menu-categories", filterPropertyId],
    queryFn: listMenuCategories,
    enabled: isReady,
  });
  const [categoryFilter, setCategoryFilter] = useState("");
  const items = useQuery({
    queryKey: ["coffee-shop", "menu-items", categoryFilter, filterPropertyId],
    queryFn: () => listMenuItems(categoryFilter || undefined),
    enabled: isReady,
  });
  const modifierGroups = useQuery({
    queryKey: ["coffee-shop", "modifier-groups", filterPropertyId],
    queryFn: listModifierGroups,
    enabled: isReady,
  });

  const [categoryId, setCategoryId] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["coffee-shop", "menu-items"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createMenuItem({ categoryId, name, price: Number(price) }),
    onSuccess: () => {
      toast.success("Menu item created");
      setName("");
      setPrice("");
      invalidate();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { isAvailable?: boolean } }) => updateMenuItem(id, patch),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteMenuItem(id),
    onSuccess: () => {
      toast.success("Menu item removed");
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
  const itemRows = items.data ?? [];
  const modifierGroupRows = modifierGroups.data ?? [];

  if (!categories.isLoading && categoryRows.length === 0) {
    return (
      <OpsShell
        brand="Hospitality"
        role={`Coffee Shop · ${user!.email}`}
        items={useNavForRole(user!.role)}
        propertySwitcher
        breadcrumbs={[{ label: "Coffee Shop", to: "/dashboard/coffee-shop" }, { label: "Menu" }]}
      >
        <div className="flex items-center gap-3">
          <Coffee className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Menu</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create a menu category first — every item belongs to one.</p>
          <Link to="/dashboard/coffee-shop/menu-categories" className="btn-primary mt-2">
            Go to Categories
          </Link>
        </div>
      </OpsShell>
    );
  }

  return (
    <OpsShell
      brand="Hospitality"
      role={`Coffee Shop · ${user!.email}`}
      items={useNavForRole(user!.role)}
      propertySwitcher
      breadcrumbs={[{ label: "Coffee Shop", to: "/dashboard/coffee-shop" }, { label: "Menu" }]}
    >
      <div className="flex items-center gap-3">
        <Coffee className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Menu</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        "Unavailable" keeps an item on the menu but hides it from ordering today — it's never deleted just because you're out of something.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New item">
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Cappuccino" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Price</span>
              <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim() || !categoryId || !price} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add item
            </button>
          </form>
        </Panel>

        <Panel
          title="Items"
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
          {items.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : itemRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No items yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {itemRows.map((item) => (
                <MenuItemRow
                  key={item.id}
                  item={item}
                  modifierGroupRows={modifierGroupRows}
                  onToggleAvailable={() => toggle.mutate({ id: item.id, patch: { isAvailable: !item.isAvailable } })}
                  onDelete={() => remove.mutate(item.id)}
                  invalidate={invalidate}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

function MenuItemRow({
  item,
  modifierGroupRows,
  onToggleAvailable,
  onDelete,
  invalidate,
}: {
  item: CoffeeShopMenuItem;
  modifierGroupRows: { id: string; name: string }[];
  onToggleAvailable: () => void;
  onDelete: () => void;
  invalidate: () => void;
}) {
  const [groupId, setGroupId] = useState("");
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const linkedGroupIds = new Set(item.modifierLinks.map((l) => l.modifierGroupId));
  const availableGroups = modifierGroupRows.filter((g) => !linkedGroupIds.has(g.id));

  const link = useMutation({
    mutationFn: () => linkModifierGroupToItem(item.id, groupId),
    onSuccess: () => {
      setGroupId("");
      invalidate();
    },
    onError,
  });
  const unlink = useMutation({
    mutationFn: (modifierGroupId: string) => unlinkModifierGroupFromItem(item.id, modifierGroupId),
    onSuccess: invalidate,
    onError,
  });

  return (
    <div className="p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-medium">{item.name}</div>
          <div className="text-[11px] text-subtle">
            {currency(Number(item.price))} · {item.category?.name}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Dialog>
            <DialogTrigger className="btn-ghost text-xs">Photo</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle className="font-sans">Photo — {item.name}</DialogTitle>
              </DialogHeader>
              <MediaUploader category="COFFEE_MENU_ITEM" linkedToId={item.id} label="Photo" />
            </DialogContent>
          </Dialog>
          <button
            onClick={onToggleAvailable}
            className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
              item.isAvailable ? "bg-primary text-primary-foreground" : "bg-destructive/15 text-destructive"
            }`}
          >
            {item.isAvailable ? "Available" : "Unavailable"}
          </button>
          <button onClick={onDelete} className="text-subtle hover:text-destructive">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-3 pl-2">
        {item.modifierLinks.length > 0 && (
          <div className="grid gap-1.5">
            {item.modifierLinks.map((link) => (
              <div key={link.id} className="flex items-center justify-between text-xs text-subtle">
                <span>{link.modifierGroup?.name ?? "Modifier group"}</span>
                <button onClick={() => unlink.mutate(link.modifierGroupId)} className="text-subtle hover:text-destructive">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        {availableGroups.length > 0 && (
          <div className="mt-2 flex items-center gap-2">
            <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className="border border-hairline bg-background px-2 py-1 text-xs">
              <option value="">Add a modifier group…</option>
              {availableGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button onClick={() => groupId && link.mutate()} disabled={!groupId || link.isPending} className="btn-ghost text-xs disabled:opacity-40">
              Add
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
