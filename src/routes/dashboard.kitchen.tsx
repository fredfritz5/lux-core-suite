import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChefHat, Loader2, Plus } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  cancelOrder,
  createKitchenOrder,
  createMenuItem,
  listKitchenOrders,
  listMenuItems,
  markDelivered,
  markReady,
  setMenuItemAvailability,
  startPreparing,
} from "@/lib/api/kitchen";
import { listProperties, listRooms } from "@/lib/api/tenants";
import { currency } from "@/lib/format";
import { getNavForRole } from "@/lib/role-nav";
import type { KitchenOrderStatus, MenuItemCategory } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/kitchen")({
  head: () => ({ meta: [{ title: "Kitchen — Hospitality Core" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <PropertyProvider>
      <KitchenPage />
    </PropertyProvider>
  ),
});

const COLUMNS: { key: KitchenOrderStatus; label: string; tone: string }[] = [
  { key: "PENDING", label: "New", tone: "bg-primary/15 text-primary" },
  { key: "PREPARING", label: "Preparing", tone: "bg-ink text-white" },
  { key: "READY", label: "Ready", tone: "bg-primary text-primary-foreground" },
  { key: "DELIVERED", label: "Delivered", tone: "bg-hairline text-subtle" },
];

function KitchenPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "KITCHEN", "FRONT_DESK"]);
  const { selectedPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const orders = useQuery({
    queryKey: ["kitchen-orders", selectedPropertyId],
    queryFn: () => listKitchenOrders(selectedPropertyId),
    enabled: isReady,
  });
  const menuItems = useQuery({
    queryKey: ["menu-items", selectedPropertyId],
    queryFn: () => listMenuItems(selectedPropertyId),
    enabled: isReady,
  });

  const invalidateOrders = () => queryClient.invalidateQueries({ queryKey: ["kitchen-orders"] });
  const onError = (error: unknown) => toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doStartPreparing = useMutation({ mutationFn: startPreparing, onSuccess: invalidateOrders, onError });
  const doMarkReady = useMutation({ mutationFn: markReady, onSuccess: invalidateOrders, onError });
  const doMarkDelivered = useMutation({ mutationFn: markDelivered, onSuccess: invalidateOrders, onError });
  const doCancel = useMutation({ mutationFn: cancelOrder, onSuccess: invalidateOrders, onError });

  const toggleAvailability = useMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) => setMenuItemAvailability(id, available),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu-items"] }),
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = orders.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Kitchen · ${user!.email}`} items={getNavForRole(user!.role)}>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <ChefHat className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Kitchen</h1>
        </div>
        <div className="flex gap-3">
          <NewMenuItemDialog onCreated={() => queryClient.invalidateQueries({ queryKey: ["menu-items"] })} />
          <NewOrderDialog propertyId={selectedPropertyId} onCreated={invalidateOrders} />
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">Room service and restaurant orders, live.</p>

      {orders.isLoading ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const items = all.filter((o) => o.status === col.key);
            return (
              <div key={col.key} className="border border-hairline bg-card p-4">
                <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
                  <span className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${col.tone}`}>{col.label}</span>
                  <span className="text-xs text-subtle">{items.length}</span>
                </div>
                <div className="grid gap-3">
                  {items.map((o) => (
                    <div key={o.id} className="border border-hairline p-3">
                      <div className="text-sm font-semibold">{o.guestName}</div>
                      {o.room && <div className="text-[11px] text-subtle">Room {o.room.label}</div>}
                      <ul className="mt-2 space-y-0.5 text-[11px] text-subtle">
                        {(o.items ?? []).map((item) => (
                          <li key={item.id}>
                            {item.quantity}× {item.menuItem?.name}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {col.key === "PENDING" && (
                          <button onClick={() => doStartPreparing.mutate(o.id)} className="btn-ghost text-[11px] px-2 py-1">
                            Start preparing
                          </button>
                        )}
                        {col.key === "PREPARING" && (
                          <button onClick={() => doMarkReady.mutate(o.id)} className="btn-primary text-[11px] px-2 py-1">
                            Mark ready
                          </button>
                        )}
                        {col.key === "READY" && (
                          <button onClick={() => doMarkDelivered.mutate(o.id)} className="btn-primary text-[11px] px-2 py-1">
                            Mark delivered
                          </button>
                        )}
                        {(col.key === "PENDING" || col.key === "PREPARING") && (
                          <button onClick={() => doCancel.mutate(o.id)} className="btn-ghost text-[11px] px-2 py-1">
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {items.length === 0 && (
                    <div className="border border-dashed border-hairline p-6 text-center text-xs text-subtle">Nothing here</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-8">
        <Panel title="Menu items">
          {menuItems.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (menuItems.data ?? []).length === 0 ? (
            <p className="p-6 text-sm text-subtle">No menu items yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {(menuItems.data ?? []).map((m) => (
                <div key={m.id} className="flex items-center justify-between p-4">
                  <div>
                    <div className="text-sm font-medium">{m.name}</div>
                    <div className="text-[11px] text-subtle">
                      {m.category} · {currency(Number(m.price))}
                    </div>
                  </div>
                  <button
                    onClick={() => toggleAvailability.mutate({ id: m.id, available: !m.available })}
                    className={m.available ? "btn-primary text-xs" : "btn-ghost text-xs"}
                  >
                    {m.available ? "Available" : "Unavailable"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

function NewMenuItemDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState<MenuItemCategory>("FOOD");

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });

  const create = useMutation({
    mutationFn: () => createMenuItem({ propertyId, name, price: Number(price), category }),
    onSuccess: () => {
      toast.success("Menu item added");
      onCreated();
      setOpen(false);
      setPropertyId("");
      setName("");
      setPrice("");
      setCategory("FOOD");
    },
    onError: () => toast.error("Could not add the menu item."),
  });

  const submit = () => {
    if (!propertyId || !name.trim() || !price || Number(price) <= 0) {
      toast.error("Fill in property, name, and a valid price.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-sm">
        <Plus className="h-4 w-4" /> Menu item
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New menu item</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Added to the menu guests and staff can order from.</p>
        <div className="grid gap-4">
          <div>
            <Label>Property</Label>
            <Select value={propertyId} onValueChange={setPropertyId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Select property" />
              </SelectTrigger>
              <SelectContent>
                {(properties.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Name</Label>
            <Input className="mt-1.5" placeholder="Chicken Pilau" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label>Price (KSh)</Label>
            <Input type="number" step="0.01" className="mt-1.5" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div>
            <Label>Category</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as MenuItemCategory)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="FOOD">Food</SelectItem>
                <SelectItem value="BEVERAGE">Beverage</SelectItem>
                <SelectItem value="OTHER">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add item"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NewOrderDialog({ propertyId, onCreated }: { propertyId?: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState(propertyId ?? "");
  const [roomId, setRoomId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [menuItemId, setMenuItemId] = useState("");
  const [quantity, setQuantity] = useState("1");

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: open });
  const menuItems = useQuery({ queryKey: ["menu-items"], queryFn: () => listMenuItems(), enabled: open });
  const availableItems = (menuItems.data ?? []).filter((m) => m.available);

  const create = useMutation({
    mutationFn: () =>
      createKitchenOrder({
        propertyId: selectedPropertyId,
        roomId: roomId || undefined,
        guestName,
        items: [{ menuItemId, quantity: Number(quantity) }],
      }),
    onSuccess: () => {
      toast.success("Order sent to kitchen");
      onCreated();
      setOpen(false);
      setRoomId("");
      setGuestName("");
      setMenuItemId("");
      setQuantity("1");
    },
    onError: () => toast.error("Could not create the order."),
  });

  const submit = () => {
    if (!selectedPropertyId || !guestName.trim() || !menuItemId || Number(quantity) < 1) {
      toast.error("Fill in property, guest name, and a menu item.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New order
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New kitchen order</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Room service or restaurant order — sent straight to the kitchen board.</p>
        <div className="grid gap-4">
          <div>
            <Label>Property</Label>
            <Select value={selectedPropertyId} onValueChange={setSelectedPropertyId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Select property" />
              </SelectTrigger>
              <SelectContent>
                {(properties.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Guest name</Label>
              <Input className="mt-1.5" value={guestName} onChange={(e) => setGuestName(e.target.value)} />
            </div>
            <div>
              <Label>Room (optional)</Label>
              <Select value={roomId} onValueChange={setRoomId}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue placeholder="Dining room" />
                </SelectTrigger>
                <SelectContent>
                  {(rooms.data ?? []).map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-4">
            <div>
              <Label>Menu item</Label>
              <Select value={menuItemId} onValueChange={setMenuItemId}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue placeholder="Select item" />
                </SelectTrigger>
                <SelectContent>
                  {availableItems.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name} · {currency(Number(m.price))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-20">
              <Label>Qty</Label>
              <Input type="number" className="mt-1.5" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </div>
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send to kitchen"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
