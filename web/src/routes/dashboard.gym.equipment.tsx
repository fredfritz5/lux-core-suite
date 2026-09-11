import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Wrench } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listFitnessAreas } from "@/lib/api/gymFitnessAreas";
import { backfillGymEquipmentLinks, createEquipment, deleteEquipment, linkToEquipmentRegister, listEquipment, updateEquipment } from "@/lib/api/gymEquipment";
import { logMaintenance } from "@/lib/api/equipment";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/gym/equipment")({
  head: () => ({ meta: [{ title: "Equipment | Gym" }, { name: "robots", content: "noindex" }] }),
  component: EquipmentPage,
});

function EquipmentPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const fitnessAreas = useQuery({
    queryKey: ["gym", "fitness-areas", filterPropertyId],
    queryFn: listFitnessAreas,
    enabled: isReady,
  });
  const equipment = useQuery({
    queryKey: ["gym", "equipment", filterPropertyId],
    queryFn: () => listEquipment(),
    enabled: isReady,
  });

  const [fitnessAreaId, setFitnessAreaId] = useState("");
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["gym", "equipment"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createEquipment({ fitnessAreaId: fitnessAreaId || undefined, name, quantity: Number(quantity) || 1 }),
    onSuccess: () => {
      toast.success("Equipment added");
      setName("");
      setQuantity("1");
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateEquipment(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteEquipment(id),
    onSuccess: () => {
      toast.success("Equipment removed");
      invalidate();
    },
    onError,
  });
  const linkRegister = useMutation({
    mutationFn: (id: string) => linkToEquipmentRegister(id),
    onSuccess: () => {
      toast.success("Now tracking warranty/maintenance for this item");
      invalidate();
    },
    onError,
  });
  const logService = useMutation({
    mutationFn: (equipmentId: string) => logMaintenance(equipmentId),
    onSuccess: () => {
      toast.success("Service logged");
      invalidate();
    },
    onError,
  });
  const backfillLinks = useMutation({
    mutationFn: () => backfillGymEquipmentLinks(),
    onSuccess: (linked) => {
      invalidate();
      toast.success(linked.length === 0 ? "Every item is already tracked." : `Enabled maintenance tracking for ${linked.length} item${linked.length === 1 ? "" : "s"}.`);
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

  const areaRows = fitnessAreas.data ?? [];
  const equipmentRows = equipment.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Wrench className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Equipment</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Treadmills, dumbbells, machines, optionally assigned to a fitness area.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New equipment">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Treadmill" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Quantity</span>
              <input type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Fitness area (optional)</span>
              <select value={fitnessAreaId} onChange={(e) => setFitnessAreaId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Unassigned</option>
                {areaRows.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add equipment
            </button>
          </form>
        </Panel>

        <Panel
          title="Equipment"
          action={
            <button onClick={() => backfillLinks.mutate()} disabled={backfillLinks.isPending} className="btn-ghost text-sm">
              {backfillLinks.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Track maintenance for all"}
            </button>
          }
        >
          {equipment.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : equipmentRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No equipment yet. Add your first item.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {equipmentRows.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{item.name}</div>
                    <div className="text-[11px] text-subtle">
                      Qty {item.quantity}
                      {item.fitnessArea ? ` · ${item.fitnessArea.name}` : " · Unassigned"}
                      {item.equipment?.nextMaintenanceDueAt ? ` · Next service ${new Date(item.equipment.nextMaintenanceDueAt).toLocaleDateString()}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.equipmentId ? (
                      <button onClick={() => logService.mutate(item.equipmentId!)} disabled={logService.isPending} className="btn-ghost text-[11px] px-2 py-1">
                        <Wrench className="h-3.5 w-3.5" /> Log service
                      </button>
                    ) : (
                      <button onClick={() => linkRegister.mutate(item.id)} disabled={linkRegister.isPending} className="btn-ghost text-[11px] px-2 py-1">
                        Track maintenance
                      </button>
                    )}
                    <button
                      onClick={() => toggleActive.mutate({ id: item.id, isActive: !item.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        item.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {item.isActive ? "Active" : "Inactive"}
                    </button>
                    <button onClick={() => remove.mutate(item.id)} className="text-subtle hover:text-destructive">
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
