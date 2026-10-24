import { useCanAny } from "@/hooks/use-capabilities";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardList, Loader2, Plus } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePropertyContext } from "@/hooks/use-property-context";
import {
  cancelStockCount,
  completeStockCount,
  getStockCount,
  listStockCounts,
  recordCountedQuantity,
  startStockCount,
} from "@/lib/api/stockCounts";
import { ApiError } from "@/lib/api/client";
import type { StockCountStatus } from "@/lib/api/types";

// Phase D-inventory (frontend) — Stock Count was fully backend-complete
// (Phase 5) with zero UI anywhere until this pass. Same shared-panel
// pattern as BusinessUnitSuppliersPanel/BusinessUnitInventoryPanel:
// one component, embedded on every Business Unit's own Inventory page,
// pre-scoped to that unit via businessUnitId with no BU picker.
const STATUS_VARIANT: Record<StockCountStatus, "neutral" | "info" | "success" | "warning"> = {
  IN_PROGRESS: "info",
  COMPLETED: "success",
  CANCELLED: "neutral",
};

// UX-4 — the server refuses both lists to anyone without inventory_manage (housekeeping and front desk can read
// stock but not manage it), so those people get no panel and no failing request instead of an error per page load.
export function BusinessUnitStockCountPanel(props: { businessUnitId: string; businessUnitLabel: string }) {
  const canManage = useCanAny("inventory_manage");
  return canManage ? <BusinessUnitStockCountPanelInner {...props} /> : null;
}

function BusinessUnitStockCountPanelInner({ businessUnitId, businessUnitLabel }: { businessUnitId: string; businessUnitLabel: string }) {
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);

  const counts = useQuery({
    queryKey: ["stock-counts", businessUnitId, filterPropertyId],
    queryFn: () => listStockCounts({ businessUnitId }),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["stock-counts", businessUnitId] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed. Please try again.");

  const start = useMutation({
    mutationFn: () => startStockCount({ businessUnitId }),
    onSuccess: (count) => {
      invalidate();
      setOpenId(count.id);
    },
    onError,
  });

  return (
    <div className="mt-8">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h2 className="font-sans text-lg font-semibold tracking-tight">{businessUnitLabel} stock counts</h2>
        {filterPropertyId && (
          <button onClick={() => start.mutate()} disabled={start.isPending} className="btn-primary text-sm">
            {start.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Start count
          </button>
        )}
      </div>

      <div className="mt-4">
        <Panel title="Stocktakes">
          {counts.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (counts.data ?? []).length === 0 ? (
            <p className="p-6 text-sm text-subtle">No stock counts started yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {(counts.data ?? []).map((c) => (
                <button
                  key={c.id}
                  onClick={() => setOpenId(c.id)}
                  className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-hairline/20"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <ClipboardList className="h-3.5 w-3.5 text-subtle" />
                      {new Date(c.startedAt).toLocaleString()}
                    </div>
                    <div className="mt-0.5 text-[11px] text-subtle">
                      {c.countedBy?.fullName ?? "Unassigned"} · {c._count?.lines ?? c.lines?.length ?? 0} items
                    </div>
                  </div>
                  <Badge variant={STATUS_VARIANT[c.status]}>{c.status.replace("_", " ")}</Badge>
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {openId && <StockCountDialog id={openId} onClose={() => setOpenId(null)} onChanged={invalidate} />}
    </div>
  );
}

function StockCountDialog({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const queryClient = useQueryClient();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [actuals, setActuals] = useState<Record<string, string>>({});

  const count = useQuery({ queryKey: ["stock-count", id], queryFn: () => getStockCount(id) });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed. Please try again.");

  const record = useMutation({
    mutationFn: (input: { itemId: string; actualQuantity: number; varianceReason?: string }) =>
      recordCountedQuantity(id, input.itemId, input.actualQuantity, input.varianceReason),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["stock-count", id] }),
    onError,
  });

  const complete = useMutation({
    mutationFn: () => completeStockCount(id),
    onSuccess: () => {
      toast.success("Stock count completed — variances posted as movements.");
      onChanged();
      onClose();
    },
    onError,
  });

  const cancel = useMutation({
    mutationFn: () => cancelStockCount(id),
    onSuccess: () => {
      toast.success("Stock count cancelled.");
      onChanged();
      onClose();
    },
    onError,
  });

  const data = count.data;
  const isOpen = data?.status === "IN_PROGRESS";

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-sans">Stock count</DialogTitle>
        </DialogHeader>
        {count.isLoading || !data ? (
          <div className="grid h-32 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-subtle" />
          </div>
        ) : (
          <div className="grid gap-4">
            <div className="max-h-96 overflow-y-auto divide-y divide-hairline">
              {(data.lines ?? []).map((line) => {
                const expected = Number(line.expectedQuantity);
                const actualValue = actuals[line.id] ?? (line.actualQuantity ?? "");
                const variance = actualValue !== "" ? Number(actualValue) - expected : null;
                return (
                  <div key={line.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 py-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{line.item?.name}</div>
                      <div className="text-[11px] text-subtle">
                        Expected {expected} {line.item?.unit}
                      </div>
                    </div>
                    <Input
                      type="number"
                      step="0.01"
                      disabled={!isOpen}
                      className="h-8 w-24 text-xs"
                      placeholder="Actual"
                      value={actualValue}
                      onChange={(e) => setActuals((prev) => ({ ...prev, [line.id]: e.target.value }))}
                    />
                    <div className="flex items-center gap-2">
                      {variance !== null && variance !== 0 && (
                        <Input
                          disabled={!isOpen}
                          className="h-8 w-32 text-xs"
                          placeholder="Reason (if large)"
                          value={reasons[line.id] ?? line.varianceReason ?? ""}
                          onChange={(e) => setReasons((prev) => ({ ...prev, [line.id]: e.target.value }))}
                        />
                      )}
                      {isOpen && (
                        <button
                          disabled={actualValue === "" || record.isPending}
                          onClick={() =>
                            record.mutate({
                              itemId: line.itemId,
                              actualQuantity: Number(actualValue),
                              varianceReason: reasons[line.id],
                            })
                          }
                          className="btn-ghost h-8 text-xs disabled:opacity-50"
                        >
                          Save
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {isOpen && (
              <div className="flex items-center justify-end gap-3 border-t border-hairline pt-4">
                <button onClick={() => cancel.mutate()} disabled={cancel.isPending} className="btn-ghost text-sm">
                  Cancel count
                </button>
                <button onClick={() => complete.mutate()} disabled={complete.isPending} className="btn-primary text-sm">
                  {complete.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Complete count"}
                </button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
