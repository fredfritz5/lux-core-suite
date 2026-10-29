import { ChargeToRoomPanel } from "@/components/payments/ChargeToRoomPanel";
import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChefHat, Loader2, Plus, Settings2, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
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
  addItemsToKitchenOrder,
  applyKitchenOrderDiscount,
  applyPromoCode,
  assignKitchenOrder,
  cancelOrder,
  createKitchenOrder,
  createMenuItemOption,
  createMenuItemOptionGroup,
  deleteMenuItemOption,
  deleteMenuItemOptionGroup,
  getKitchenOrderBalance,
  holdOrder,
  listKitchenOrders,
  listMenuItems,
  markDelivered,
  markReady,
  mergeOrders,
  payKitchenOrder,
  reassignKitchenOrderServer,
  resumeOrder,
  setMenuItemAvailability,
  splitKitchenOrder,
  startPreparing,
  transferKitchenOrderTable,
  voidKitchenOrder,
  voidOrderItem,
} from "@/lib/api/kitchen";
import { getKitchenStationQueue, listKitchenStations } from "@/lib/api/restaurantMenu";
import { listTableReservations } from "@/lib/api/restaurantReservations";
import { listProperties, listRooms } from "@/lib/api/tenants";
import { listDiningAreas, listTables } from "@/lib/api/restaurant";
import { listStaff } from "@/lib/api/staff";
import { listCombos, listItemVariants, type Combo } from "@/lib/api/pricing";
import { currency } from "@/lib/format";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import type { KitchenOrder, KitchenOrderStatus, MenuItem } from "@/lib/api/types";

const UNASSIGNED = "UNASSIGNED";

interface KitchenSearch {
  tableId?: string;
  // Restaurant Business Unit Program, Phase 12 — the Reservations page's
  // "Seat" button links here with both tableId and reservationId so
  // NewOrderDialog can pre-fill the party's details and pass
  // tableReservationId through, auto-transitioning that reservation to
  // SEATED once the order is placed.
  reservationId?: string;
}

// A table's "Take order" button (dashboard.restaurant.tables.tsx) links
// here with ?tableId=... so seating a walk-in actually leads somewhere —
// the Phase 2 Restaurant audit's exact "dead end" finding otherwise.
export const Route = createFileRoute("/dashboard/kitchen")({
  head: () => ({ meta: [{ title: "Kitchen | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): KitchenSearch => ({
    tableId: typeof search.tableId === "string" ? search.tableId : undefined,
    reservationId: typeof search.reservationId === "string" ? search.reservationId : undefined,
  }),
  component: () => <KitchenPage />,
});

const COLUMNS: { key: KitchenOrderStatus; label: string; tone: string }[] = [
  { key: "PENDING", label: "New", tone: "bg-primary/15 text-primary" },
  { key: "PREPARING", label: "Preparing", tone: "bg-ink text-white" },
  { key: "READY", label: "Ready", tone: "bg-primary text-primary-foreground" },
  { key: "DELIVERED", label: "Delivered", tone: "bg-hairline text-subtle" },
  // A PAID order needs somewhere to live too — otherwise void (which the
  // backend supports on a PAID order, refunding it automatically) has
  // nothing to act on once payment's recorded. Capped to the most recent
  // 15 client-side (PAID_COLUMN_LIMIT below) so this doesn't grow
  // unbounded over a long shift; there's no "completed orders" archive
  // view yet — a reasonable follow-up, not attempted this pass.
  { key: "PAID", label: "Paid", tone: "bg-primary/10 text-primary" },
];

const PAID_COLUMN_LIMIT = 15;

function KitchenPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { filterPropertyId } = usePropertyContext();
  const { tableId, reservationId } = Route.useSearch();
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
  const stations = useQuery({ queryKey: ["kitchen-stations", filterPropertyId], queryFn: listKitchenStations, enabled: isReady });
  const [stationFilter, setStationFilter] = useState("");

  const invalidateOrders = () => queryClient.invalidateQueries({ queryKey: ["kitchen-orders"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed. Please try again.");

  const doStartPreparing = useMutation({ mutationFn: startPreparing, onSuccess: invalidateOrders, onError });
  const doMarkReady = useMutation({ mutationFn: markReady, onSuccess: invalidateOrders, onError });
  const doMarkDelivered = useMutation({ mutationFn: markDelivered, onSuccess: invalidateOrders, onError });
  const doCancel = useMutation({ mutationFn: cancelOrder, onSuccess: invalidateOrders, onError });
  const doAssign = useMutation({
    mutationFn: ({ id, assignedToStaffId }: { id: string; assignedToStaffId: string | null }) =>
      assignKitchenOrder(id, assignedToStaffId),
    onSuccess: invalidateOrders,
    onError,
  });
  const onOrderChanged = () => {
    invalidateOrders();
    queryClient.invalidateQueries({ queryKey: ["restaurant", "tables"] });
  };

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

  const allStations = stations.data ?? [];
  const all = (orders.data ?? []).filter(
    (o) => !stationFilter || (o.items ?? []).some((item) => item.stationId === stationFilter),
  );

  return (
    <OpsShell brand="Hospitality" role={`Kitchen · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <ChefHat className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Kitchen</h1>
        </div>
        <div className="flex items-center gap-3">
          {allStations.length > 0 && (
            <Select value={stationFilter || "ALL"} onValueChange={(v) => setStationFilter(v === "ALL" ? "" : v)}>
              <SelectTrigger className="h-9 w-40 text-xs">
                <SelectValue placeholder="All stations" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All stations</SelectItem>
                {allStations.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {stationFilter && <StationDisplayDialog stationId={stationFilter} stationName={allStations.find((s) => s.id === stationFilter)?.name ?? "Station"} />}
          <NewOrderDialog propertyId={filterPropertyId} initialTableId={tableId} initialReservationId={reservationId} onCreated={invalidateOrders} />
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">
        {stationFilter ? "Filtered to one kitchen station. " : ""}Room service and restaurant orders, live.
      </p>

      {orders.isLoading ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {COLUMNS.map((col) => {
            const items = all.filter((o) => o.status === col.key).slice(0, col.key === "PAID" ? PAID_COLUMN_LIMIT : undefined);
            return (
              <div key={col.key} className="border border-hairline bg-card p-4">
                <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
                  <span className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${col.tone}`}>{col.label}</span>
                  <span className="text-xs text-subtle">{items.length}</span>
                </div>
                <div className="grid gap-3">
                  {items.map((o) => (
                    <OrderCard
                      key={o.id}
                      order={o}
                      payable={col.key === "DELIVERED" && !o.roomId}
                      staff={staff.data ?? []}
                      menuItems={menuItems.data ?? []}
                      mergeCandidates={all.filter((c) => c.id !== o.id && !["PAID", "VOIDED", "CANCELLED"].includes(c.status))}
                      stationFilter={stationFilter}
                      onAssign={(assignedToStaffId) => doAssign.mutate({ id: o.id, assignedToStaffId })}
                      onStartPreparing={col.key === "PENDING" && !o.isOnHold ? () => doStartPreparing.mutate(o.id) : undefined}
                      onMarkReady={col.key === "PREPARING" ? () => doMarkReady.mutate(o.id) : undefined}
                      onMarkDelivered={col.key === "READY" ? () => doMarkDelivered.mutate(o.id) : undefined}
                      onCancel={col.key === "PENDING" || col.key === "PREPARING" ? () => doCancel.mutate(o.id) : undefined}
                      onChanged={onOrderChanged}
                    />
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
        <Panel
          title="Menu items"
          action={
            <Link to="/dashboard/restaurant/menu" className="btn-ghost text-xs">
              Manage the menu
            </Link>
          }
        >
          {menuItems.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (menuItems.data ?? []).length === 0 ? (
            <p className="p-6 text-sm text-subtle">
              No menu items yet. Add some from{" "}
              <Link to="/dashboard/restaurant/menu" className="link-underline">
                Restaurant → Menu
              </Link>
              .
            </p>
          ) : (
            <div className="divide-y divide-hairline">
              {(menuItems.data ?? []).map((m) => (
                <div key={m.id} className="flex items-center justify-between p-4">
                  <div>
                    <div className="text-sm font-medium">{m.name}</div>
                    <div className="text-[11px] text-subtle">
                      {m.category?.name ?? "Uncategorized"} · {currency(Number(m.price))}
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

// A focused, single-station production queue — for a wall-mounted expo/
// station display, not another way to browse the whole Kanban board.
// Flat list of individual lines (not whole order cards), oldest first,
// large enough to read from a few feet away. Auto-refreshes on its own
// short interval since a kitchen display should never need a manual
// reload mid-service.
function StationDisplayDialog({ stationId, stationName }: { stationId: string; stationName: string }) {
  const [open, setOpen] = useState(false);
  const queue = useQuery({
    queryKey: ["kitchen-station-queue", stationId],
    queryFn: () => getKitchenStationQueue(stationId),
    enabled: open,
    refetchInterval: open ? 10_000 : false,
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-xs">Station display</DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-sans">{stationName} · queue</DialogTitle>
        </DialogHeader>
        {queue.isLoading ? (
          <div className="grid h-32 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-subtle" />
          </div>
        ) : (queue.data ?? []).length === 0 ? (
          <p className="p-6 text-center text-sm text-subtle">Nothing waiting on this station right now.</p>
        ) : (
          <ul className="divide-y divide-hairline max-h-[60vh] overflow-y-auto">
            {(queue.data ?? []).map((item) => (
              <li key={item.orderItemId} className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-base font-semibold">
                    {item.quantity}× {item.itemName}
                    {item.variantName && <span className="font-normal text-subtle"> ({item.variantName})</span>}
                  </span>
                  <span className="shrink-0 text-[10px] uppercase tracking-wide text-subtle">{item.orderStatus}</span>
                </div>
                <div className="mt-0.5 text-xs text-subtle">
                  {item.tableName ? `Table ${item.tableName}` : item.orderType.replace(/_/g, " ")} · {item.guestName}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

const UNASSIGNED_LABEL = "Unassigned";

// One order card in the Kanban board. Fetches its own balance (only once
// it's actually payable — DELIVERED, no room) so split/partial payment
// and a manager's one-time discount both have somewhere to read/show the
// real remaining amount. Kept as its own component (not inlined in the
// render loop) since it owns this per-card query plus a fair amount of
// transient discount/void popover state.
function OrderCard({
  order,
  payable,
  staff,
  menuItems,
  mergeCandidates,
  stationFilter,
  onAssign,
  onStartPreparing,
  onMarkReady,
  onMarkDelivered,
  onCancel,
  onChanged,
}: {
  order: KitchenOrder;
  payable: boolean;
  staff: { id: string; fullName: string }[];
  menuItems: MenuItem[];
  mergeCandidates: KitchenOrder[];
  // Which kitchen station the board is currently filtered to, if any —
  // an order can still show here because ONE of its lines matches (see
  // the board's own filter above OrderCard), but a cook viewing "just my
  // station" needs the OTHER lines in the same order visually
  // de-emphasized rather than looking identical to their own.
  stationFilter?: string;
  onAssign: (staffId: string | null) => void;
  onStartPreparing?: () => void;
  onMarkReady?: () => void;
  onMarkDelivered?: () => void;
  onCancel?: () => void;
  onChanged: () => void;
}) {
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [mpesaOpen, setMpesaOpen] = useState(false);
  const [mpesaPhone, setMpesaPhone] = useState("");
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdReason, setHoldReasonState] = useState("");
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitItemIds, setSplitItemIds] = useState<string[]>([]);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [addItemMenuItemId, setAddItemMenuItemId] = useState("");
  const [addItemQty, setAddItemQty] = useState("1");
  const [cardCheckoutUrl, setCardCheckoutUrl] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const balance = useQuery({
    queryKey: ["kitchen-order-balance", order.id],
    queryFn: () => getKitchenOrderBalance(order.id),
    enabled: payable,
  });

  // Refetching on error (not just on success) matters here: a 409 usually
  // means the order's real state moved out from under this card (e.g.
  // voided from another tab/device) — without this, the card keeps
  // showing a now-invalid action (like "Pay") that will just 409 again on
  // every retry, since nothing ever told the UI the order changed.
  const onError = (error: unknown) => {
    toast.error(error instanceof ApiError ? error.message : "That action failed.");
    onChanged();
  };
  const refreshBalance = () => balance.refetch();

  const applyDiscount = useMutation({
    mutationFn: () => applyKitchenOrderDiscount(order.id, { discountAmount: Number(discountAmount), discountReason: discountReason || undefined }),
    onSuccess: () => {
      toast.success("Discount applied");
      setDiscountOpen(false);
      setDiscountAmount("");
      setDiscountReason("");
      refreshBalance();
    },
    onError,
  });

  const redeemPromo = useMutation({
    mutationFn: () => applyPromoCode(order.id, promoCode),
    onSuccess: (data) => {
      toast.success(`Promo "${data.promotionCode}" applied: ${currency(data.discountAmount)} off`);
      setPromoCode("");
      refreshBalance();
    },
    onError,
  });

  const pay = useMutation({
    mutationFn: (method: "CASH" | "CARD") => payKitchenOrder(order.id, { method, amount: payAmount ? Number(payAmount) : undefined }),
    onSuccess: (data) => {
      if (data.paymentPending && data.checkoutUrl) {
        setCardCheckoutUrl(data.checkoutUrl);
        setPayAmount("");
        return;
      }
      toast.success(data.status === "PAID" ? "Payment recorded. Order settled" : "Partial payment recorded");
      setPayAmount("");
      onChanged();
      refreshBalance();
    },
    onError,
  });

  // M-Pesa doesn't settle immediately like cash/card — the order stays
  // unpaid until Safaricom's callback confirms the STK push, so this
  // just confirms the prompt was sent rather than claiming the bill is
  // now settled.
  const payMpesa = useMutation({
    mutationFn: () => payKitchenOrder(order.id, { method: "MPESA", amount: payAmount ? Number(payAmount) : undefined, phoneNumber: mpesaPhone }),
    onSuccess: () => {
      toast.success("M-Pesa prompt sent. Order settles once the guest enters their PIN");
      setMpesaOpen(false);
      setMpesaPhone("");
      setPayAmount("");
    },
    onError,
  });

  const doVoid = useMutation({
    mutationFn: () => voidKitchenOrder(order.id, { reason: voidReason || undefined }),
    onSuccess: () => {
      toast.success("Order voided");
      setVoidOpen(false);
      onChanged();
    },
    onError,
  });

  const doHold = useMutation({
    mutationFn: () => holdOrder(order.id, { reason: holdReason || undefined }),
    onSuccess: () => {
      toast.success("Order put on hold");
      setHoldOpen(false);
      setHoldReasonState("");
      onChanged();
    },
    onError,
  });

  const doResume = useMutation({
    mutationFn: () => resumeOrder(order.id),
    onSuccess: () => {
      toast.success("Order resumed");
      onChanged();
    },
    onError,
  });

  const doVoidItem = useMutation({
    mutationFn: (itemId: string) => voidOrderItem(order.id, itemId, {}),
    onSuccess: () => {
      toast.success("Line voided");
      onChanged();
      refreshBalance();
    },
    onError,
  });

  const doSplit = useMutation({
    mutationFn: () => splitKitchenOrder(order.id, splitItemIds),
    onSuccess: () => {
      toast.success("Split into a new check");
      setSplitOpen(false);
      setSplitItemIds([]);
      onChanged();
    },
    onError,
  });

  const doMerge = useMutation({
    mutationFn: () => mergeOrders(order.id, mergeTargetId),
    onSuccess: () => {
      toast.success("Order merged");
      setMergeOpen(false);
      setMergeTargetId("");
      onChanged();
    },
    onError,
  });

  const doAddItem = useMutation({
    mutationFn: () => addItemsToKitchenOrder(order.id, [{ menuItemId: addItemMenuItemId, quantity: Number(addItemQty) || 1 }]),
    onSuccess: () => {
      toast.success("Item added");
      setAddItemOpen(false);
      setAddItemMenuItemId("");
      setAddItemQty("1");
      onChanged();
    },
    onError,
  });

  // Restaurant Business Unit Program, Phase 4 (table operations) — a
  // dine-in party moving tables mid-service, or a shift handoff changing
  // who's serving this ticket. Both stay live only for orders still in
  // play (transferTable is rejected server-side once PAID/VOIDED/
  // CANCELLED; reassignServer has no such restriction but is only shown
  // for non-terminal orders here to keep the card's controls focused on
  // what's actually still actionable).
  const isTransferable = order.orderType === "DINE_IN" && !["PAID", "VOIDED", "CANCELLED"].includes(order.status);
  const tables = useQuery({ queryKey: ["restaurant", "tables"], queryFn: () => listTables(), enabled: isTransferable });

  const transferTable = useMutation({
    mutationFn: (restaurantTableId: string) => transferKitchenOrderTable(order.id, restaurantTableId),
    onSuccess: () => {
      toast.success("Order moved to the new table");
      onChanged();
      queryClient.invalidateQueries({ queryKey: ["restaurant", "tables"] });
    },
    onError,
  });

  const reassignServer = useMutation({
    mutationFn: (takenByStaffId: string | null) => reassignKitchenOrderServer(order.id, takenByStaffId),
    onSuccess: onChanged,
    onError,
  });

  const due = balance.data?.balance;

  return (
    <div className="border border-hairline p-3">
      <div className="text-sm font-semibold">
        {order.guestName}
        {order.guestId && <span className="ml-1.5 text-[10px] font-normal text-primary" title="Recognized returning customer">· known guest</span>}
      </div>
      <div className="text-[10px] uppercase tracking-wide text-subtle">{order.orderType.replace("_", " ")}</div>
      {order.room && <div className="text-[11px] text-subtle">Room {order.room.label} · added to the guest bill</div>}
      {order.restaurantTable && <div className="text-[11px] text-subtle">Table {order.restaurantTable.name}</div>}
      {order.isOnHold && (
        <div className="mt-1 inline-block px-1.5 py-0.5 text-[9px] uppercase tracking-wide font-medium bg-destructive/15 text-destructive">
          On hold{order.holdReason ? `: ${order.holdReason}` : ""}
        </div>
      )}
      {/* EPIC 1 gap-closure — per-line void: only before the order's first
          payment, same restriction the backend enforces (see
          kitchenService.voidOrderItem's own comment). */}
      {(() => {
        const canVoidLines = !["PAID", "VOIDED", "CANCELLED"].includes(order.status) && !(payable && (balance.data?.totalPaid ?? 0) > 0);
        return (
          <ul className="mt-2 space-y-0.5 text-[11px] text-subtle">
            {(order.items ?? []).map((item) => {
              // A combo can span several stations (never snapshotted to
              // one itself — see KitchenOrderItem.stationId's own schema
              // comment), so it's never dimmed by a station filter; a
              // plain line dims when the board is filtered to a station
              // this specific line doesn't belong to.
              const dimmed = !item.comboId && Boolean(stationFilter) && item.stationId !== stationFilter;
              if (item.comboId) {
                const parts = (item.comboSelections ?? []).map((s) => s.itemName).join(", ");
                return (
                  <li key={item.id} className={`flex items-center justify-between gap-1.5 ${item.voidedAt ? "line-through opacity-50" : ""}`}>
                    <span>
                      {item.quantity}× {item.comboName}
                      {parts && <span> ({parts})</span>}
                    </span>
                    {canVoidLines && !item.voidedAt && (
                      <button onClick={() => doVoidItem.mutate(item.id)} className="shrink-0 text-destructive hover:underline" title="Void this line">
                        void
                      </button>
                    )}
                  </li>
                );
              }
              const opts = (item.options ?? []).map((op) => op.name).join(", ");
              return (
                <li
                  key={item.id}
                  className={`flex items-center justify-between gap-1.5 ${item.voidedAt ? "line-through opacity-50" : ""} ${dimmed ? "opacity-40" : ""}`}
                >
                  <span>
                    {item.quantity}× {item.menuItem?.name}
                    {item.variantName && <span> ({item.variantName})</span>}
                    {opts && <span> ({opts})</span>}
                    {item.stationName && (
                      <span className={dimmed ? "ml-1 text-subtle" : "ml-1 font-medium text-primary"}>· {item.stationName}</span>
                    )}
                  </span>
                  {canVoidLines && !item.voidedAt && (
                    <button onClick={() => doVoidItem.mutate(item.id)} className="shrink-0 text-destructive hover:underline" title="Void this line">
                      void
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        );
      })()}
      <Select value={order.assignedToStaffId ?? UNASSIGNED} onValueChange={(v) => onAssign(v === UNASSIGNED ? null : v)}>
        <SelectTrigger className="mt-2 h-7 text-[11px]">
          <SelectValue placeholder={UNASSIGNED_LABEL} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={UNASSIGNED}>{UNASSIGNED_LABEL}</SelectItem>
          {staff.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {s.fullName}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {isTransferable && (
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <Select value={order.takenByStaffId ?? UNASSIGNED} onValueChange={(v) => reassignServer.mutate(v === UNASSIGNED ? null : v)}>
            <SelectTrigger className="h-7 text-[11px]">
              <SelectValue placeholder="Server" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNASSIGNED}>No server</SelectItem>
              {staff.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={order.restaurantTableId ?? ""} onValueChange={(v) => transferTable.mutate(v)}>
            <SelectTrigger className="h-7 text-[11px]">
              <SelectValue placeholder="Table" />
            </SelectTrigger>
            <SelectContent>
              {(tables.data ?? []).map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {payable && due !== undefined && (
        <div className="mt-3 flex items-center justify-between rounded-md bg-primary-wash px-3 py-2">
          <span className="text-[11px] uppercase tracking-wide text-subtle">Balance due</span>
          <span className={`text-base font-semibold tabular-nums ${balance.data!.totalPaid > 0 ? "text-primary" : "text-foreground"}`}>
            {currency(due)}
            {balance.data!.totalPaid > 0 && <span className="ml-1 text-[11px] font-normal text-subtle">({currency(balance.data!.totalPaid)} paid)</span>}
          </span>
        </div>
      )}

      {payable && discountOpen && (
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <Input
            type="number"
            placeholder="Discount"
            className="h-7 text-[11px]"
            value={discountAmount}
            onChange={(e) => setDiscountAmount(e.target.value)}
          />
          <Input
            placeholder="Reason"
            className="h-7 text-[11px]"
            value={discountReason}
            onChange={(e) => setDiscountReason(e.target.value)}
          />
          <button
            onClick={() => applyDiscount.mutate()}
            disabled={!discountAmount || applyDiscount.isPending || Boolean(balance.data && balance.data.totalPaid > 0)}
            className="btn-primary col-span-2 text-[11px] px-2 py-1 disabled:opacity-50"
          >
            {balance.data && balance.data.totalPaid > 0 ? "Already part-paid. Can't discount now" : "Apply discount"}
          </button>
          <Input
            placeholder="Promo code"
            className="h-7 text-[11px] uppercase"
            value={promoCode}
            onChange={(e) => setPromoCode(e.target.value)}
          />
          <button
            onClick={() => redeemPromo.mutate()}
            disabled={!promoCode.trim() || redeemPromo.isPending || Boolean(balance.data && balance.data.totalPaid > 0)}
            className="btn-ghost text-[11px] px-2 py-1 disabled:opacity-50"
          >
            Redeem
          </button>
        </div>
      )}

      {payable && due !== undefined && due > 0 && (
        <div className="mt-2">
          <Input
            type="number"
            placeholder={`Amount (default: full ${currency(due)})`}
            className="h-7 text-[11px]"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
          />
        </div>
      )}

      {payable && mpesaOpen && (
        <div className="mt-2 flex items-center gap-1.5">
          <Input
            placeholder="2547XXXXXXXX"
            className="h-7 text-[11px]"
            value={mpesaPhone}
            onChange={(e) => setMpesaPhone(e.target.value)}
          />
          <button
            onClick={() => payMpesa.mutate()}
            disabled={!/^254\d{9}$/.test(mpesaPhone) || payMpesa.isPending}
            className="btn-primary shrink-0 text-[11px] px-2 py-1 disabled:opacity-50"
          >
            Send STK push
          </button>
        </div>
      )}

      {voidOpen && (
        <div className="mt-2 flex items-center gap-1.5">
          <Input
            placeholder="Reason for voiding"
            className="h-7 text-[11px]"
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
          />
          <button
            onClick={() => doVoid.mutate()}
            disabled={doVoid.isPending}
            className="btn-primary shrink-0 text-[11px] px-2 py-1 disabled:opacity-50"
          >
            Confirm void
          </button>
        </div>
      )}

      {holdOpen && (
        <div className="mt-2 flex items-center gap-1.5">
          <Input
            placeholder="Reason (optional)"
            className="h-7 text-[11px]"
            value={holdReason}
            onChange={(e) => setHoldReasonState(e.target.value)}
          />
          <button onClick={() => doHold.mutate()} disabled={doHold.isPending} className="btn-primary shrink-0 text-[11px] px-2 py-1 disabled:opacity-50">
            Confirm hold
          </button>
        </div>
      )}

      {splitOpen && (
        <div className="mt-2 space-y-1">
          {(order.items ?? []).filter((i) => !i.voidedAt).map((item) => (
            <label key={item.id} className="flex items-center gap-1.5 text-[11px]">
              <Checkbox
                checked={splitItemIds.includes(item.id)}
                onCheckedChange={(v) =>
                  setSplitItemIds((prev) => (v ? [...prev, item.id] : prev.filter((id) => id !== item.id)))
                }
              />
              {item.quantity}× {item.comboId ? item.comboName : item.menuItem?.name}
            </label>
          ))}
          <button
            onClick={() => doSplit.mutate()}
            disabled={splitItemIds.length === 0 || doSplit.isPending}
            className="btn-primary text-[11px] px-2 py-1 disabled:opacity-50"
          >
            Move selected to a new check
          </button>
        </div>
      )}

      {mergeOpen && (
        <div className="mt-2 flex items-center gap-1.5">
          <Select value={mergeTargetId} onValueChange={setMergeTargetId}>
            <SelectTrigger className="h-7 text-[11px]">
              <SelectValue placeholder="Merge into which order?" />
            </SelectTrigger>
            <SelectContent>
              {mergeCandidates.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.guestName} ({c.orderType.replace("_", " ")})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button
            onClick={() => doMerge.mutate()}
            disabled={!mergeTargetId || doMerge.isPending}
            className="btn-primary shrink-0 text-[11px] px-2 py-1 disabled:opacity-50"
          >
            Merge
          </button>
        </div>
      )}

      {addItemOpen && (
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          <Select value={addItemMenuItemId} onValueChange={setAddItemMenuItemId}>
            <SelectTrigger className="col-span-2 h-7 text-[11px]">
              <SelectValue placeholder="Item" />
            </SelectTrigger>
            <SelectContent>
              {menuItems.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input type="number" min={1} className="h-7 text-[11px]" value={addItemQty} onChange={(e) => setAddItemQty(e.target.value)} />
          <button
            onClick={() => doAddItem.mutate()}
            disabled={!addItemMenuItemId || doAddItem.isPending}
            className="btn-primary col-span-3 text-[11px] px-2 py-1 disabled:opacity-50"
          >
            Add to order
          </button>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {order.status === "PENDING" && !order.isOnHold && (
          <button onClick={() => setHoldOpen((v) => !v)} className={holdOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
            Hold
          </button>
        )}
        {order.status === "PENDING" && order.isOnHold && (
          <button onClick={() => doResume.mutate()} disabled={doResume.isPending} className="btn-primary text-[11px] px-2 py-1 disabled:opacity-50">
            Resume
          </button>
        )}
        {!["PAID", "VOIDED", "CANCELLED"].includes(order.status) && (
          <button onClick={() => setAddItemOpen((v) => !v)} className={addItemOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
            Add item
          </button>
        )}
        {!["PAID", "VOIDED", "CANCELLED"].includes(order.status) && !order.reservationId && Number(order.discountAmount) === 0 && (order.items ?? []).length > 1 && (
          <button onClick={() => setSplitOpen((v) => !v)} className={splitOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
            Split
          </button>
        )}
        {!["PAID", "VOIDED", "CANCELLED"].includes(order.status) && mergeCandidates.length > 0 && (
          <button onClick={() => setMergeOpen((v) => !v)} className={mergeOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
            Merge
          </button>
        )}
        {onStartPreparing && (
          <button onClick={onStartPreparing} className="btn-ghost text-[11px] px-2 py-1">
            Start preparing
          </button>
        )}
        {onMarkReady && (
          <button onClick={onMarkReady} className="btn-primary text-[11px] px-2 py-1">
            Mark ready
          </button>
        )}
        {onMarkDelivered && (
          <button onClick={onMarkDelivered} className="btn-primary text-[11px] px-2 py-1">
            Mark delivered
          </button>
        )}
        {payable && (
          <button
            onClick={() => setDiscountOpen((v) => !v)}
            className={discountOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}
          >
            Discount
          </button>
        )}
        {onCancel && (
          <button onClick={onCancel} className="btn-ghost text-[11px] px-2 py-1">
            Cancel
          </button>
        )}
        {(order.status === "DELIVERED" || order.status === "PAID") && (
          <button
            onClick={() => setVoidOpen((v) => !v)}
            className={voidOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1 text-destructive"}
          >
            Void
          </button>
        )}
      </div>

      {/* Payment is the moment that closes the sale — a visually distinct,
          larger-touch-target row separated from the compact management
          actions above, per the design system's "payment actions should be
          prominent" rule. */}
      {payable && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
          <button
            onClick={() => pay.mutate("CASH")}
            disabled={pay.isPending}
            className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            Pay cash
          </button>
          <button
            onClick={() => pay.mutate("CARD")}
            disabled={pay.isPending}
            className="inline-flex h-9 items-center justify-center rounded-md border border-input px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
          >
            Pay card
          </button>
          <button
            onClick={() => setMpesaOpen((v) => !v)}
            className={`inline-flex h-9 items-center justify-center rounded-md border px-4 text-xs font-medium transition-colors ${
              mpesaOpen ? "border-primary bg-primary-soft text-primary" : "border-input text-foreground hover:bg-accent"
            }`}
          >
            Pay M-Pesa
          </button>
        </div>
      )}

      {payable && !order.reservationId && <ChargeToRoomPanel sourceType="kitchen_order" sourceId={order.id} propertyId={order.propertyId} onDone={onChanged} />}

      {cardCheckoutUrl && (
        <CardCheckoutDialog
          checkoutUrl={cardCheckoutUrl}
          settled={order.status === "PAID"}
          onPoll={onChanged}
          onClose={() => {
            setCardCheckoutUrl(null);
            refreshBalance();
          }}
        />
      )}
    </div>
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
  VARIANT: { label: "Variant: guest picks one", minSelect: 1, maxSelect: 1 },
  TOPPINGS: { label: "Toppings: guest can pick any number", minSelect: 0, maxSelect: 20 },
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
          <DialogTitle className="font-sans">{menuItem.name}: customization options</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Add what this item comes with: a group like "Size" (guest picks one) or "Toppings" (guest can pick any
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

interface CartLine {
  key: string;
  menuItemId?: string;
  comboId?: string;
  variantId?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  optionIds: string[];
  optionsLabel: string;
  comboSelections?: { choiceGroupId: string; itemId: string }[];
  lineTotal: number;
}

// Builds one cart line at a time — picks a plain item (with its variant
// and modifier options, if it has any) or a combo (with one choice per
// choice group), sets a quantity, then "Add to order" appends a fully-
// resolved line to the parent's cart and resets this row. Kept as its
// own component (not inlined in NewOrderDialog) since it owns a good
// amount of transient per-line state that has nothing to do with the rest
// of the order form.
function AddItemRow({ menuItems, combos, onAdd }: { menuItems: MenuItem[]; combos: Combo[]; onAdd: (line: CartLine) => void }) {
  const [mode, setMode] = useState<"item" | "combo">("item");
  const [menuItemId, setMenuItemId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [comboId, setComboId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [comboChoices, setComboChoices] = useState<Record<string, string>>({});

  const selectedItem = menuItems.find((m) => m.id === menuItemId);
  const groups = selectedItem?.optionGroups ?? [];
  const optionsValid = groups.every((g) => {
    const picked = selections[g.id] ?? [];
    return picked.length >= g.minSelect && picked.length <= g.maxSelect;
  });

  const variants = useQuery({
    queryKey: ["item-variants", "menu_item", menuItemId],
    queryFn: () => listItemVariants("menu_item", menuItemId),
    enabled: mode === "item" && Boolean(menuItemId),
  });
  const selectedVariant = (variants.data ?? []).find((v) => v.id === variantId);

  const selectedCombo = combos.find((c) => c.id === comboId);
  const comboFixed = (selectedCombo?.components ?? []).filter((c) => !c.choiceGroupId);
  const comboGroups = [...new Set((selectedCombo?.components ?? []).filter((c) => c.choiceGroupId).map((c) => c.choiceGroupId!))];
  const comboValid = comboGroups.every((g) => Boolean(comboChoices[g]));

  const resetRow = () => {
    setMenuItemId("");
    setVariantId("");
    setComboId("");
    setQuantity("1");
    setSelections({});
    setComboChoices({});
  };

  const addToCart = () => {
    if (Number(quantity) < 1) return;

    if (mode === "combo") {
      if (!selectedCombo || !comboValid) return;
      onAdd({
        key: `combo-${comboId}-${Date.now()}`,
        comboId,
        name: selectedCombo.name,
        quantity: Number(quantity),
        unitPrice: Number(selectedCombo.price),
        optionIds: [],
        optionsLabel: [...comboFixed.map((c) => c.itemName), ...Object.values(comboChoices).map((itemId) => selectedCombo.components.find((c) => c.itemId === itemId)?.itemName ?? "")].join(", "),
        comboSelections: comboGroups.map((choiceGroupId) => ({ choiceGroupId, itemId: comboChoices[choiceGroupId] })),
        lineTotal: Number(selectedCombo.price) * Number(quantity),
      });
      resetRow();
      return;
    }

    if (!selectedItem || !optionsValid) return;
    const optionIds = Object.values(selections).flat();
    const selectedOptions = groups.flatMap((g) => g.options.filter((o) => optionIds.includes(o.id)));
    const basePrice = selectedVariant ? Number(selectedVariant.priceOverride) : Number(selectedItem.price);
    const unitPrice = basePrice + selectedOptions.reduce((sum, o) => sum + Number(o.priceDelta), 0);
    const labelParts = [selectedVariant?.name, ...selectedOptions.map((o) => o.name)].filter(Boolean);
    onAdd({
      key: `item-${menuItemId}-${Date.now()}`,
      menuItemId,
      variantId: variantId || undefined,
      name: selectedItem.name,
      quantity: Number(quantity),
      unitPrice,
      optionIds,
      optionsLabel: labelParts.join(", "),
      lineTotal: unitPrice * Number(quantity),
    });
    resetRow();
  };

  return (
    <div className="border border-hairline p-3">
      {combos.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2">
          {(["item", "combo"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                resetRow();
              }}
              className={`border px-3 py-1.5 text-xs uppercase tracking-wide ${
                mode === m ? "border-primary bg-primary/10 text-primary" : "border-hairline text-subtle"
              }`}
            >
              {m === "item" ? "Menu item" : "Combo"}
            </button>
          ))}
        </div>
      )}

      {mode === "combo" ? (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Select
            value={comboId}
            onValueChange={(v) => {
              setComboId(v);
              setComboChoices({});
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select a combo…" />
            </SelectTrigger>
            <SelectContent>
              {combos.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name} · {currency(Number(c.price))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input type="number" min={1} className="w-16" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </div>
      ) : (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Select
            value={menuItemId}
            onValueChange={(v) => {
              setMenuItemId(v);
              setVariantId("");
              setSelections({});
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select an item…" />
            </SelectTrigger>
            <SelectContent>
              {menuItems.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name} · {currency(Number(m.price))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input type="number" min={1} className="w-16" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </div>
      )}

      {mode === "combo" && selectedCombo && (
        <div className="mt-3 space-y-3 border-t border-hairline pt-3">
          {comboFixed.length > 0 && (
            <p className="text-xs text-subtle">Includes: {comboFixed.map((c) => `${c.quantity}× ${c.itemName}`).join(", ")}</p>
          )}
          {comboGroups.map((groupId) => {
            const alternatives = selectedCombo.components.filter((c) => c.choiceGroupId === groupId);
            return (
              <div key={groupId}>
                <Label className="text-xs">
                  Choose one <span className="text-destructive">*</span>
                </Label>
                <RadioGroup
                  className="mt-1.5"
                  value={comboChoices[groupId] ?? ""}
                  onValueChange={(v) => setComboChoices((c) => ({ ...c, [groupId]: v }))}
                >
                  {alternatives.map((alt) => (
                    <label key={alt.itemId} className="flex items-center gap-2 py-0.5 text-xs">
                      <RadioGroupItem value={alt.itemId} />
                      {alt.itemName}
                    </label>
                  ))}
                </RadioGroup>
              </div>
            );
          })}
        </div>
      )}

      {mode === "item" && (variants.data ?? []).length > 0 && (
        <div className="mt-3 border-t border-hairline pt-3">
          <Label className="text-xs">Size / variant</Label>
          <Select value={variantId} onValueChange={setVariantId}>
            <SelectTrigger className="mt-1.5">
              <SelectValue placeholder={`Regular · ${selectedItem ? currency(Number(selectedItem.price)) : ""}`} />
            </SelectTrigger>
            <SelectContent>
              {(variants.data ?? []).map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.name} · {currency(Number(v.priceOverride))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {mode === "item" && groups.length > 0 && (
        <div className="mt-3 space-y-3 border-t border-hairline pt-3">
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

      <button
        type="button"
        onClick={addToCart}
        disabled={Number(quantity) < 1 || (mode === "combo" ? !selectedCombo || !comboValid : !selectedItem || !optionsValid)}
        className="btn-ghost text-xs mt-3 disabled:opacity-40"
      >
        <Plus className="h-3.5 w-3.5" /> Add to order
      </button>
    </div>
  );
}

function NewOrderDialog({
  propertyId,
  initialTableId,
  initialReservationId,
  onCreated,
}: {
  propertyId?: string;
  initialTableId?: string;
  initialReservationId?: string;
  onCreated: () => void;
}) {
  // Arriving from a table's "Take order" button (dashboard.restaurant.
  // tables.tsx) opens straight into that table pre-selected, rather than
  // making staff re-pick what they just clicked.
  const [open, setOpen] = useState(Boolean(initialTableId));
  const [selectedPropertyId, setSelectedPropertyId] = useState(propertyId ?? "");
  const [destination, setDestination] = useState<"table" | "room" | "counter" | "takeaway">(initialTableId ? "table" : "counter");
  const [roomId, setRoomId] = useState("");
  const [restaurantTableId, setRestaurantTableId] = useState(initialTableId ?? "");
  const [guestName, setGuestName] = useState("");
  // Restaurant Business Unit Program, Phase 12 — optional; when given,
  // createKitchenOrder resolves (or creates) a real Guest so a repeat
  // customer is recognized across visits, instead of every order being
  // an anonymous guestName string.
  const [guestPhone, setGuestPhone] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: open });
  const areas = useQuery({ queryKey: ["restaurant", "dining-areas"], queryFn: listDiningAreas, enabled: open });
  const tables = useQuery({ queryKey: ["restaurant", "tables"], queryFn: () => listTables(), enabled: open });
  const menuItems = useQuery({ queryKey: ["menu-items"], queryFn: () => listMenuItems(), enabled: open });
  const availableItems = (menuItems.data ?? []).filter((m) => m.available);
  const combos = useQuery({ queryKey: ["restaurant", "combos"], queryFn: listCombos, enabled: open });
  const activeCombos = (combos.data ?? []).filter((c) => c.isActive);

  // Arriving from the Reservations page's "Seat" button (?tableId=...
  // &reservationId=...) pre-fills who's being seated instead of staff
  // re-typing what the reservation already captured, and threads
  // tableReservationId through so the reservation auto-transitions to
  // SEATED the moment this order is created.
  const reservations = useQuery({
    queryKey: ["restaurant", "table-reservations"],
    queryFn: listTableReservations,
    enabled: open && Boolean(initialReservationId),
  });
  const seatingReservation = (reservations.data ?? []).find((r) => r.id === initialReservationId);
  useEffect(() => {
    if (seatingReservation && !guestName) {
      setGuestName(seatingReservation.guestName);
      setGuestPhone(seatingReservation.phone ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seatingReservation]);

  const cartTotal = cart.reduce((sum, line) => sum + line.lineTotal, 0);

  const reset = () => {
    setRoomId("");
    setRestaurantTableId("");
    setGuestName("");
    setGuestPhone("");
    setCart([]);
    setDestination("counter");
  };

  const create = useMutation({
    mutationFn: () =>
      createKitchenOrder({
        propertyId: selectedPropertyId,
        roomId: destination === "room" ? roomId || undefined : undefined,
        restaurantTableId: destination === "table" ? restaurantTableId || undefined : undefined,
        orderType: destination === "takeaway" ? "TAKEAWAY" : destination === "counter" ? "COUNTER" : undefined,
        guestName,
        guestPhone: guestPhone || undefined,
        tableReservationId: destination === "table" && seatingReservation?.status === "CONFIRMED" ? seatingReservation.id : undefined,
        items: cart.map((line) => ({
          menuItemId: line.menuItemId,
          comboId: line.comboId,
          variantId: line.variantId,
          quantity: line.quantity,
          optionIds: line.optionIds,
          comboSelections: line.comboSelections,
        })),
      }),
    onSuccess: () => {
      toast.success("Order sent to kitchen");
      onCreated();
      setOpen(false);
      reset();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not create the order."),
  });

  const submit = () => {
    if (!selectedPropertyId || !guestName.trim()) {
      toast.error("Fill in property and guest name.");
      return;
    }
    if (destination === "room" && !roomId) {
      toast.error("Select a room.");
      return;
    }
    if (destination === "table" && !restaurantTableId) {
      toast.error("Select a table.");
      return;
    }
    if (cart.length === 0) {
      toast.error("Add at least one item.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) reset(); }}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New order
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-sans">New kitchen order</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Room service, a dine-in table, or a walk-in counter order.</p>
        <div className="grid gap-4 max-h-[70vh] overflow-y-auto pr-1">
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

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Guest name</Label>
              <Input className="mt-1.5" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Walk-in" />
            </div>
            <div>
              <Label>Phone (optional)</Label>
              <Input
                className="mt-1.5"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                placeholder="07..."
                title="Recognizes a repeat customer across visits. Leave blank for an anonymous walk-in"
              />
            </div>
          </div>
          {seatingReservation && (
            <p className="-mt-2 text-[11px] text-primary">
              Seating this order's reservation ({seatingReservation.partySize} guests). It will be marked seated once sent.
            </p>
          )}

          <div>
            <Label>Where's this going?</Label>
            <div className="mt-1.5 grid grid-cols-4 gap-2">
              {(["counter", "table", "takeaway", "room"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDestination(d)}
                  className={`border px-3 py-2 text-xs uppercase tracking-wide ${
                    destination === d ? "border-primary bg-primary/10 text-primary" : "border-hairline text-subtle"
                  }`}
                >
                  {d === "counter" ? "Counter" : d === "table" ? "Table" : d === "takeaway" ? "Takeaway" : "Room"}
                </button>
              ))}
            </div>
          </div>

          {destination === "table" && (
            <div>
              <Label>Table</Label>
              <Select value={restaurantTableId} onValueChange={setRestaurantTableId}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue placeholder="Select a table" />
                </SelectTrigger>
                <SelectContent>
                  {(tables.data ?? []).map((t) => {
                    const area = (areas.data ?? []).find((a) => a.id === t.diningAreaId);
                    return (
                      <SelectItem key={t.id} value={t.id}>
                        {area ? `${area.name} · ${t.name}` : t.name}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          )}

          {destination === "room" && (
            <div>
              <Label>Room</Label>
              <Select value={roomId} onValueChange={setRoomId}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue placeholder="Select a room" />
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
          )}

          <div>
            <Label>Items</Label>
            <div className="mt-1.5">
              <AddItemRow menuItems={availableItems} combos={activeCombos} onAdd={(line) => setCart((c) => [...c, line])} />
            </div>
          </div>

          {cart.length > 0 && (
            <div className="border-t border-hairline pt-3">
              <div className="grid gap-1.5">
                {cart.map((line) => (
                  <div key={line.key} className="flex items-center justify-between text-xs">
                    <span>
                      {line.quantity}× {line.name}
                      {line.optionsLabel && <span className="text-subtle"> ({line.optionsLabel})</span>}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-subtle">{currency(line.lineTotal)}</span>
                      <button type="button" onClick={() => setCart((c) => c.filter((l) => l.key !== line.key))} className="text-subtle hover:text-destructive">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="mt-2 flex items-center justify-between rounded-md bg-primary-wash px-3 py-2">
                  <span className="text-xs font-medium text-subtle">Total</span>
                  <span className="text-base font-semibold tabular-nums text-foreground">{currency(cartTotal)}</span>
                </div>
              </div>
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
