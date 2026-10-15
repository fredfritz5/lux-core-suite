import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { Panel, StatCard } from "@/components/ops/OpsShell";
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
import { Textarea } from "@/components/ui/textarea";
import {
  adjustStock,
  createInventoryItem,
  listInventoryItems,
  listInventoryMovementsForBusinessUnit,
  receiveStock,
  recordConsumption,
  recordReturnToSupplier,
  recordWastage,
  sweepExpiredBatches,
} from "@/lib/api/inventory";
import { listSuppliers, createPurchaseOrder } from "@/lib/api/suppliers";
import { useCapabilities } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import type { InventoryCategory, InventoryDepartment, InventoryItem, InventoryMovement, WastageType } from "@/lib/api/types";

const WASTAGE_TYPE_LABELS: Record<WastageType, string> = {
  WASTAGE: "General wastage",
  DAMAGE: "Damage",
  BREAKAGE: "Breakage",
  SPOILAGE: "Spoilage",
  COMPLIMENTARY_USE: "Complimentary use",
  LOSS: "Loss",
  THEFT: "Theft",
};

// EPIC1 gap-closure (user feedback, 2026-08-30) — "each business unit
// needs its own inventory page, not just a feature filtered from a
// master location." dashboard.inventory.tsx (the pre-existing
// cross-BU rollup, kept unchanged — Owner/GM still want the aggregate
// view, same reasoning Master POS already established) stays as-is;
// this is the shared panel every per-BU inventory page
// (dashboard.<unit>.inventory.tsx) embeds instead, pre-scoped to one
// businessUnitId with no BU picker — the unit is implicit from which
// page you're on, not a dropdown choice. Deliberately a plain
// component (not its own route) so each BU's page still owns its own
// OpsShell/nav/permission gate, exactly like every other per-BU page
// in this app.

export const CATEGORY_LABELS: Record<InventoryCategory, string> = {
  LINENS: "Linens",
  TOILETRIES: "Toiletries",
  CLEANING_SUPPLIES: "Cleaning supplies",
  FOOD_BEVERAGE: "Food & beverage",
  OFFICE_SUPPLIES: "Office supplies",
  OTHER: "Other",
};

export const DEPARTMENT_LABELS: Record<InventoryDepartment, string> = {
  HOUSEKEEPING: "Housekeeping",
  KITCHEN: "Kitchen",
  LAUNDRY: "Laundry",
  FRONT_DESK: "Front Desk",
  BAR: "Bar",
  COFFEE_SHOP: "Coffee Shop",
  SPA: "Spa",
  GYM: "Gym",
  OTHER: "Other",
};

// Phase D-inventory — the full taxonomy now that recordWastage/
// recordReturnToSupplier/sweepExpiredBatches actually write the rest
// of these (previously only RECEIVED/CONSUMED/ADJUSTED/WASTAGE ever
// appeared, so this map only ever needed those four).
export const MOVEMENT_TYPE_LABELS: Record<InventoryMovement["type"], string> = {
  RECEIVED: "Received",
  CONSUMED: "Consumed",
  ADJUSTED: "Adjusted",
  WASTAGE: "Wastage",
  PURCHASE_RETURN: "Purchase return",
  SPOILAGE: "Spoilage",
  EXPIRY: "Expired",
  DAMAGE: "Damage",
  BREAKAGE: "Breakage",
  COMPLIMENTARY_USE: "Complimentary use",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  RETURN_TO_SUPPLIER: "Returned to supplier",
  LOSS: "Loss",
  THEFT: "Theft",
  RECLASSIFICATION: "Reclassified",
  STOCK_COUNT: "Stock count adjustment",
};

function isLowStock(item: InventoryItem) {
  return Number(item.currentQuantity) <= Number(item.parLevel);
}

export function BusinessUnitInventoryPanel({ businessUnitId, businessUnitLabel }: { businessUnitId: string; businessUnitLabel: string }) {
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  // WP-8A2 — from the capability snapshot (effective keys; Owner holds all).
  const canManage = canPerform(useCapabilities(), "inventory.manage");

  const items = useQuery({
    queryKey: ["inventory-items", filterPropertyId, businessUnitId],
    queryFn: () => listInventoryItems({ propertyId: filterPropertyId, businessUnitId }),
  });
  const movements = useQuery({
    // Gap-closure — filterPropertyId was missing from this key; see
    // dashboard.inventory.tsx's matching fix for why that's a stale-cache
    // risk across a branch switch even though the backend route itself is
    // already branch-scoped.
    queryKey: ["inventory-movements", filterPropertyId, businessUnitId],
    queryFn: () => listInventoryMovementsForBusinessUnit(businessUnitId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["inventory-items"] });
    queryClient.invalidateQueries({ queryKey: ["inventory-movements", filterPropertyId, businessUnitId] });
  };
  const onError = (error: unknown) => toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doReceive = useMutation({ mutationFn: ({ id, ...rest }: { id: string; quantity: number; note?: string }) => receiveStock(id, rest), onSuccess: invalidate, onError });
  const doConsume = useMutation({ mutationFn: ({ id, ...rest }: { id: string; quantity: number; department?: InventoryDepartment; note?: string }) => recordConsumption(id, rest), onSuccess: invalidate, onError });
  const doWaste = useMutation({ mutationFn: ({ id, ...rest }: { id: string; quantity: number; type?: WastageType; note?: string }) => recordWastage(id, rest), onSuccess: invalidate, onError });
  const doReturnToSupplier = useMutation({ mutationFn: ({ id, ...rest }: { id: string; quantity: number; note?: string }) => recordReturnToSupplier(id, rest), onSuccess: invalidate, onError });
  const doAdjust = useMutation({ mutationFn: ({ id, ...rest }: { id: string; delta: number; note?: string }) => adjustStock(id, rest), onSuccess: invalidate, onError });
  const doSweepExpired = useMutation({
    mutationFn: () => sweepExpiredBatches(businessUnitId),
    onSuccess: (swept) => {
      invalidate();
      toast.success(swept.length === 0 ? "No expired stock found." : `Swept ${swept.length} item${swept.length === 1 ? "" : "s"} of expired stock.`);
    },
    onError,
  });

  const all = items.data ?? [];
  const lowStock = all.filter(isLowStock);

  return (
    <>
      <div className="mt-6 grid gap-4 grid-cols-2 md:grid-cols-4">
        <StatCard label="Items tracked" value={String(all.length)} />
        <StatCard label="Below par level" value={String(lowStock.length)} tone={lowStock.length > 0 ? "primary" : "default"} />
      </div>

      <div className="mt-8">
        <Panel
          title={`Stock · ${all.length}`}
          action={
            canManage ? (
              <div className="flex items-center gap-2">
                <button onClick={() => doSweepExpired.mutate()} disabled={doSweepExpired.isPending} className="btn-ghost text-sm">
                  {doSweepExpired.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sweep expired"}
                </button>
                <NewItemDialog businessUnitId={businessUnitId} onCreated={invalidate} />
              </div>
            ) : undefined
          }
        >
          {items.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-6 w-6 animate-spin text-subtle" />
            </div>
          ) : all.length === 0 ? (
            <p className="p-6 text-sm text-subtle">No {businessUnitLabel} inventory items yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {all.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  canManage={canManage}
                  onReceive={(input) => doReceive.mutate({ id: item.id, ...input })}
                  onConsume={(input) => doConsume.mutate({ id: item.id, ...input })}
                  onWaste={(input) => doWaste.mutate({ id: item.id, ...input })}
                  onReturnToSupplier={(input) => doReturnToSupplier.mutate({ id: item.id, ...input })}
                  onAdjust={(input) => doAdjust.mutate({ id: item.id, ...input })}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-8">
        <Panel title={`Stock movements · ${businessUnitLabel}`}>
          {movements.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-6 w-6 animate-spin text-subtle" />
            </div>
          ) : (movements.data ?? []).length === 0 ? (
            <p className="p-6 text-sm text-subtle">No stock movements logged for {businessUnitLabel} yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {(movements.data ?? []).map((m) => (
                <MovementRow key={m.id} movement={m} />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}

function MovementRow({ movement }: { movement: InventoryMovement }) {
  const qty = Number(movement.quantity);
  const increased = qty > 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0">
        <div className="text-sm font-medium">{movement.item?.name ?? "Item"}</div>
        <div className="mt-0.5 text-[11px] text-subtle">
          {MOVEMENT_TYPE_LABELS[movement.type]}
          {movement.department && ` · ${DEPARTMENT_LABELS[movement.department]}`}
          {movement.note && ` · ${movement.note}`}
          {movement.recordedBy?.email && ` · ${movement.recordedBy.email}`}
        </div>
      </div>
      <div className="flex items-center gap-4">
        <div className={`text-sm font-semibold tabular-nums ${increased ? "text-foreground" : "text-destructive"}`}>
          {increased ? "+" : ""}
          {qty.toLocaleString()} {movement.item?.unit ?? ""}
        </div>
        <div className="text-[10px] text-subtle">{new Date(movement.createdAt).toLocaleString()}</div>
      </div>
    </div>
  );
}

function ItemRow({
  item,
  canManage,
  onReceive,
  onConsume,
  onWaste,
  onReturnToSupplier,
  onAdjust,
}: {
  item: InventoryItem;
  canManage: boolean;
  onReceive: (input: { quantity: number; note?: string }) => void;
  onConsume: (input: { quantity: number; department?: InventoryDepartment; note?: string }) => void;
  onWaste: (input: { quantity: number; type?: WastageType; note?: string }) => void;
  onReturnToSupplier: (input: { quantity: number; note?: string }) => void;
  onAdjust: (input: { delta: number; note?: string }) => void;
}) {
  const low = isLowStock(item);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <div className="text-sm font-medium">{item.name}</div>
          {low && <span className="px-1.5 py-0.5 text-[9px] uppercase tracking-wide font-medium bg-destructive/15 text-destructive">Below par</span>}
        </div>
        <div className="mt-0.5 text-[11px] text-subtle">
          {CATEGORY_LABELS[item.category]} · {item.supplier?.name ?? "No supplier set"}
          {item.unitCost ? ` · ${Number(item.unitCost).toLocaleString()}/${item.unit}` : ""}
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="text-right">
          <div className="text-sm font-semibold tabular-nums">
            {Number(item.currentQuantity).toLocaleString()} {item.unit}
          </div>
          <div className="text-[10px] text-subtle">par {Number(item.parLevel).toLocaleString()}</div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <ConsumeDialog onConsume={onConsume} />
          <WastageDialog onWaste={onWaste} />
          {canManage && (
            <>
              <QuantityDialog label="Receive stock" triggerClass="btn-primary" onSubmit={onReceive} />
              {item.supplierId && <QuantityDialog label="Return to supplier" triggerClass="btn-ghost" onSubmit={onReturnToSupplier} />}
              <AdjustDialog onAdjust={onAdjust} />
              {low && <CreatePurchaseOrderDialog item={item} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function WastageDialog({ onWaste }: { onWaste: (input: { quantity: number; type?: WastageType; note?: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [type, setType] = useState<WastageType>("WASTAGE");
  const [note, setNote] = useState("");

  const submit = () => {
    const n = Number(quantity);
    if (!n || n <= 0) {
      toast.error("Enter a quantity.");
      return;
    }
    onWaste({ quantity: n, type, note: note.trim() || undefined });
    setOpen(false);
    setQuantity("");
    setType("WASTAGE");
    setNote("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-[11px] px-2 py-1">Log wastage</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Log wastage</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Quantity</Label>
            <Input className="mt-1.5" type="number" min={0} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <div>
            <Label>Cause</Label>
            <Select value={type} onValueChange={(v) => setType(v as WastageType)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(WASTAGE_TYPE_LABELS) as WastageType[]).map((t) => (
                  <SelectItem key={t} value={t}>
                    {WASTAGE_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Note (optional)</Label>
            <Textarea className="mt-1.5" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button onClick={submit} className="btn-primary mt-2 justify-center">
            Log wastage
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ConsumeDialog({ onConsume }: { onConsume: (input: { quantity: number; department?: InventoryDepartment; note?: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [department, setDepartment] = useState<InventoryDepartment | "">("");
  const [note, setNote] = useState("");

  const submit = () => {
    const n = Number(quantity);
    if (!n || n <= 0) {
      toast.error("Enter how much was used.");
      return;
    }
    onConsume({ quantity: n, department: department || undefined, note: note.trim() || undefined });
    setOpen(false);
    setQuantity("");
    setDepartment("");
    setNote("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-[11px] px-2 py-1">Log usage</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Log usage</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Quantity used</Label>
            <Input className="mt-1.5" type="number" min={0} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <div>
            <Label>Department (optional)</Label>
            <Select value={department} onValueChange={(v) => setDepartment(v as InventoryDepartment)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Which department used it" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(DEPARTMENT_LABELS) as InventoryDepartment[]).map((d) => (
                  <SelectItem key={d} value={d}>
                    {DEPARTMENT_LABELS[d]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Note (optional)</Label>
            <Textarea className="mt-1.5" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button onClick={submit} className="btn-primary mt-2 justify-center">
            Log usage
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function QuantityDialog({
  label,
  triggerClass,
  onSubmit,
}: {
  label: string;
  triggerClass: string;
  onSubmit: (input: { quantity: number; note?: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");

  const submit = () => {
    const n = Number(quantity);
    if (!n || n <= 0) {
      toast.error("Enter a quantity.");
      return;
    }
    onSubmit({ quantity: n, note: note.trim() || undefined });
    setOpen(false);
    setQuantity("");
    setNote("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={`${triggerClass} text-[11px] px-2 py-1`}>{label}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">{label}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Quantity</Label>
            <Input className="mt-1.5" type="number" min={0} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <div>
            <Label>Note (optional)</Label>
            <Textarea className="mt-1.5" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button onClick={submit} className="btn-primary mt-2 justify-center">
            {label}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AdjustDialog({ onAdjust }: { onAdjust: (input: { delta: number; note?: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<"increase" | "decrease">("increase");
  const [magnitude, setMagnitude] = useState("");
  const [note, setNote] = useState("");

  const submit = () => {
    const n = Number(magnitude);
    if (!n || n <= 0) {
      toast.error("Enter how much to adjust by.");
      return;
    }
    if (!note.trim()) {
      toast.error("A correction needs a reason.");
      return;
    }
    onAdjust({ delta: direction === "increase" ? n : -n, note: note.trim() });
    setOpen(false);
    setMagnitude("");
    setNote("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-[11px] px-2 py-1">Adjust</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Correct the count</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Direction</Label>
              <Select value={direction} onValueChange={(v) => setDirection(v as "increase" | "decrease")}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="increase">Found extra</SelectItem>
                  <SelectItem value="decrease">Missing / shrinkage</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>By how much</Label>
              <Input className="mt-1.5" type="number" min={0} value={magnitude} onChange={(e) => setMagnitude(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Reason</Label>
            <Textarea className="mt-1.5" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Physical count didn't match the system" />
          </div>
          <button onClick={submit} className="btn-primary mt-2 justify-center">
            Save correction
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CreatePurchaseOrderDialog({ item }: { item: InventoryItem }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const queryClient = useQueryClient();

  const create = useMutation({
    mutationFn: () =>
      createPurchaseOrder({
        propertyId: item.propertyId,
        supplierId: item.supplierId!,
        description: `Restock ${item.name}${item.reorderQuantity ? ` (${Number(item.reorderQuantity).toLocaleString()} ${item.unit})` : ""}`,
        amount: Number(amount),
        inventoryItemId: item.id,
        quantity: item.reorderQuantity ? Number(item.reorderQuantity) : undefined,
        businessUnitId: item.businessUnitId ?? undefined,
      }),
    onSuccess: () => {
      toast.success("Purchase order created");
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      setOpen(false);
      setAmount("");
    },
    onError: () => toast.error("Could not create the purchase order."),
  });

  if (!item.supplierId) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-[11px] px-2 py-1">Reorder</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Order more {item.name}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <p className="text-xs text-subtle">
            Creates a purchase order with {item.supplier?.name} for{" "}
            {item.reorderQuantity ? `${Number(item.reorderQuantity).toLocaleString()} ${item.unit}` : "restocking"}. Manage it further from Suppliers.
          </p>
          <div>
            <Label>Order amount (KSh)</Label>
            <Input className="mt-1.5" type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <button
            onClick={() => {
              if (!amount || Number(amount) <= 0) {
                toast.error("Enter the order amount.");
                return;
              }
              create.mutate();
            }}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create purchase order"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NewItemDialog({ businessUnitId, onCreated }: { businessUnitId: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<InventoryCategory>("OTHER");
  const [unit, setUnit] = useState("");
  const [parLevel, setParLevel] = useState("");
  const [reorderQuantity, setReorderQuantity] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const { filterPropertyId } = usePropertyContext();

  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: () => listSuppliers(), enabled: open });

  const create = useMutation({
    mutationFn: () =>
      createInventoryItem({
        propertyId: filterPropertyId!,
        name,
        category,
        unit,
        parLevel: parLevel.trim() ? Number(parLevel) : undefined,
        reorderQuantity: reorderQuantity.trim() ? Number(reorderQuantity) : undefined,
        supplierId: supplierId || undefined,
        businessUnitId,
      }),
    onSuccess: () => {
      toast.success("Item added");
      onCreated();
      setOpen(false);
      setName("");
      setUnit("");
      setParLevel("");
      setReorderQuantity("");
      setSupplierId("");
      setCategory("OTHER");
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not add this item."),
  });

  const submit = () => {
    if (!filterPropertyId) {
      toast.error("Select a specific branch (not \"All branches\") before adding an item.");
      return;
    }
    if (!name.trim() || !unit.trim()) {
      toast.error("Fill in name and unit.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New item
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Add an inventory item</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Name</Label>
            <Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} placeholder="Bath towels" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as InventoryCategory)}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CATEGORY_LABELS) as InventoryCategory[]).map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Unit</Label>
              <Input className="mt-1.5" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="pieces, kg, liters..." />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Par level</Label>
              <Input className="mt-1.5" type="number" min={0} value={parLevel} onChange={(e) => setParLevel(e.target.value)} />
            </div>
            <div>
              <Label>Reorder quantity (optional)</Label>
              <Input className="mt-1.5" type="number" min={0} value={reorderQuantity} onChange={(e) => setReorderQuantity(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Supplier (optional)</Label>
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="No supplier set" />
              </SelectTrigger>
              <SelectContent>
                {(suppliers.data ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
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
