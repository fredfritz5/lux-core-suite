import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Wrench } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePropertyContext } from "@/hooks/use-property-context";
import { createEquipment, listEquipment, logMaintenance } from "@/lib/api/equipment";
import { ApiError } from "@/lib/api/client";
import type { Equipment, EquipmentStatus } from "@/lib/api/types";

// Phase D-inventory (frontend) — the generic Equipment asset register
// (warranty + maintenance schedule) had zero UI anywhere until this
// pass, distinct from Gym's own GymEquipment floor-plan model (that
// stays exactly as-is, see dashboard.gym.equipment.tsx). Any Business
// Unit with real physical assets — AC units, washers, a generator, a
// pool pump — gets this same shared panel on its Inventory page.
const STATUS_VARIANT: Record<EquipmentStatus, "success" | "warning" | "error" | "neutral"> = {
  OPERATIONAL: "success",
  UNDER_MAINTENANCE: "warning",
  OUT_OF_SERVICE: "error",
  RETIRED: "neutral",
};

function isOverdue(e: Equipment) {
  return !!e.nextMaintenanceDueAt && new Date(e.nextMaintenanceDueAt) < new Date();
}

export function BusinessUnitEquipmentPanel({ businessUnitId, businessUnitLabel }: { businessUnitId: string; businessUnitLabel: string }) {
  const queryClient = useQueryClient();

  const equipment = useQuery({
    queryKey: ["equipment", businessUnitId],
    queryFn: () => listEquipment(businessUnitId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["equipment", businessUnitId] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed. Please try again.");

  const doLogMaintenance = useMutation({
    mutationFn: (id: string) => logMaintenance(id),
    onSuccess: () => {
      toast.success("Maintenance logged");
      invalidate();
    },
    onError,
  });

  return (
    <div className="mt-8">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h2 className="font-sans text-lg font-semibold tracking-tight">{businessUnitLabel} equipment</h2>
        <NewEquipmentDialog businessUnitId={businessUnitId} onCreated={invalidate} />
      </div>

      <div className="mt-4">
        <Panel title="Asset register">
          {equipment.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (equipment.data ?? []).length === 0 ? (
            <p className="p-6 text-sm text-subtle">No equipment tracked here yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {(equipment.data ?? []).map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{e.name}</div>
                    <div className="mt-0.5 text-[11px] text-subtle">
                      {e.category ?? "Uncategorized"}
                      {e.warrantyExpiresAt ? ` · Warranty until ${new Date(e.warrantyExpiresAt).toLocaleDateString()}` : ""}
                      {e.nextMaintenanceDueAt ? ` · Next service ${new Date(e.nextMaintenanceDueAt).toLocaleDateString()}` : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {isOverdue(e) && <Badge variant="error">Service overdue</Badge>}
                    <Badge variant={STATUS_VARIANT[e.status]}>{e.status.replace(/_/g, " ")}</Badge>
                    <button onClick={() => doLogMaintenance.mutate(e.id)} disabled={doLogMaintenance.isPending} className="btn-ghost text-xs">
                      <Wrench className="h-3.5 w-3.5" /> Log service
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function NewEquipmentDialog({ businessUnitId, onCreated }: { businessUnitId: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [warrantyExpiresAt, setWarrantyExpiresAt] = useState("");
  const [maintenanceIntervalDays, setMaintenanceIntervalDays] = useState("");

  const create = useMutation({
    mutationFn: () =>
      createEquipment({
        businessUnitId,
        name,
        category: category || undefined,
        serialNumber: serialNumber || undefined,
        warrantyExpiresAt: warrantyExpiresAt || undefined,
        maintenanceIntervalDays: maintenanceIntervalDays ? Number(maintenanceIntervalDays) : undefined,
      }),
    onSuccess: () => {
      toast.success("Equipment added");
      onCreated();
      setOpen(false);
      setName("");
      setCategory("");
      setSerialNumber("");
      setWarrantyExpiresAt("");
      setMaintenanceIntervalDays("");
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not add the equipment."),
  });

  const submit = () => {
    if (!name.trim()) {
      toast.error("Equipment name is required.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Equipment
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New equipment</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Name</Label>
            <Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Category</Label>
              <Input className="mt-1.5" placeholder="AC unit, washer, generator…" value={category} onChange={(e) => setCategory(e.target.value)} />
            </div>
            <div>
              <Label>Serial number</Label>
              <Input className="mt-1.5" value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Warranty expires</Label>
              <Input type="date" className="mt-1.5" value={warrantyExpiresAt} onChange={(e) => setWarrantyExpiresAt(e.target.value)} />
            </div>
            <div>
              <Label>Service interval (days)</Label>
              <Input type="number" className="mt-1.5" value={maintenanceIntervalDays} onChange={(e) => setMaintenanceIntervalDays(e.target.value)} />
            </div>
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add equipment"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
