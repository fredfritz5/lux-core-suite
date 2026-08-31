import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CreditCard, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { createPlan, deletePlan, listPlans, updatePlan } from "@/lib/api/gym";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/gym/membership-plans")({
  head: () => ({ meta: [{ title: "Membership Plans — Gym" }, { name: "robots", content: "noindex" }] }),
  component: MembershipPlansPage,
});

function MembershipPlansPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const plans = useQuery({
    queryKey: ["gym", "membership-plans", filterPropertyId],
    queryFn: listPlans,
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [durationDays, setDurationDays] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["gym", "membership-plans"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createPlan({ name, price: Number(price), durationDays: Number(durationDays) }),
    onSuccess: () => {
      toast.success("Plan created");
      setName("");
      setPrice("");
      setDurationDays("");
      invalidate();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updatePlan(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deletePlan(id),
    onSuccess: () => {
      toast.success("Plan removed");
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

  const rows = plans.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <CreditCard className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Membership Plans</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Monthly, Quarterly, Annual — your own plan types, not a fixed list.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New plan">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !price || !durationDays) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Monthly" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Price</span>
                <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Duration (days)</span>
                <input
                  type="number"
                  min={1}
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  className="border border-hairline bg-background px-3 py-2"
                />
              </label>
            </div>
            <button type="submit" disabled={create.isPending || !name.trim() || !price || !durationDays} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add plan
            </button>
          </form>
        </Panel>

        <Panel title="Plans">
          {plans.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No plans yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((plan) => (
                <div key={plan.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{plan.name}</div>
                    <div className="text-[11px] text-subtle">
                      {currency(Number(plan.price))} · {plan.durationDays} days · {plan._count?.members ?? 0} member{plan._count?.members === 1 ? "" : "s"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggle.mutate({ id: plan.id, isActive: !plan.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        plan.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {plan.isActive ? "Active" : "Inactive"}
                    </button>
                    <button
                      onClick={() => remove.mutate(plan.id)}
                      disabled={remove.isPending || (plan._count?.members ?? 0) > 0}
                      title={(plan._count?.members ?? 0) > 0 ? "Move or remove this plan's members first" : "Delete"}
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
