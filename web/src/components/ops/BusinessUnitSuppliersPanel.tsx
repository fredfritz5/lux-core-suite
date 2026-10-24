import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Star, Trash2, X } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { Badge } from "@/components/ui/badge";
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
import { usePropertyContext } from "@/hooks/use-property-context";
import {
  backfillSupplierItems,
  createPurchaseOrder,
  createSupplier,
  deleteSupplierItem,
  listPurchaseOrders,
  listSupplierItems,
  listSuppliers,
  markOrdered,
  markPaid,
  markReceived,
  receivePurchaseOrderLine,
  returnPurchaseOrderLine,
  upsertSupplierItem,
} from "@/lib/api/suppliers";
import { listInventoryItems } from "@/lib/api/inventory";
import { ApiError } from "@/lib/api/client";
import { currency } from "@/lib/format";
import type { PurchaseOrderStatus, Supplier, SupplierCategory } from "@/lib/api/types";

// EPIC1 gap-closure (user feedback, 2026-08-30) — "suppliers also need
// to be in each business unit." Suppliers themselves stay tenant-wide
// entities (a real vendor can genuinely supply more than one unit), but
// Supplier.businessUnitId (this pass) records which BU's own page a
// vendor was *added* from, so each unit gets its own roster here
// alongside the tenant-wide rollup at /dashboard/suppliers (kept,
// unchanged). Purchase orders reuse the same businessUnitId-scoped
// listPurchaseOrders already wired up for BusinessUnitFinancePanel.
//
// Phase D-inventory — extended with SupplierItem management (which
// suppliers carry which items, at what price) and real multi-line POs
// with partial receiving, on top of the original single-item/quick-PO
// flow (kept as the default — most restocks really are one line).
const PO_VARIANT: Record<PurchaseOrderStatus, "neutral" | "info" | "warning" | "success"> = {
  REQUESTED: "neutral",
  ORDERED: "info",
  RECEIVED: "warning",
  PAID: "success",
};

export function BusinessUnitSuppliersPanel({ businessUnitId, businessUnitLabel }: { businessUnitId?: string; businessUnitLabel: string }) {
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();
  const [managingSupplier, setManagingSupplier] = useState<Supplier | null>(null);

  const suppliers = useQuery({
    queryKey: ["suppliers", businessUnitId],
    queryFn: () => listSuppliers(businessUnitId),
  });
  const purchaseOrders = useQuery({
    queryKey: ["purchase-orders", businessUnitId, filterPropertyId],
    queryFn: () => listPurchaseOrders(filterPropertyId, businessUnitId),
  });

  const invalidatePOs = () => queryClient.invalidateQueries({ queryKey: ["purchase-orders", businessUnitId] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed. Please try again.");

  const doMarkOrdered = useMutation({ mutationFn: markOrdered, onSuccess: invalidatePOs, onError });
  const doMarkReceived = useMutation({ mutationFn: markReceived, onSuccess: invalidatePOs, onError });
  const doMarkPaid = useMutation({ mutationFn: markPaid, onSuccess: invalidatePOs, onError });
  const doReceiveLine = useMutation({
    mutationFn: (input: { lineId: string; quantity: number }) => receivePurchaseOrderLine(input.lineId, input.quantity),
    onSuccess: invalidatePOs,
    onError,
  });
  const doReturnLine = useMutation({
    mutationFn: (input: { lineId: string; quantity: number }) => returnPurchaseOrderLine(input.lineId, input.quantity),
    onSuccess: invalidatePOs,
    onError,
  });
  const doBackfill = useMutation({
    mutationFn: () => backfillSupplierItems(businessUnitId),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["supplier-items"] });
      toast.success(created.length === 0 ? "Nothing to backfill — already up to date." : `Linked ${created.length} item${created.length === 1 ? "" : "s"} to their existing supplier.`);
    },
    onError,
  });

  return (
    <div className="mt-8">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h2 className="font-sans text-lg font-semibold tracking-tight">{businessUnitLabel} suppliers</h2>
        {/* wraps: three buttons in one nowrap row were 456px wide and pushed Purchase Order off-screen on phones */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => doBackfill.mutate()}
            disabled={doBackfill.isPending}
            title="Create SupplierItem links for any item that already has a single supplier set but no roster entry yet"
            className="btn-ghost text-sm"
          >
            {doBackfill.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Backfill supplier items"}
          </button>
          <NewSupplierDialog
            businessUnitId={businessUnitId}
            onCreated={() => queryClient.invalidateQueries({ queryKey: ["suppliers", businessUnitId] })}
          />
          {filterPropertyId && (
            <NewPurchaseOrderDialog
              businessUnitId={businessUnitId}
              propertyId={filterPropertyId}
              suppliers={suppliers.data ?? []}
              onCreated={invalidatePOs}
            />
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-1">
          <Panel title="Suppliers">
            {suppliers.isLoading ? (
              <div className="grid h-32 place-items-center">
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              </div>
            ) : (suppliers.data ?? []).length === 0 ? (
              <p className="p-6 text-sm text-subtle">No suppliers added here yet.</p>
            ) : (
              <div className="divide-y divide-hairline">
                {(suppliers.data ?? []).map((s) => (
                  <button key={s.id} onClick={() => setManagingSupplier(s)} className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-hairline/20">
                    <div>
                      <div className="text-sm font-medium">{s.name}</div>
                      <div className="text-[11px] text-subtle">
                        {s.category} {s.phone ? `· ${s.phone}` : ""}
                      </div>
                    </div>
                    <span className="text-[11px] text-subtle underline">Items</span>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div className="xl:col-span-2">
          <Panel title="Purchase orders">
            {purchaseOrders.isLoading ? (
              <div className="grid h-32 place-items-center">
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              </div>
            ) : (purchaseOrders.data ?? []).length === 0 ? (
              <p className="p-6 text-sm text-subtle">No purchase orders yet.</p>
            ) : (
              <div className="divide-y divide-hairline">
                {(purchaseOrders.data ?? []).map((po) => (
                  <div key={po.id} className="p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{po.description}</div>
                        <div className="mt-0.5 text-[11px] text-subtle">
                          {po.supplier?.name} · {new Date(po.createdAt).toLocaleDateString()}
                          {po.requestedBy?.fullName ? ` · requested by ${po.requestedBy.fullName}` : ""}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="font-semibold tabular-nums">{currency(Number(po.amount))}</span>
                        <Badge variant={PO_VARIANT[po.status]}>{po.status}</Badge>
                        {po.status === "REQUESTED" && (
                          <button onClick={() => doMarkOrdered.mutate(po.id)} className="btn-ghost text-xs">
                            Mark ordered
                          </button>
                        )}
                        {po.status === "ORDERED" && (!po.lines || po.lines.length === 0) && (
                          <button onClick={() => doMarkReceived.mutate(po.id)} className="btn-ghost text-xs">
                            Mark received
                          </button>
                        )}
                        {po.status === "RECEIVED" && (
                          <button onClick={() => doMarkPaid.mutate(po.id)} className="btn-primary text-xs">
                            Mark paid
                          </button>
                        )}
                      </div>
                    </div>

                    {po.lines && po.lines.length > 0 && (
                      <div className="mt-3 ml-0 space-y-2 border-l-2 border-hairline pl-3">
                        {po.lines.map((line) => (
                          <PurchaseOrderLineRow
                            key={line.id}
                            line={line}
                            editable={po.status === "ORDERED"}
                            onReceive={(quantity) => doReceiveLine.mutate({ lineId: line.id, quantity })}
                            onReturn={(quantity) => doReturnLine.mutate({ lineId: line.id, quantity })}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>

      {managingSupplier && (
        <SupplierItemsDialog businessUnitId={businessUnitId} supplier={managingSupplier} onClose={() => setManagingSupplier(null)} />
      )}
    </div>
  );
}

function PurchaseOrderLineRow({
  line,
  editable,
  onReceive,
  onReturn,
}: {
  line: NonNullable<import("@/lib/api/types").PurchaseOrder["lines"]>[number];
  editable: boolean;
  onReceive: (quantity: number) => void;
  onReturn: (quantity: number) => void;
}) {
  const ordered = Number(line.quantityOrdered);
  const received = Number(line.quantityReceived);
  const remaining = ordered - received;
  const [receiveQty, setReceiveQty] = useState(String(remaining));

  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <div className="min-w-0 text-subtle">
        {line.inventoryItem?.name ?? line.inventoryItemId} · {received}/{ordered} {line.inventoryItem?.unit} received · {currency(Number(line.unitCost))} each
      </div>
      {editable && remaining > 0 && (
        <div className="flex shrink-0 items-center gap-1.5">
          <Input
            type="number"
            step="0.01"
            className="h-7 w-16 text-xs"
            value={receiveQty}
            onChange={(e) => setReceiveQty(e.target.value)}
            max={remaining}
          />
          <button
            onClick={() => Number(receiveQty) > 0 && Number(receiveQty) <= remaining && onReceive(Number(receiveQty))}
            className="btn-ghost h-7 text-xs"
          >
            Receive
          </button>
        </div>
      )}
      {!editable && received > 0 && (
        <button onClick={() => onReturn(received)} className="btn-ghost h-7 shrink-0 text-xs">
          Return all
        </button>
      )}
    </div>
  );
}

function NewSupplierDialog({ businessUnitId, onCreated }: { businessUnitId?: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState<SupplierCategory>("OTHER");

  const create = useMutation({
    mutationFn: () => createSupplier({ name, phone: phone || undefined, email: email || undefined, category, businessUnitId }),
    onSuccess: () => {
      toast.success("Supplier added");
      onCreated();
      setOpen(false);
      setName("");
      setPhone("");
      setEmail("");
      setCategory("OTHER");
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not add the supplier."),
  });

  const submit = () => {
    if (!name.trim()) {
      toast.error("Supplier name is required.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-sm">
        <Plus className="h-4 w-4" /> Supplier
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New supplier</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Vendors you order supplies from for this unit.</p>
        <div className="grid gap-4">
          <div>
            <Label>Name</Label>
            <Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Phone</Label>
              <Input className="mt-1.5" placeholder="2547XXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <Label>Email</Label>
              <Input type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Category</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as SupplierCategory)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="FOOD">Food</SelectItem>
                <SelectItem value="LINEN">Linen</SelectItem>
                <SelectItem value="MAINTENANCE">Maintenance</SelectItem>
                <SelectItem value="OTHER">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add supplier"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Phase D-inventory — which InventoryItems this supplier carries, at
// what SKU/cost/lead time, and whether they're the preferred supplier
// for that item. Opened by clicking a supplier in the roster.
function SupplierItemsDialog({ businessUnitId, supplier, onClose }: { businessUnitId?: string; supplier: Supplier; onClose: () => void }) {
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();
  const [itemId, setItemId] = useState("");
  const [supplierSku, setSupplierSku] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [leadTimeDays, setLeadTimeDays] = useState("");

  const items = useQuery({
    queryKey: ["inventory-items", filterPropertyId, businessUnitId],
    queryFn: () => listInventoryItems({ propertyId: filterPropertyId, businessUnitId }),
  });
  const supplierItems = useQuery({
    queryKey: ["supplier-items", supplier.id],
    queryFn: () => listSupplierItems({ supplierId: supplier.id }),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["supplier-items", supplier.id] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed. Please try again.");

  const add = useMutation({
    mutationFn: () =>
      upsertSupplierItem({
        supplierId: supplier.id,
        inventoryItemId: itemId,
        supplierSku: supplierSku || undefined,
        unitCost: unitCost ? Number(unitCost) : undefined,
        leadTimeDays: leadTimeDays ? Number(leadTimeDays) : undefined,
      }),
    onSuccess: () => {
      invalidate();
      setItemId("");
      setSupplierSku("");
      setUnitCost("");
      setLeadTimeDays("");
    },
    onError,
  });

  const setPreferred = useMutation({
    mutationFn: (si: { inventoryItemId: string }) => upsertSupplierItem({ supplierId: supplier.id, inventoryItemId: si.inventoryItemId, isPreferred: true }),
    onSuccess: invalidate,
    onError,
  });

  const remove = useMutation({ mutationFn: deleteSupplierItem, onSuccess: invalidate, onError });

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-sans">{supplier.name} — items carried</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="max-h-64 overflow-y-auto divide-y divide-hairline">
            {supplierItems.isLoading ? (
              <div className="grid h-16 place-items-center">
                <Loader2 className="h-4 w-4 animate-spin text-subtle" />
              </div>
            ) : (supplierItems.data ?? []).length === 0 ? (
              <p className="py-4 text-sm text-subtle">No items linked to this supplier yet.</p>
            ) : (
              (supplierItems.data ?? []).map((si) => (
                <div key={si.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 truncate">
                      {si.isPreferred && <Star className="h-3 w-3 shrink-0 fill-current text-gold-dark" />}
                      {si.inventoryItem?.name}
                    </div>
                    <div className="text-[11px] text-subtle">
                      {si.unitCost ? currency(Number(si.unitCost)) : "No price"}
                      {si.leadTimeDays ? ` · ${si.leadTimeDays}d lead time` : ""}
                      {si.supplierSku ? ` · SKU ${si.supplierSku}` : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!si.isPreferred && (
                      <button onClick={() => setPreferred.mutate({ inventoryItemId: si.inventoryItemId })} className="btn-ghost h-7 text-[11px]">
                        Make preferred
                      </button>
                    )}
                    <button onClick={() => remove.mutate(si.id)} className="btn-ghost h-7 w-7 p-0 text-error">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-hairline pt-4">
            <Label className="text-[11px]">Add an item</Label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <Select value={itemId} onValueChange={setItemId}>
                <SelectTrigger className="col-span-2 h-8 text-xs">
                  <SelectValue placeholder="Select item" />
                </SelectTrigger>
                <SelectContent>
                  {(items.data ?? []).map((i) => (
                    <SelectItem key={i.id} value={i.id}>
                      {i.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input className="h-8 text-xs" placeholder="Unit cost" type="number" step="0.01" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} />
              <Input className="h-8 text-xs" placeholder="Lead time (days)" type="number" value={leadTimeDays} onChange={(e) => setLeadTimeDays(e.target.value)} />
              <Input className="col-span-2 h-8 text-xs" placeholder="Supplier SKU (optional)" value={supplierSku} onChange={(e) => setSupplierSku(e.target.value)} />
            </div>
            <button onClick={() => itemId && add.mutate()} disabled={!itemId || add.isPending} className="btn-primary mt-2 h-8 w-full justify-center text-xs">
              {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add"}
            </button>
          </div>

          <button onClick={onClose} className="btn-ghost justify-center text-xs">
            <X className="h-3.5 w-3.5" /> Close
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NewPurchaseOrderDialog({
  businessUnitId,
  propertyId,
  suppliers,
  onCreated,
}: {
  businessUnitId?: string;
  propertyId: string;
  suppliers: Supplier[];
  onCreated: () => void;
}) {
  const { filterPropertyId } = usePropertyContext();
  const [open, setOpen] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [itemized, setItemized] = useState(false);
  const [lines, setLines] = useState<{ inventoryItemId: string; quantity: string; unitCost: string }[]>([]);

  const items = useQuery({
    queryKey: ["inventory-items", filterPropertyId, businessUnitId],
    queryFn: () => listInventoryItems({ propertyId: filterPropertyId, businessUnitId }),
    enabled: open && itemized,
  });

  const computedAmount = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);

  const create = useMutation({
    mutationFn: () =>
      createPurchaseOrder(
        itemized
          ? {
              propertyId,
              supplierId,
              description,
              businessUnitId,
              lines: lines.map((l) => ({ inventoryItemId: l.inventoryItemId, quantity: Number(l.quantity), unitCost: Number(l.unitCost) })),
            }
          : { propertyId, supplierId, description, amount: Number(amount), businessUnitId },
      ),
    onSuccess: () => {
      toast.success("Purchase order created");
      onCreated();
      setOpen(false);
      setSupplierId("");
      setDescription("");
      setAmount("");
      setLines([]);
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not create the purchase order."),
  });

  const submit = () => {
    if (!supplierId || !description.trim()) {
      toast.error("Pick a supplier and add a description.");
      return;
    }
    if (itemized) {
      if (lines.length === 0 || lines.some((l) => !l.inventoryItemId || !l.quantity || !l.unitCost)) {
        toast.error("Every line needs an item, quantity, and unit cost.");
        return;
      }
    } else if (!amount || Number(amount) <= 0) {
      toast.error("Enter a valid amount.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Purchase order
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-sans">New purchase order</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Supplier</Label>
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder={suppliers.length ? "Select supplier" : "Add a supplier first"} />
              </SelectTrigger>
              <SelectContent>
                {suppliers.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Description</Label>
            <Input className="mt-1.5" placeholder="Weekly vegetable restock" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <button type="button" onClick={() => setItemized((v) => !v)} className="text-left text-xs text-subtle underline">
            {itemized ? "Switch to a single amount" : "Itemize this order (multiple lines, tracked into stock)"}
          </button>

          {itemized ? (
            <div className="grid gap-2">
              {lines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-1.5">
                  <Select value={line.inventoryItemId} onValueChange={(v) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, inventoryItemId: v } : l)))}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Item" />
                    </SelectTrigger>
                    <SelectContent>
                      {(items.data ?? []).map((i) => (
                        <SelectItem key={i.id} value={i.id}>
                          {i.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    className="h-8 w-16 text-xs"
                    placeholder="Qty"
                    type="number"
                    value={line.quantity}
                    onChange={(e) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)))}
                  />
                  <Input
                    className="h-8 w-20 text-xs"
                    placeholder="Cost"
                    type="number"
                    value={line.unitCost}
                    onChange={(e) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, unitCost: e.target.value } : l)))}
                  />
                  <button onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))} className="btn-ghost h-8 w-8 p-0">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, { inventoryItemId: "", quantity: "", unitCost: "" }])}
                className="btn-ghost h-8 justify-center text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> Add line
              </button>
              <div className="text-right text-sm font-semibold">{currency(computedAmount)}</div>
            </div>
          ) : (
            <div>
              <Label>Amount (KSh)</Label>
              <Input type="number" step="0.01" className="mt-1.5" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          )}

          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create order"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
