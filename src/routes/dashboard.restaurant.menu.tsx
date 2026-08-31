import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChefHat, Layers, Loader2, Plus, Trash2, UtensilsCrossed } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listMenuCategories } from "@/lib/api/restaurantMenu";
import { createMenuItem, deleteMenuItem, listMenuItems, updateMenuItem } from "@/lib/api/restaurantMenu";
import {
  assignKitchenStationStaff,
  createKitchenStation,
  deleteKitchenStation,
  listKitchenStations,
  updateKitchenStation,
} from "@/lib/api/restaurantMenu";
import type { KitchenStation, RestaurantMenuItem } from "@/lib/api/restaurantMenu";
import { listStaff } from "@/lib/api/staff";
import { createItemVariant, deleteItemVariant, listItemVariants } from "@/lib/api/pricing";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/dashboard/restaurant/menu")({
  head: () => ({ meta: [{ title: "Menu — Restaurant" }, { name: "robots", content: "noindex" }] }),
  component: MenuPage,
});

function MenuPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const categories = useQuery({
    queryKey: ["restaurant", "menu-categories", filterPropertyId],
    queryFn: listMenuCategories,
    enabled: isReady,
  });
  const [categoryFilter, setCategoryFilter] = useState("");
  const items = useQuery({
    queryKey: ["restaurant", "menu-items", categoryFilter, filterPropertyId],
    queryFn: () => listMenuItems(categoryFilter || undefined),
    enabled: isReady,
  });
  const stations = useQuery({
    queryKey: ["kitchen-stations", filterPropertyId],
    queryFn: listKitchenStations,
    enabled: isReady,
  });

  const [categoryId, setCategoryId] = useState("");
  const [stationId, setStationId] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["restaurant", "menu-items"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createMenuItem({ categoryId, stationId: stationId || undefined, name, price: Number(price) }),
    onSuccess: () => {
      toast.success("Menu item created");
      setName("");
      setPrice("");
      invalidate();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { available?: boolean; isGuestVisible?: boolean; stationId?: string | null } }) =>
      updateMenuItem(id, patch),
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

  if (!categories.isLoading && categoryRows.length === 0) {
    return (
      <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
        <div className="flex items-center gap-3">
          <UtensilsCrossed className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Menu</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create a menu category first — every item belongs to one.</p>
          <Link to="/dashboard/restaurant/menu-categories" className="btn-primary mt-2">
            Go to Categories
          </Link>
        </div>
      </OpsShell>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <UtensilsCrossed className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Menu</h1>
        </div>
        <ManageStationsDialog stations={stations.data ?? []} />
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Grilled Chicken" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Price</span>
              <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Kitchen station (optional)</span>
              <select value={stationId} onChange={(e) => setStationId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">No station — not routed</option>
                {(stations.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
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
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-y-2 gap-x-4 p-4">
                  <div>
                    <div className="font-medium">{item.name}</div>
                    <div className="text-[11px] text-subtle">
                      {currency(Number(item.price))} · {item.category?.name}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 text-[11px] text-subtle">
                      <ChefHat className="h-3.5 w-3.5" />
                      <select
                        value={item.stationId ?? ""}
                        onChange={(e) =>
                          toggle.mutate({ id: item.id, patch: { stationId: e.target.value || null } })
                        }
                        className="border border-hairline bg-background px-1.5 py-1 text-[11px]"
                      >
                        <option value="">No station</option>
                        {(stations.data ?? []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Dialog>
                      <DialogTrigger className="btn-ghost text-xs">Photo</DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle className="font-sans">Photo — {item.name}</DialogTitle>
                        </DialogHeader>
                        <MediaUploader category="RESTAURANT_MENU_ITEM" linkedToId={item.id} label="Photo" />
                      </DialogContent>
                    </Dialog>
                    <ManageVariantsDialog item={item} />
                    <button
                      onClick={() => toggle.mutate({ id: item.id, patch: { isGuestVisible: !item.isGuestVisible } })}
                      title="Visible to guests via the Guest Portal (when Accommodation + Restaurant are both active)"
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        item.isGuestVisible ? "bg-primary/15 text-primary" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {item.isGuestVisible ? "Guest visible" : "Guest hidden"}
                    </button>
                    <button
                      onClick={() => toggle.mutate({ id: item.id, patch: { available: !item.available } })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        item.available ? "bg-primary text-primary-foreground" : "bg-destructive/15 text-destructive"
                      }`}
                    >
                      {item.available ? "Available" : "Unavailable"}
                    </button>
                    <button onClick={() => remove.mutate(item.id)} className="text-subtle hover:text-destructive">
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

// Real variants (Pizza Small/Medium/Large) — each with its own absolute
// price, not a delta on top of the base item, unlike a modifier. Phase 2
// (Restaurant Business Unit Program) — see backend schema.prisma's
// ItemVariant comment for why itemType is a plain string ("menu_item"
// here) rather than a hard reference.
function ManageVariantsDialog({ item }: { item: RestaurantMenuItem }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [sku, setSku] = useState("");
  const queryClient = useQueryClient();

  const variants = useQuery({
    queryKey: ["item-variants", "menu_item", item.id],
    queryFn: () => listItemVariants("menu_item", item.id),
    enabled: open,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["item-variants", "menu_item", item.id] });

  const create = useMutation({
    mutationFn: () => createItemVariant({ itemType: "menu_item", itemId: item.id, name, priceOverride: Number(price), sku: sku || undefined }),
    onSuccess: () => {
      setName("");
      setPrice("");
      setSku("");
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
          <DialogTitle className="font-sans">{item.name} — variants</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          A real variant has its own price (Small/Medium/Large, not "+KSh 200") — different from a customization
          option. Leave empty if this item is only ever sold as-is.
        </p>
        <div className="space-y-2 max-h-[40vh] overflow-y-auto">
          {rows.map((v) => (
            <div key={v.id} className="flex items-center justify-between border border-hairline p-3 text-sm">
              <div>
                <div className="font-medium">{v.name}</div>
                <div className="text-[11px] text-subtle">
                  {currency(Number(v.priceOverride))}
                  {v.sku && ` · ${v.sku}`}
                </div>
              </div>
              <button onClick={() => remove.mutate(v.id)} className="text-subtle hover:text-destructive">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {rows.length === 0 && !variants.isLoading && <p className="text-sm text-subtle">No variants yet.</p>}
        </div>
        <div className="border-t border-hairline pt-4 grid gap-2">
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div>
              <Label className="text-xs">Name</Label>
              <Input className="mt-1 text-sm" placeholder="Large" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="w-28">
              <Label className="text-xs">Price</Label>
              <Input type="number" step="0.01" className="mt-1 text-sm" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
          </div>
          <Input className="text-sm" placeholder="SKU (optional)" value={sku} onChange={(e) => setSku(e.target.value)} />
          <button
            onClick={() => create.mutate()}
            disabled={!name.trim() || !price || create.isPending}
            className="btn-primary text-xs disabled:opacity-50"
          >
            {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add variant"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Kitchen stations are Owner-configurable (Grill, Bar, Cold, Dessert...),
// not a fixed enum — a menu item's stationId (set above, per-row) is what
// kitchenService.ts snapshots onto each order line for kitchen-board
// routing. Phase 5 (Restaurant Business Unit Program).
function ManageStationsDialog({ stations }: { stations: KitchenStation[] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const staff = useQuery({
    queryKey: ["staff", filterPropertyId, "restaurant"],
    queryFn: () => listStaff(filterPropertyId, "restaurant"),
    enabled: open,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["kitchen-stations"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createKitchenStation({ name }),
    onSuccess: () => {
      setName("");
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateKitchenStation(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteKitchenStation(id),
    onSuccess: () => {
      toast.success("Station removed");
      invalidate();
    },
    onError,
  });
  // Phase 2 (staff-linking pattern extension, 2026-08-31) — "Chef John,
  // station: Grill" from the brief — who's running this station right now.
  const assignStaff = useMutation({
    mutationFn: ({ id, staffId }: { id: string; staffId: string | null }) => assignKitchenStationStaff(id, staffId),
    onSuccess: invalidate,
    onError,
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-xs inline-flex items-center gap-1.5">
        <ChefHat className="h-3.5 w-3.5" /> Kitchen stations
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Kitchen stations</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Stations route a menu item's ticket to the right part of the kitchen (Grill, Cold, Dessert...) on the
          Kitchen board. Deactivating a station keeps its history but stops it from being assigned to new items.
        </p>
        <div className="space-y-2 max-h-[40vh] overflow-y-auto">
          {stations.map((s) => (
            <div key={s.id} className="border border-hairline p-3 text-sm">
              <div className="flex items-center justify-between">
                <span className={s.isActive ? "" : "text-subtle line-through"}>{s.name}</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => toggleActive.mutate({ id: s.id, isActive: !s.isActive })}
                    className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                      s.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                    }`}
                  >
                    {s.isActive ? "Active" : "Inactive"}
                  </button>
                  <button onClick={() => remove.mutate(s.id)} className="text-subtle hover:text-destructive">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <label className="mt-2 flex items-center gap-2 text-[11px] text-subtle">
                <span>Staff:</span>
                <select
                  value={s.assignedStaffId ?? ""}
                  onChange={(e) => assignStaff.mutate({ id: s.id, staffId: e.target.value || null })}
                  className="border border-hairline bg-background px-1.5 py-0.5"
                >
                  <option value="">Not assigned</option>
                  {(staff.data ?? []).map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.fullName}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ))}
          {stations.length === 0 && <p className="text-sm text-subtle">No stations yet.</p>}
        </div>
        <div className="border-t border-hairline pt-4 flex gap-2">
          <Input className="text-sm" placeholder="Grill" value={name} onChange={(e) => setName(e.target.value)} />
          <button
            onClick={() => create.mutate()}
            disabled={!name.trim() || create.isPending}
            className="btn-primary text-xs shrink-0 disabled:opacity-50"
          >
            {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
