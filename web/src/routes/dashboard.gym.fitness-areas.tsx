import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { DoorOpen, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { createFitnessArea, deleteFitnessArea, listFitnessAreas, updateFitnessArea, type GymAreaAmenity } from "@/lib/api/gymFitnessAreas";
import { ApiError } from "@/lib/api/client";
import { Checkbox } from "@/components/ui/checkbox";

const GYM_AREA_AMENITY_LABELS: Record<GymAreaAmenity, string> = {
  CHANGING_ROOMS: "Changing rooms",
  SHOWERS: "Showers",
  LOCKERS: "Lockers",
  WATER_STATION: "Water station",
  PERSONAL_TRAINING_AREA: "Personal training area",
  WHEELCHAIR_ACCESSIBLE: "Wheelchair accessible",
  AIR_CONDITIONING: "Air conditioning",
};

export const Route = createFileRoute("/dashboard/gym/fitness-areas")({
  head: () => ({ meta: [{ title: "Fitness Areas — Gym" }, { name: "robots", content: "noindex" }] }),
  component: FitnessAreasPage,
});

function FitnessAreasPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const areas = useQuery({
    queryKey: ["gym", "fitness-areas", filterPropertyId],
    queryFn: listFitnessAreas,
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [capacity, setCapacity] = useState("1");
  const [amenities, setAmenities] = useState<GymAreaAmenity[]>([]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["gym", "fitness-areas"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const toggleAmenity = (a: GymAreaAmenity) =>
    setAmenities((prev) => (prev.includes(a) ? prev.filter((v) => v !== a) : [...prev, a]));

  const create = useMutation({
    mutationFn: () => createFitnessArea({ name, capacity: Number(capacity) || 1, amenities }),
    onSuccess: () => {
      toast.success("Fitness area created");
      setName("");
      setCapacity("1");
      setAmenities([]);
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateFitnessArea(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteFitnessArea(id),
    onSuccess: () => {
      toast.success("Fitness area removed");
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

  const rows = areas.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <DoorOpen className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Fitness Areas</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Weights Room, Cardio Floor, Studio — however your gym is laid out.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New fitness area">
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Weights Room" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Capacity</span>
              <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid gap-1.5 text-sm">
              <span className="text-subtle">Amenities</span>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(GYM_AREA_AMENITY_LABELS) as GymAreaAmenity[]).map((a) => (
                  <label key={a} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={amenities.includes(a)} onCheckedChange={() => toggleAmenity(a)} />
                    {GYM_AREA_AMENITY_LABELS[a]}
                  </label>
                ))}
              </div>
            </div>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add fitness area
            </button>
          </form>
        </Panel>

        <Panel title="Fitness areas">
          {areas.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No fitness areas yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((area) => (
                <div key={area.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{area.name}</div>
                    <div className="text-[11px] text-subtle">
                      Capacity {area.capacity} · {area._count?.equipment ?? 0} equipment item{area._count?.equipment === 1 ? "" : "s"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggleActive.mutate({ id: area.id, isActive: !area.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        area.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {area.isActive ? "Active" : "Inactive"}
                    </button>
                    <button
                      onClick={() => remove.mutate(area.id)}
                      disabled={remove.isPending || (area._count?.equipment ?? 0) > 0}
                      title={(area._count?.equipment ?? 0) > 0 ? "Move or remove this area's equipment first" : "Delete"}
                      className="text-subtle hover:text-destructive disabled:opacity-30"
                    >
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
