import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Waves } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { createArea, deleteArea, listAreas, updateArea } from "@/lib/api/poolAreas";
import { ApiError } from "@/lib/api/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/pool-recreation/areas")({
  head: () => ({ meta: [{ title: "Pools — Pool & Recreation" }, { name: "robots", content: "noindex" }] }),
  component: PoolsPage,
});

function PoolsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const areas = useQuery({
    queryKey: ["pool-recreation", "areas", filterPropertyId],
    queryFn: listAreas,
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [capacity, setCapacity] = useState("20");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["pool-recreation", "areas"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createArea({ name, capacity: Number(capacity) || 1 }),
    onSuccess: () => {
      toast.success("Pool added");
      setName("");
      invalidate();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateArea(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteArea(id),
    onSuccess: () => {
      toast.success("Pool removed");
      invalidate();
    },
    onError: (error: unknown) =>
      toast.error(error instanceof ApiError ? error.message : "Remove or move this pool's activities, cabanas, loungers, and equipment first."),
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
    <OpsShell brand="Hospitality" role={`Pool & Recreation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Waves className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Pools</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Infinity Pool, Kids Pool, Lap Pool — every physical pool you operate.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New pool">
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Infinity Pool" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Capacity (max swimmers)</span>
              <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add pool
            </button>
          </form>
        </Panel>

        <Panel title="Pools">
          {areas.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No pools yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((area) => {
                const contentCount =
                  (area._count?.activities ?? 0) + (area._count?.cabanas ?? 0) + (area._count?.loungers ?? 0) + (area._count?.equipment ?? 0);
                return (
                  <div key={area.id} className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <div className="font-medium">{area.name}</div>
                      <div className="text-[11px] text-subtle">
                        Capacity {area.capacity} · {area._count?.activities ?? 0} activities · {area._count?.cabanas ?? 0} cabanas ·{" "}
                        {area._count?.loungers ?? 0} loungers · {area._count?.equipment ?? 0} equipment
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Dialog>
                        <DialogTrigger className="btn-ghost text-xs">Photo</DialogTrigger>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle className="font-sans">Photo — {area.name}</DialogTitle>
                          </DialogHeader>
                          <MediaUploader category="POOL_AREA" linkedToId={area.id} label="Photo" />
                        </DialogContent>
                      </Dialog>
                      <button
                        onClick={() => toggle.mutate({ id: area.id, isActive: !area.isActive })}
                        className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                          area.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                        }`}
                      >
                        {area.isActive ? "Active" : "Inactive"}
                      </button>
                      <button
                        onClick={() => remove.mutate(area.id)}
                        disabled={remove.isPending || contentCount > 0}
                        title={contentCount > 0 ? "Remove this pool's activities, cabanas, loungers, and equipment first" : "Delete"}
                        className="text-subtle hover:text-destructive disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
