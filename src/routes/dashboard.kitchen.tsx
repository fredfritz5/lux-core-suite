import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChefHat, Loader2, Plus, Settings2, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import {
  assignKitchenOrder,
  cancelOrder,
  createKitchenOrder,
  createMenuItem,
  createMenuItemOption,
  createMenuItemOptionGroup,
  deleteMenuItemOption,
  deleteMenuItemOptionGroup,
  listKitchenOrders,
  listMenuItems,
  markDelivered,
  markReady,
  setMenuItemAvailability,
  startPreparing,
} from "@/lib/api/kitchen";
import { listProperties, listRooms, listStaff } from "@/lib/api/tenants";
import { currency } from "@/lib/format";
import { useNavForRole } from "@/lib/role-nav";
import type { KitchenOrderStatus, MenuItem, MenuItemCategory } from "@/lib/api/types";

const UNASSIGNED = "UNASSIGNED";

export const Route = createFileRoute("/dashboard/kitchen")({
  head: () => ({ meta: [{ title: "Kitchen — Hospitality Core" }, { name: "robots", content: "noindex" }] }),
  component: () => <KitchenPage />,
});

const COLUMNS: { key: KitchenOrderStatus; label: string; tone: string }[] = [
  { key: "PENDING", label: "New", tone: "bg-primary/15 text-primary" },
  { key: "PREPARING", label: "Preparing", tone: "bg-ink text-white" },
  { key: "READY", label: "Ready", tone: "bg-primary text-primary-foreground" },
  { key: "DELIVERED", label: "Delivered", tone: "bg-hairline text-subtle" },
];

function KitchenPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "KITCHEN", "FRONT_DESK"]);
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const orders = useQuery({
    queryKey: ["kitchen-orders", filterPropertyId],
    queryFn: () => listKitchenOrders(filterPropertyId),
    enabled: isReady,
  });
  const menuItems = useQuery({
    queryKey: ["menu-items", filterPropertyId],
    queryFn: () => listMenuItems(filterPropertyId),
    enabled: isReady,
  });
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => listStaff(), enabled: isReady });

  const invalidateOrders = () => queryClient.invalidateQueries({ queryKey: ["kitchen-orders"] });
  const onError = (error: unknown) => toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doStartPreparing = useMutation({ mutationFn: startPreparing, onSuccess: invalidateOrders, onError });
  const doMarkReady = useMutation({ mutationFn: markReady, onSuccess: invalidateOrders, onError });
  const doMarkDelivered = useMutation({ mutationFn: markDelivered, onSuccess: invalidateOrders, onError });
  const doCancel = useMutation({ mutationFn: cancelOrder, onSuccess: invalidateOrders, onError });
  const doAssign = useMutation({
    mutationFn: ({ id, assignedToUserId }: { id: string; assignedToUserId: string | null }) =>
      assignKitchenOrder(id, assignedToUserId),
    onSuccess: invalidateOrders,
    onError,
  });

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
    <OpsShell brand="Hospitality" role={`Kitchen · ${user!.email}`} items={useNavForRole(user!.role)} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <ChefHat className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Kitchen</h1>
        </div>
        <div className="flex items-center gap-3">
          <NewMenuItemDialog onCreated={() => queryClient.invalidateQueries({ queryKey: ["menu-items"] })} />
          <NewOrderDialog propertyId={filterPropertyId} onCreated={invalidateOrders} />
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
                        {(o.items ?? []).map((item) => {
                          const opts = (item.options ?? []).map((op) => op.name).join(", ");
                          return (
                            <li key={item.id}>
                              {item.quantity}× {item.menuItem?.name}
                              {opts && <span> ({opts})</span>}
                            </li>
                          );
                        })}
                      </ul>
                      <Select
                        value={o.assignedToUserId ?? UNASSIGNED}
                        onValueChange={(v) => doAssign.mutate({ id: o.id, assignedToUserId: v === UNASSIGNED ? null : v })}
                      >
                        <SelectTrigger className="mt-2 h-7 text-[11px]">
                          <SelectValue placeholder="Unassigned" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                          {(staff.data ?? []).map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.fullName || s.email}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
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
                      {(m.optionGroups ?? []).length > 0 && ` · ${m.optionGroups!.length} option group${m.optionGroups!.length === 1 ? "" : "s"}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <ManageOptionsDialog
                      menuItem={m}
                      onChanged={() => queryClient.invalidateQueries({ queryKey: ["menu-items"] })}
                    />
                    <button
                      onClick={() => toggleAvailability.mutate({ id: m.id, available: !m.available })}
                      className={m.available ? "btn-primary text-xs" : "btn-ghost text-xs"}
                    >
                      {m.available ? "Available" : "Unavailable"}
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
            <Label>Branch</Label>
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

// Lets staff add/remove customization groups (e.g. "Size") and their
// options (e.g. "Large", +KSh 200) for one specific menu item. An item with
// no groups behaves exactly as before everywhere else in the app — this
// dialog is the only place groups/options get created at all.
// A group is one of exactly two simple kinds — no numbers for staff to
// configure: a Variant (guest must pick exactly one, e.g. Size) or Toppings
// (guest can pick any number of them, e.g. Extra cheese + Extra sauce
// together). Maps to minSelect/maxSelect under the hood, but staff never
// see or set those numbers directly.
const GROUP_TYPES = {
  VARIANT: { label: "Variant — guest picks one", minSelect: 1, maxSelect: 1 },
  TOPPINGS: { label: "Toppings — guest can pick any number", minSelect: 0, maxSelect: 20 },
} as const;
type GroupType = keyof typeof GROUP_TYPES;

function groupTypeLabel(minSelect: number, maxSelect: number): string {
  return maxSelect === 1 ? "Pick one" : "Pick any";
}

function ManageOptionsDialog({ menuItem, onChanged }: { menuItem: MenuItem; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupType, setGroupType] = useState<GroupType>("VARIANT");
  const [optionDrafts, setOptionDrafts] = useState<Record<string, { name: string; priceDelta: string }>>({});

  const addGroup = useMutation({
    mutationFn: () =>
      createMenuItemOptionGroup({
        menuItemId: menuItem.id,
        name: groupName,
        minSelect: GROUP_TYPES[groupType].minSelect,
        maxSelect: GROUP_TYPES[groupType].maxSelect,
      }),
    onSuccess: () => {
      setGroupName("");
      setGroupType("VARIANT");
      onChanged();
    },
    onError: () => toast.error("Could not add that group."),
  });

  const removeGroup = useMutation({
    mutationFn: (groupId: string) => deleteMenuItemOptionGroup(groupId),
    onSuccess: onChanged,
    onError: () => toast.error("Could not remove that group."),
  });

  const addOption = useMutation({
    mutationFn: (groupId: string) =>
      createMenuItemOption({
        groupId,
        name: optionDrafts[groupId]?.name ?? "",
        priceDelta: Number(optionDrafts[groupId]?.priceDelta || 0),
      }),
    onSuccess: (_data, groupId) => {
      setOptionDrafts((d) => ({ ...d, [groupId]: { name: "", priceDelta: "" } }));
      onChanged();
    },
    onError: () => toast.error("Could not add that option."),
  });

  const removeOption = useMutation({
    mutationFn: (optionId: string) => deleteMenuItemOption(optionId),
    onSuccess: onChanged,
    onError: () => toast.error("Could not remove that option."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-xs inline-flex items-center gap-1.5">
        <Settings2 className="h-3.5 w-3.5" /> Options
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">{menuItem.name} — customization options</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Add what this item comes with — a group like "Size" (guest picks one) or "Toppings" (guest can pick any
          number), then list its choices underneath it.
        </p>
        <div className="space-y-4 max-h-[50vh] overflow-y-auto">
          {(menuItem.optionGroups ?? []).map((g) => (
            <div key={g.id} className="border border-hairline p-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium">
                  {g.name} <span className="text-[11px] text-subtle">({groupTypeLabel(g.minSelect, g.maxSelect)})</span>
                </div>
                <button onClick={() => removeGroup.mutate(g.id)} className="text-subtle hover:text-destructive">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <ul className="mt-2 space-y-1">
                {g.options.map((o) => (
                  <li key={o.id} className="flex items-center justify-between text-xs">
                    <span>
                      {o.name} {Number(o.priceDelta) !== 0 && <span className="text-subtle">({currency(o.priceDelta)})</span>}
                    </span>
                    <button onClick={() => removeOption.mutate(o.id)} className="text-subtle hover:text-destructive">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex gap-2">
                <Input
                  placeholder="Option name"
                  className="text-xs h-8"
                  value={optionDrafts[g.id]?.name ?? ""}
                  onChange={(e) => setOptionDrafts((d) => ({ ...d, [g.id]: { ...d[g.id], name: e.target.value, priceDelta: d[g.id]?.priceDelta ?? "" } }))}
                />
                <Input
                  type="number"
                  placeholder="+price"
                  className="text-xs h-8 w-24"
                  value={optionDrafts[g.id]?.priceDelta ?? ""}
                  onChange={(e) => setOptionDrafts((d) => ({ ...d, [g.id]: { ...d[g.id], name: d[g.id]?.name ?? "", priceDelta: e.target.value } }))}
                />
                <button
                  onClick={() => addOption.mutate(g.id)}
                  disabled={!optionDrafts[g.id]?.name?.trim() || addOption.isPending}
                  className="btn-ghost text-xs shrink-0 disabled:opacity-50"
                >
                  Add
                </button>
              </div>
            </div>
          ))}
          {(menuItem.optionGroups ?? []).length === 0 && (
            <p className="text-sm text-subtle">No option groups yet.</p>
          )}
        </div>
        <div className="border-t border-hairline pt-4">
          <Label>New group</Label>
          <div className="mt-1.5 flex gap-2">
            <Input placeholder="e.g. Size, Toppings" className="text-sm" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
            <Select value={groupType} onValueChange={(v) => setGroupType(v as GroupType)}>
              <SelectTrigger className="text-sm w-48 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(GROUP_TYPES).map(([key, t]) => (
                  <SelectItem key={key} value={key}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <button
            onClick={() => addGroup.mutate()}
            disabled={!groupName.trim() || addGroup.isPending}
            className="btn-primary text-xs mt-2 disabled:opacity-50"
          >
            {addGroup.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add group"}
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
  const [selections, setSelections] = useState<Record<string, string[]>>({});

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: open });
  const menuItems = useQuery({ queryKey: ["menu-items"], queryFn: () => listMenuItems(), enabled: open });
  const availableItems = (menuItems.data ?? []).filter((m) => m.available);
  const selectedItem = availableItems.find((m) => m.id === menuItemId);
  const groups = selectedItem?.optionGroups ?? [];
  const optionsValid = groups.every((g) => {
    const picked = selections[g.id] ?? [];
    return picked.length >= g.minSelect && picked.length <= g.maxSelect;
  });

  const create = useMutation({
    mutationFn: () =>
      createKitchenOrder({
        propertyId: selectedPropertyId,
        roomId: roomId || undefined,
        guestName,
        items: [{ menuItemId, quantity: Number(quantity), optionIds: Object.values(selections).flat() }],
      }),
    onSuccess: () => {
      toast.success("Order sent to kitchen");
      onCreated();
      setOpen(false);
      setRoomId("");
      setGuestName("");
      setMenuItemId("");
      setQuantity("1");
      setSelections({});
    },
    onError: () => toast.error("Could not create the order."),
  });

  const submit = () => {
    if (!selectedPropertyId || !guestName.trim() || !menuItemId || Number(quantity) < 1) {
      toast.error("Fill in property, guest name, and a menu item.");
      return;
    }
    if (!optionsValid) {
      toast.error("Finish the required options for this item.");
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
            <Label>Branch</Label>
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
              <Select
                value={menuItemId}
                onValueChange={(v) => {
                  setMenuItemId(v);
                  setSelections({});
                }}
              >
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

          {groups.length > 0 && (
            <div className="space-y-3 border border-hairline p-3">
              {groups.map((g) => {
                const picked = selections[g.id] ?? [];
                const isSingle = g.maxSelect === 1;
                return (
                  <div key={g.id}>
                    <Label className="text-xs">
                      {g.name}
                      {g.minSelect > 0 && <span className="text-destructive"> *</span>}
                    </Label>
                    {isSingle ? (
                      <RadioGroup
                        className="mt-1.5"
                        value={picked[0] ?? ""}
                        onValueChange={(v) => setSelections((s) => ({ ...s, [g.id]: [v] }))}
                      >
                        {g.options.map((o) => (
                          <label key={o.id} className="flex items-center gap-2 py-0.5 text-xs">
                            <RadioGroupItem value={o.id} />
                            {o.name}
                            {Number(o.priceDelta) !== 0 && <span className="text-subtle">({currency(o.priceDelta)})</span>}
                          </label>
                        ))}
                      </RadioGroup>
                    ) : (
                      <div className="mt-1.5 space-y-0.5">
                        {g.options.map((o) => {
                          const checked = picked.includes(o.id);
                          const atMax = picked.length >= g.maxSelect && !checked;
                          return (
                            <label key={o.id} className="flex items-center gap-2 py-0.5 text-xs">
                              <Checkbox
                                checked={checked}
                                disabled={atMax}
                                onCheckedChange={(v) =>
                                  setSelections((s) => ({
                                    ...s,
                                    [g.id]: v ? [...picked, o.id] : picked.filter((id) => id !== o.id),
                                  }))
                                }
                              />
                              {o.name}
                              {Number(o.priceDelta) !== 0 && <span className="text-subtle">({currency(o.priceDelta)})</span>}
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send to kitchen"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
