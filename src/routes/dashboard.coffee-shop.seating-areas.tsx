import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { createSeatingArea, deleteSeatingArea, listSeatingAreas, updateSeatingArea } from "@/lib/api/coffeeShop";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/coffee-shop/seating-areas")({
  head: () => ({ meta: [{ title: "Seating Areas — Coffee Shop" }, { name: "robots", content: "noindex" }] }),
  component: SeatingAreasPage,
});

function SeatingAreasPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const areas = useQuery({
    queryKey: ["coffee-shop", "seating-areas", filterPropertyId],
    queryFn: listSeatingAreas,
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [capacity, setCapacity] = useState("1");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["coffee-shop", "seating-areas"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createSeatingArea({ name, capacity: Number(capacity) || 1 }),
    onSuccess: () => {
      toast.success("Seating area created");
      setName("");
      setCapacity("1");
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateSeatingArea(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteSeatingArea(id),
    onSuccess: () => {
      toast.success("Seating area removed");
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
    <OpsShell brand="Hospitality" role={`Coffee Shop · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Building2 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Seating Areas</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Indoor Seating, Patio — however your space is laid out.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New seating area">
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Indoor Seating" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Capacity</span>
              <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add seating area
            </button>
          </form>
        </Panel>

        <Panel title="Seating areas">
          {areas.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No seating areas yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((area) => (
                <div key={area.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{area.name}</div>
                    <div className="text-[11px] text-subtle">
                      Capacity {area.capacity}
                      {area.description ? ` · ${area.description}` : ""}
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
                    <button onClick={() => remove.mutate(area.id)} className="text-subtle hover:text-destructive">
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
