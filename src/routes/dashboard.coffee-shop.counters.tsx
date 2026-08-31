import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { DoorOpen, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { assignCounterStaff, createCounter, deleteCounter, listCounters, updateCounter } from "@/lib/api/coffeeShop";
import { listStaff } from "@/lib/api/staff";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/coffee-shop/counters")({
  head: () => ({ meta: [{ title: "Counters — Coffee Shop" }, { name: "robots", content: "noindex" }] }),
  component: CountersPage,
});

function CountersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const counters = useQuery({
    queryKey: ["coffee-shop", "counters", filterPropertyId],
    queryFn: listCounters,
    enabled: isReady,
  });
  const staff = useQuery({
    queryKey: ["staff", filterPropertyId, "coffee_shop"],
    queryFn: () => listStaff(filterPropertyId, "coffee_shop"),
    enabled: isReady,
  });
  const [name, setName] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["coffee-shop", "counters"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createCounter({ name }),
    onSuccess: () => {
      toast.success("Counter created");
      setName("");
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateCounter(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteCounter(id),
    onSuccess: () => {
      toast.success("Counter removed");
      invalidate();
    },
    onError,
  });
  // Phase 2 (staff-linking pattern extension, 2026-08-31) — who's
  // stationed at this counter right now.
  const assignStaff = useMutation({
    mutationFn: ({ id, staffId }: { id: string; staffId: string | null }) => assignCounterStaff(id, staffId),
    onSuccess: invalidate,
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const rows = counters.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Coffee Shop · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <DoorOpen className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Counters</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Main Counter, Drive-Through Window, Mobile Pickup — your ordering and pickup points.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New counter">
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Main Counter" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add counter
            </button>
          </form>
        </Panel>

        <Panel title="Counters">
          {counters.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No counters yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((counter) => (
                <div key={counter.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{counter.name}</div>
                    {counter.description && <div className="text-[11px] text-subtle">{counter.description}</div>}
                    <label className="mt-1.5 flex items-center gap-2 text-[11px] text-subtle">
                      <span>Staff:</span>
                      <select
                        value={counter.assignedStaffId ?? ""}
                        onChange={(e) => assignStaff.mutate({ id: counter.id, staffId: e.target.value || null })}
                        className="border border-hairline bg-background px-1.5 py-0.5"
                      >
                        <option value="">Not assigned</option>
                        {(staff.data ?? []).map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.fullName}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggleActive.mutate({ id: counter.id, isActive: !counter.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        counter.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {counter.isActive ? "Active" : "Inactive"}
                    </button>
                    <button onClick={() => remove.mutate(counter.id)} className="text-subtle hover:text-destructive">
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
