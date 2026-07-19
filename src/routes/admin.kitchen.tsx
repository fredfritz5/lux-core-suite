import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { StatusPill } from "@/components/hospitality/status-pill";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import type { KitchenOrderStatus } from "@/lib/api/types";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/kitchen")({
  component: Kitchen,
});

const columns: { key: KitchenOrderStatus; label: string; tone: "amber" | "emerald" | "gold" | "muted" }[] = [
  { key: "PENDING", label: "New", tone: "amber" },
  { key: "PREPARING", label: "Preparing", tone: "gold" },
  { key: "READY", label: "Ready", tone: "emerald" },
  { key: "DELIVERED", label: "Delivered", tone: "muted" },
];

const menuItemSchema = z.object({
  propertyId: z.string().min(1, "Select a property"),
  name: z.string().min(1, "Name is required"),
  price: z.string().min(1, "Price is required").refine((v) => Number(v) > 0, "Must be greater than zero"),
  category: z.enum(["FOOD", "BEVERAGE", "OTHER"]),
});
type MenuItemForm = z.infer<typeof menuItemSchema>;

function NewMenuItemDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<MenuItemForm>({ resolver: zodResolver(menuItemSchema), defaultValues: { category: "FOOD" } });

  const create = useMutation({
    mutationFn: (v: MenuItemForm) => createMenuItem({ ...v, price: Number(v.price) }),
    onSuccess: () => {
      toast.success("Menu item added");
      queryClient.invalidateQueries({ queryKey: ["menu-items"] });
      reset({ category: "FOOD" });
      setOpen(false);
    },
    onError: () => toast.error("Could not add the menu item."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="ghost" size="sm">
          <Plus className="h-3.5 w-3.5" /> Menu item
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New menu item</DialogTitle>
          <DialogDescription>Added to the menu guests and staff can order from.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Property</Label>
            <Controller
              control={control}
              name="propertyId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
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
              )}
            />
            {errors.propertyId && <p className="text-xs text-danger">{errors.propertyId.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mi-name">Name</Label>
            <Input id="mi-name" placeholder="Chicken Pilau" {...register("name")} />
            {errors.name && <p className="text-xs text-danger">{errors.name.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mi-price">Price (KSh)</Label>
            <Input id="mi-price" type="number" step="0.01" {...register("price")} />
            {errors.price && <p className="text-xs text-danger">{errors.price.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Controller
              control={control}
              name="category"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FOOD">Food</SelectItem>
                    <SelectItem value="BEVERAGE">Beverage</SelectItem>
                    <SelectItem value="OTHER">Other</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Add item
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const orderSchema = z.object({
  propertyId: z.string().min(1, "Select a property"),
  roomId: z.string().optional(),
  guestName: z.string().min(1, "Guest name is required"),
  menuItemId: z.string().min(1, "Select a menu item"),
  quantity: z.string().min(1).refine((v) => Number(v) > 0, "Must be at least 1"),
});
type OrderForm = z.infer<typeof orderSchema>;

function NewOrderDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: open });
  const menuItems = useQuery({ queryKey: ["menu-items"], queryFn: () => listMenuItems(), enabled: open });
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<OrderForm>({ resolver: zodResolver(orderSchema) });

  const create = useMutation({
    mutationFn: (v: OrderForm) =>
      createKitchenOrder({
        propertyId: v.propertyId,
        roomId: v.roomId || undefined,
        guestName: v.guestName,
        items: [{ menuItemId: v.menuItemId, quantity: Number(v.quantity) }],
      }),
    onSuccess: () => {
      toast.success("Order sent to kitchen");
      queryClient.invalidateQueries({ queryKey: ["kitchen-orders"] });
      reset();
      setOpen(false);
    },
    onError: () => toast.error("Could not create the order."),
  });

  const availableItems = (menuItems.data ?? []).filter((m) => m.available);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> New order
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New kitchen order</DialogTitle>
          <DialogDescription>Room service or restaurant order — sent straight to the kitchen board.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Property</Label>
            <Controller
              control={control}
              name="propertyId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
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
              )}
            />
            {errors.propertyId && <p className="text-xs text-danger">{errors.propertyId.message}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="guestName">Guest name</Label>
              <Input id="guestName" {...register("guestName")} />
              {errors.guestName && <p className="text-xs text-danger">{errors.guestName.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Room (optional)</Label>
              <Controller
                control={control}
                name="roomId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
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
                )}
              />
            </div>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <div className="space-y-1.5">
              <Label>Menu item</Label>
              <Controller
                control={control}
                name="menuItemId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select item" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableItems.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name} · {currency(m.price)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.menuItemId && <p className="text-xs text-danger">{errors.menuItemId.message}</p>}
            </div>
            <div className="w-20 space-y-1.5">
              <Label htmlFor="quantity">Qty</Label>
              <Input id="quantity" type="number" defaultValue={1} {...register("quantity")} />
            </div>
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Send to kitchen
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Kitchen() {
  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();
  const orders = useQuery({
    queryKey: ["kitchen-orders", selectedPropertyId],
    queryFn: () => listKitchenOrders(selectedPropertyId),
  });
  const menuItems = useQuery({
    queryKey: ["menu-items", selectedPropertyId],
    queryFn: () => listMenuItems(selectedPropertyId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["kitchen-orders"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doStartPreparing = useMutation({ mutationFn: startPreparing, onSuccess: invalidate, onError });
  const doMarkReady = useMutation({ mutationFn: markReady, onSuccess: invalidate, onError });
  const doMarkDelivered = useMutation({ mutationFn: markDelivered, onSuccess: invalidate, onError });
  const doCancel = useMutation({ mutationFn: cancelOrder, onSuccess: invalidate, onError });

  const toggleAvailability = useMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) => setMenuItemAvailability(id, available),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu-items"] }),
    onError,
  });

  const all = orders.data ?? [];

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Departments"
        title="Kitchen"
        description="Room service and restaurant orders, live."
        actions={
          <>
            <NewMenuItemDialog />
            <NewOrderDialog />
          </>
        }
      />

      {orders.isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {columns.map((col) => {
            const items = all.filter((o) => o.status === col.key);
            return (
              <GlassPanel key={col.key} className="flex flex-col p-4">
                <div className="mb-4 flex items-center justify-between border-b border-white/5 pb-3">
                  <div className="flex items-center gap-2">
                    <StatusPill tone={col.tone}>{col.label}</StatusPill>
                    <span className="text-xs text-muted-foreground">{items.length}</span>
                  </div>
                </div>
                <div className="space-y-3">
                  {items.map((o) => (
                    <div
                      key={o.id}
                      className="rounded-md bg-white/[0.03] p-3 ring-1 ring-white/5 transition-colors hover:bg-white/[0.06]"
                    >
                      <div className="text-sm font-semibold text-foreground">{o.guestName}</div>
                      {o.room && <div className="text-[11px] text-muted-foreground">Room {o.room.label}</div>}
                      <ul className="mt-2 space-y-0.5 text-[11px] text-muted-foreground">
                        {(o.items ?? []).map((item) => (
                          <li key={item.id}>
                            {item.quantity}× {item.menuItem?.name}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {col.key === "PENDING" && (
                          <PrimaryButton variant="ghost" size="sm" onClick={() => doStartPreparing.mutate(o.id)}>
                            Start preparing
                          </PrimaryButton>
                        )}
                        {col.key === "PREPARING" && (
                          <PrimaryButton variant="emerald" size="sm" onClick={() => doMarkReady.mutate(o.id)}>
                            Mark ready
                          </PrimaryButton>
                        )}
                        {col.key === "READY" && (
                          <PrimaryButton variant="emerald" size="sm" onClick={() => doMarkDelivered.mutate(o.id)}>
                            Mark delivered
                          </PrimaryButton>
                        )}
                        {(col.key === "PENDING" || col.key === "PREPARING") && (
                          <PrimaryButton variant="outline" size="sm" onClick={() => doCancel.mutate(o.id)}>
                            Cancel
                          </PrimaryButton>
                        )}
                      </div>
                    </div>
                  ))}
                  {items.length === 0 && (
                    <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-muted-foreground">
                      Nothing here
                    </div>
                  )}
                </div>
              </GlassPanel>
            );
          })}
        </div>
      )}

      <GlassPanel className="mt-8 overflow-hidden">
        <div className="border-b border-white/5 p-5">
          <div className="text-eyebrow">Menu</div>
          <h2 className="mt-1 font-display text-lg font-medium">Items</h2>
        </div>
        {menuItems.isLoading ? (
          <div className="grid h-32 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (menuItems.data ?? []).length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No menu items yet.</p>
        ) : (
          <div className="divide-y divide-white/5">
            {(menuItems.data ?? []).map((m) => (
              <div key={m.id} className="flex items-center justify-between p-4">
                <div>
                  <div className="text-sm font-medium">{m.name}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {m.category} · {currency(m.price)}
                  </div>
                </div>
                <PrimaryButton
                  variant={m.available ? "emerald" : "outline"}
                  size="sm"
                  onClick={() => toggleAvailability.mutate({ id: m.id, available: !m.available })}
                >
                  {m.available ? "Available" : "Unavailable"}
                </PrimaryButton>
              </div>
            ))}
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
