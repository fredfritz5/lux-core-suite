import { useCanAny } from "@/hooks/use-capabilities";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeftRight, Loader2, Plus } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePropertyContext } from "@/hooks/use-property-context";
import { cancelTransfer, issueTransfer, listInventoryTransfers, receiveTransfer, requestTransfer, respondToTransfer } from "@/lib/api/inventoryTransfers";
import { listInventoryItems } from "@/lib/api/inventory";
import { ApiError } from "@/lib/api/client";
import type { InventoryTransferStatus } from "@/lib/api/types";

// Phase D-inventory (frontend) — Inventory Transfer was fully
// backend-complete (Phase 5) with zero UI anywhere until this pass.
// Cross-Business-Unit stock movement within the same property/branch
// (e.g. Bar requesting chicken wings from Restaurant) — same
// shared-panel pattern as Stock Count, embedded on every unit's own
// Inventory page.
export const BUSINESS_UNIT_LABELS: Record<string, string> = {
  accommodation: "Accommodation",
  restaurant: "Restaurant",
  bar: "Bar",
  coffee_shop: "Coffee Shop",
  spa: "Spa",
  gym: "Gym",
  conference_events: "Conference & Events",
  laundry_services: "Laundry Services",
  pool_recreation: "Pool & Recreation",
  transportation: "Transportation",
};

const STATUS_VARIANT: Record<InventoryTransferStatus, "neutral" | "info" | "success" | "warning" | "error"> = {
  REQUESTED: "warning",
  ACCEPTED: "info",
  REJECTED: "error",
  ISSUED: "info",
  RECEIVED: "success",
  CANCELLED: "neutral",
};

// UX-4 — the server refuses both lists to anyone without inventory_manage (housekeeping and front desk can read
// stock but not manage it), so those people get no panel and no failing request instead of an error per page load.
export function BusinessUnitInventoryTransferPanel(props: { businessUnitId: string; businessUnitLabel: string }) {
  const canManage = useCanAny("inventory_manage");
  return canManage ? <BusinessUnitInventoryTransferPanelInner {...props} /> : null;
}

function BusinessUnitInventoryTransferPanelInner({ businessUnitId, businessUnitLabel }: { businessUnitId: string; businessUnitLabel: string }) {
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const transfers = useQuery({
    queryKey: ["inventory-transfers", businessUnitId, filterPropertyId],
    queryFn: () => listInventoryTransfers({ businessUnitId }),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["inventory-transfers", businessUnitId] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed. Please try again.");

  const respond = useMutation({ mutationFn: (input: { id: string; accept: boolean }) => respondToTransfer(input.id, input.accept), onSuccess: invalidate, onError });
  const issue = useMutation({ mutationFn: issueTransfer, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelTransfer, onSuccess: invalidate, onError });
  const [receivingId, setReceivingId] = useState<string | null>(null);

  return (
    <div className="mt-8">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h2 className="font-sans text-lg font-semibold tracking-tight">{businessUnitLabel} transfers</h2>
        {filterPropertyId && <NewTransferDialog businessUnitId={businessUnitId} onCreated={invalidate} />}
      </div>

      <div className="mt-4">
        <Panel title="Cross-unit transfers">
          {transfers.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (transfers.data ?? []).length === 0 ? (
            <p className="p-6 text-sm text-subtle">No transfers yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {(transfers.data ?? []).map((t) => {
                const isFromHere = t.fromBusinessUnitId === businessUnitId;
                const isToHere = t.toBusinessUnitId === businessUnitId;
                return (
                  <div key={t.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <ArrowLeftRight className="h-3.5 w-3.5 text-subtle" />
                        {t.item?.name} · {Number(t.quantity)} {t.item?.unit}
                      </div>
                      <div className="mt-0.5 text-[11px] text-subtle">
                        {BUSINESS_UNIT_LABELS[t.fromBusinessUnitId] ?? t.fromBusinessUnitId} → {BUSINESS_UNIT_LABELS[t.toBusinessUnitId] ?? t.toBusinessUnitId}
                        {t.requestedBy?.fullName ? ` · requested by ${t.requestedBy.fullName}` : ""}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant={STATUS_VARIANT[t.status]}>{t.status}</Badge>
                      {t.status === "REQUESTED" && isFromHere && (
                        <>
                          <button onClick={() => respond.mutate({ id: t.id, accept: true })} className="btn-ghost text-xs">
                            Accept
                          </button>
                          <button onClick={() => respond.mutate({ id: t.id, accept: false })} className="btn-ghost text-xs">
                            Reject
                          </button>
                        </>
                      )}
                      {t.status === "REQUESTED" && isToHere && (
                        <button onClick={() => cancel.mutate(t.id)} className="btn-ghost text-xs">
                          Cancel
                        </button>
                      )}
                      {t.status === "ACCEPTED" && isFromHere && (
                        <button onClick={() => issue.mutate(t.id)} className="btn-primary text-xs">
                          Issue
                        </button>
                      )}
                      {t.status === "ISSUED" && isToHere && (
                        <button onClick={() => setReceivingId(t.id)} className="btn-primary text-xs">
                          Receive
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      {receivingId && (
        <ReceiveTransferDialog transferId={receivingId} businessUnitId={businessUnitId} onClose={() => setReceivingId(null)} onReceived={invalidate} />
      )}
    </div>
  );
}

function NewTransferDialog({ businessUnitId, onCreated }: { businessUnitId: string; onCreated: () => void }) {
  const { filterPropertyId } = usePropertyContext();
  const [open, setOpen] = useState(false);
  const [fromBusinessUnitId, setFromBusinessUnitId] = useState("");
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");

  const otherUnits = Object.entries(BUSINESS_UNIT_LABELS).filter(([id]) => id !== businessUnitId);
  const sourceItems = useQuery({
    queryKey: ["inventory-items", filterPropertyId, fromBusinessUnitId],
    queryFn: () => listInventoryItems({ propertyId: filterPropertyId, businessUnitId: fromBusinessUnitId }),
    enabled: open && !!fromBusinessUnitId,
  });

  const create = useMutation({
    mutationFn: () => requestTransfer({ fromBusinessUnitId, toBusinessUnitId: businessUnitId, itemId, quantity: Number(quantity), notes: notes || undefined }),
    onSuccess: () => {
      toast.success("Transfer requested");
      onCreated();
      setOpen(false);
      setFromBusinessUnitId("");
      setItemId("");
      setQuantity("");
      setNotes("");
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not request the transfer."),
  });

  const submit = () => {
    if (!fromBusinessUnitId || !itemId || !quantity || Number(quantity) <= 0) {
      toast.error("Pick a source unit, an item, and a valid quantity.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Request transfer
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Request a transfer</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Pull stock from another Business Unit's own inventory into this one.</p>
        <div className="grid gap-4">
          <div>
            <Label>From</Label>
            <Select value={fromBusinessUnitId} onValueChange={(v) => { setFromBusinessUnitId(v); setItemId(""); }}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Select unit" />
              </SelectTrigger>
              <SelectContent>
                {otherUnits.map(([id, label]) => (
                  <SelectItem key={id} value={id}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Item</Label>
            <Select value={itemId} onValueChange={setItemId} disabled={!fromBusinessUnitId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder={fromBusinessUnitId ? "Select item" : "Pick a unit first"} />
              </SelectTrigger>
              <SelectContent>
                {(sourceItems.data ?? []).map((i) => (
                  <SelectItem key={i.id} value={i.id}>
                    {i.name} ({Number(i.currentQuantity)} {i.unit} on hand)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Quantity</Label>
            <Input type="number" step="0.01" className="mt-1.5" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <div>
            <Label>Notes</Label>
            <Input className="mt-1.5" placeholder="Optional" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Request transfer"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReceiveTransferDialog({
  transferId,
  businessUnitId,
  onClose,
  onReceived,
}: {
  transferId: string;
  businessUnitId: string;
  onClose: () => void;
  onReceived: () => void;
}) {
  const { filterPropertyId } = usePropertyContext();
  const [toItemId, setToItemId] = useState("");

  const items = useQuery({
    queryKey: ["inventory-items", filterPropertyId, businessUnitId],
    queryFn: () => listInventoryItems({ propertyId: filterPropertyId, businessUnitId }),
  });

  const receive = useMutation({
    mutationFn: () => receiveTransfer(transferId, toItemId),
    onSuccess: () => {
      toast.success("Transfer received");
      onReceived();
      onClose();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not receive the transfer."),
  });

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Receive transfer</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Which of this unit's own items should this stock be credited to?</p>
        <div className="grid gap-4">
          <div>
            <Label>Credit to item</Label>
            <Select value={toItemId} onValueChange={setToItemId}>
              <SelectTrigger className="mt-1.5">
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
          </div>
          <button onClick={() => receive.mutate()} disabled={!toItemId || receive.isPending} className="btn-primary mt-2 justify-center">
            {receive.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Receive"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
