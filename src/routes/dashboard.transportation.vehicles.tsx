import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Truck } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { createVehicle, deleteVehicle, listVehicles, setVehicleStatus } from "@/lib/api/transportationVehicles";
import type { VehicleStatus } from "@/lib/api/transportationVehicles";
import { ApiError } from "@/lib/api/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/transportation/vehicles")({
  head: () => ({ meta: [{ title: "Vehicles — Transportation" }, { name: "robots", content: "noindex" }] }),
  component: VehiclesPage,
});

const STATUS_LABEL: Record<VehicleStatus, string> = {
  AVAILABLE: "Available",
  ASSIGNED: "Assigned",
  IN_TRIP: "In Trip",
  MAINTENANCE: "Maintenance",
  OUT_OF_SERVICE: "Out of Service",
};

const STATUS_TONE: Record<VehicleStatus, string> = {
  AVAILABLE: "bg-primary text-primary-foreground",
  ASSIGNED: "bg-blue-500/15 text-blue-600",
  IN_TRIP: "bg-amber-500/15 text-amber-600",
  MAINTENANCE: "bg-subtle/20 text-subtle",
  OUT_OF_SERVICE: "bg-destructive/15 text-destructive",
};

// Mirrors the backend's ALLOWED_TRANSITIONS in
// transportationVehicleService.ts exactly — kept in sync by hand, same
// as dashboard.gym.members.tsx's own mirrored map. Only decides which
// buttons to show; the backend's own guard is the real enforcement.
const ALLOWED_TRANSITIONS: Record<VehicleStatus, VehicleStatus[]> = {
  AVAILABLE: ["ASSIGNED", "MAINTENANCE", "OUT_OF_SERVICE"],
  ASSIGNED: ["IN_TRIP", "AVAILABLE", "MAINTENANCE", "OUT_OF_SERVICE"],
  IN_TRIP: ["AVAILABLE", "MAINTENANCE", "OUT_OF_SERVICE"],
  MAINTENANCE: ["AVAILABLE", "OUT_OF_SERVICE"],
  OUT_OF_SERVICE: ["AVAILABLE", "MAINTENANCE"],
};

function VehiclesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const vehicles = useQuery({
    queryKey: ["transportation", "vehicles", filterPropertyId],
    queryFn: listVehicles,
    enabled: isReady,
  });
  const [plateNumber, setPlateNumber] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [capacity, setCapacity] = useState("4");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["transportation", "vehicles"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createVehicle({ plateNumber, make, model, capacity: Number(capacity) || 1 }),
    onSuccess: () => {
      toast.success("Vehicle added");
      setPlateNumber("");
      setMake("");
      setModel("");
      invalidate();
    },
    onError,
  });
  const changeStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: VehicleStatus }) => setVehicleStatus(id, status),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteVehicle(id),
    onSuccess: () => {
      toast.success("Vehicle removed");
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

  const rows = vehicles.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Transportation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Truck className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Vehicles</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Status changes only offer valid next steps — e.g. a vehicle in maintenance can't jump straight to In Trip.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New vehicle">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!plateNumber.trim() || !make.trim() || !model.trim()) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Plate number</span>
              <input value={plateNumber} onChange={(e) => setPlateNumber(e.target.value)} placeholder="KDA 123X" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Make</span>
                <input value={make} onChange={(e) => setMake(e.target.value)} placeholder="Toyota" className="border border-hairline bg-background px-3 py-2" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Model</span>
                <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Prado" className="border border-hairline bg-background px-3 py-2" />
              </label>
            </div>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Capacity (passengers)</span>
              <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !plateNumber.trim() || !make.trim() || !model.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add vehicle
            </button>
          </form>
        </Panel>

        <Panel title="Vehicles">
          {vehicles.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No vehicles yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((vehicle) => (
                <div key={vehicle.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">
                      {vehicle.make} {vehicle.model} · {vehicle.plateNumber}
                    </div>
                    <div className="text-[11px] text-subtle">Seats {vehicle.capacity}{vehicle.year ? ` · ${vehicle.year}` : ""}</div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Dialog>
                      <DialogTrigger className="btn-ghost text-xs">Photo</DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle className="font-sans">
                            Photo — {vehicle.make} {vehicle.model}
                          </DialogTitle>
                        </DialogHeader>
                        <MediaUploader category="VEHICLE" linkedToId={vehicle.id} label="Photo" />
                      </DialogContent>
                    </Dialog>
                    <span className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[vehicle.status]}`}>
                      {STATUS_LABEL[vehicle.status]}
                    </span>
                    {ALLOWED_TRANSITIONS[vehicle.status].map((next) => (
                      <button key={next} onClick={() => changeStatus.mutate({ id: vehicle.id, status: next })} className="btn-ghost text-xs">
                        {STATUS_LABEL[next]}
                      </button>
                    ))}
                    <button onClick={() => remove.mutate(vehicle.id)} className="text-subtle hover:text-destructive">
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
