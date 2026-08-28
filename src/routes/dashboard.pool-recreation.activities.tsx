import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarRange, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listActivityCategories, createActivity, deleteActivity, listActivities, updateActivity } from "@/lib/api/poolActivities";
import { listAreas } from "@/lib/api/poolAreas";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/pool-recreation/activities")({
  head: () => ({ meta: [{ title: "Activities — Pool & Recreation" }, { name: "robots", content: "noindex" }] }),
  component: ActivitiesPage,
});

function ActivitiesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const categories = useQuery({
    queryKey: ["pool-recreation", "activity-categories", filterPropertyId],
    queryFn: listActivityCategories,
    enabled: isReady,
  });
  const areas = useQuery({
    queryKey: ["pool-recreation", "areas", filterPropertyId],
    queryFn: listAreas,
    enabled: isReady,
  });
  const [categoryFilter, setCategoryFilter] = useState("");
  const activities = useQuery({
    queryKey: ["pool-recreation", "activities", categoryFilter, filterPropertyId],
    queryFn: () => listActivities(categoryFilter || undefined),
    enabled: isReady,
  });

  const [categoryId, setCategoryId] = useState("");
  const [poolId, setPoolId] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("");
  const [capacity, setCapacity] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["pool-recreation", "activities"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () =>
      createActivity({
        categoryId,
        poolId: poolId || undefined,
        name,
        price: Number(price),
        durationMinutes: durationMinutes ? Number(durationMinutes) : undefined,
        capacity: capacity ? Number(capacity) : undefined,
      }),
    onSuccess: () => {
      toast.success("Activity created");
      setName("");
      setPrice("");
      setDurationMinutes("");
      setCapacity("");
      invalidate();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { isAvailable?: boolean } }) => updateActivity(id, patch),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteActivity(id),
    onSuccess: () => {
      toast.success("Activity removed");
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

  const categoryRows = categories.data ?? [];
  const poolRows = areas.data ?? [];
  const activityRows = activities.data ?? [];

  if (!categories.isLoading && categoryRows.length === 0) {
    return (
      <OpsShell brand="Hospitality" role={`Pool & Recreation · ${user!.email}`} items={navItems} propertySwitcher>
        <div className="flex items-center gap-3">
          <CalendarRange className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Activities</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create an activity category first — every activity belongs to one.</p>
          <Link to="/dashboard/pool-recreation/activity-categories" className="btn-primary mt-2">
            Go to Categories
          </Link>
        </div>
      </OpsShell>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Pool & Recreation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <CalendarRange className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Activities</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Sessions, day passes, and lessons. A pool is optional — a day pass usually isn't tied to one specific pool, but a lesson often is.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New activity">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !categoryId || !price) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Category</span>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select a category</option>
                {categoryRows.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Pool (optional)</span>
              <select value={poolId} onChange={(e) => setPoolId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Not tied to a specific pool</option>
                {poolRows.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Beginner Swim Lesson" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid grid-cols-3 gap-4">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Price</span>
                <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Duration (min)</span>
                <input type="number" min={1} value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} placeholder="Optional" className="border border-hairline bg-background px-3 py-2" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Capacity</span>
                <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Optional" className="border border-hairline bg-background px-3 py-2" />
              </label>
            </div>
            <button type="submit" disabled={create.isPending || !name.trim() || !categoryId || !price} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add activity
            </button>
          </form>
        </Panel>

        <Panel
          title="Activities"
          action={
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="border border-hairline bg-background px-2 py-1 text-xs">
              <option value="">All categories</option>
              {categoryRows.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          }
        >
          {activities.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : activityRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No activities yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {activityRows.map((activity) => (
                <div key={activity.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{activity.name}</div>
                    <div className="text-[11px] text-subtle">
                      {currency(Number(activity.price))}
                      {activity.durationMinutes ? ` · ${activity.durationMinutes} min` : ""}
                      {activity.capacity ? ` · up to ${activity.capacity}` : ""} · {activity.category?.name}
                      {activity.pool ? ` · ${activity.pool.name}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggle.mutate({ id: activity.id, patch: { isAvailable: !activity.isAvailable } })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        activity.isAvailable ? "bg-primary text-primary-foreground" : "bg-destructive/15 text-destructive"
                      }`}
                    >
                      {activity.isAvailable ? "Available" : "Unavailable"}
                    </button>
                    <button onClick={() => remove.mutate(activity.id)} className="text-subtle hover:text-destructive">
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
