import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CreditCard, Loader2 } from "lucide-react";
import { OpsShell, StatCard } from "@/components/ops/OpsShell";
import { useRequireSuperAuth, useSuperLogout } from "@/hooks/use-super-auth";
import {
  listTenantsWithHealth,
  superAdminListSubscriptionPlans,
  superAdminListSubscriptions,
  superAdminChangeTenantPlan,
  superAdminSetSubscriptionStatus,
} from "@/lib/api/super-admin";
import type { SubscriptionStatus } from "@/lib/api/subscriptions";
import { SUPER_NAV } from "@/lib/super-nav";
import { ApiError } from "@/lib/api/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/platform/billing")({
  head: () => ({ meta: [{ title: "Billing — Platform Console" }, { name: "robots", content: "noindex" }] }),
  component: BillingPage,
});

const STATUS_STYLE: Record<SubscriptionStatus, string> = {
  TRIAL: "bg-blue-500/15 text-blue-400",
  PENDING: "bg-amber-500/15 text-amber-400",
  ACTIVE: "bg-primary text-primary-foreground",
  PAST_DUE: "bg-amber-500/15 text-amber-400",
  SUSPENDED: "bg-destructive/15 text-destructive",
  CANCELLED: "bg-white/10 text-white/50",
  EXPIRED: "bg-white/10 text-white/50",
};

const ALL_STATUSES: SubscriptionStatus[] = ["TRIAL", "PENDING", "ACTIVE", "PAST_DUE", "SUSPENDED", "CANCELLED", "EXPIRED"];

function BillingPage() {
  const { superAdmin, isLoading, isReady } = useRequireSuperAuth();
  const logout = useSuperLogout();
  const queryClient = useQueryClient();

  const subscriptions = useQuery({ queryKey: ["super-admin", "subscriptions"], queryFn: superAdminListSubscriptions, enabled: isReady });
  const plans = useQuery({ queryKey: ["super-admin", "subscription-plans"], queryFn: superAdminListSubscriptionPlans, enabled: isReady });
  const tenants = useQuery({ queryKey: ["super-admin", "tenants"], queryFn: listTenantsWithHealth, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["super-admin", "subscriptions"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const changePlan = useMutation({
    mutationFn: ({ tenantId, planId }: { tenantId: string; planId: string }) => superAdminChangeTenantPlan(tenantId, planId),
    onSuccess: () => {
      toast.success("Plan changed");
      invalidate();
    },
    onError,
  });
  const setStatus = useMutation({
    mutationFn: ({ tenantId, status }: { tenantId: string; status: SubscriptionStatus }) => superAdminSetSubscriptionStatus(tenantId, status),
    onSuccess: () => {
      toast.success("Status updated");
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

  const subscriptionRows = subscriptions.data ?? [];
  const planRows = plans.data ?? [];
  const allTenants = tenants.data ?? [];
  const subscribedTenantIds = new Set(subscriptionRows.map((s) => s.tenantId));
  const unsubscribedTenants = allTenants.filter((t) => !subscribedTenantIds.has(t.id));

  return (
    <OpsShell brand="Platform" role={`Super Admin · ${superAdmin!.email}`} items={SUPER_NAV} accent="ink" onSignOut={() => logout.mutate()} search={false} notifications={false}>
      <h1 className="font-sans text-2xl font-semibold tracking-tight text-white">Billing</h1>
      <p className="mt-2 text-sm text-white/60">
        Each organization's subscription plan, entitlements, and lifecycle status. A tenant with no subscription row
        here is grandfathered — unrestricted, exactly as every tenant behaved before this model existed.
      </p>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <StatCard label="Subscribed organizations" value={String(subscriptionRows.length)} tone="primary" />
        <StatCard label="Grandfathered (no subscription)" value={String(unsubscribedTenants.length)} tone="dark" />
        <StatCard label="Plans" value={String(planRows.length)} tone="dark" />
      </div>

      {subscriptions.isLoading ? (
        <div className="mt-8 grid h-48 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : subscriptionRows.length === 0 ? (
        <div className="mt-8 flex flex-col items-center gap-3 border border-white/10 bg-card p-12 text-center">
          <CreditCard className="h-6 w-6 text-subtle" />
          <p className="max-w-md text-sm text-subtle">
            No organization has a subscription yet — every tenant today is grandfathered. New signups through the
            onboarding flow will appear here.
          </p>
        </div>
      ) : (
        <div className="mt-8 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-widest text-white/40 border-b border-white/10">
                <th className="px-4 py-3">Organization</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Entitlements</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {subscriptionRows.map((s) => (
                <tr key={s.id} className="hover:bg-white/5 transition">
                  <td className="px-4 py-3">
                    <div className="font-medium text-white">{s.tenant.name}</div>
                    <div className="text-[11px] text-white/40">{s.tenant.slug}</div>
                  </td>
                  <td className="px-4 py-3 text-white/70">{s.plan.name}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_STYLE[s.status]}`}>{s.status}</span>
                  </td>
                  <td className="px-4 py-3 text-white/70">{s.entitlements.length}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <ChangePlanDialog
                        tenantName={s.tenant.name}
                        currentPlanId={s.planId}
                        plans={planRows}
                        pending={changePlan.isPending}
                        onChange={(planId) => changePlan.mutate({ tenantId: s.tenantId, planId })}
                      />
                      <select
                        value={s.status}
                        onChange={(e) => setStatus.mutate({ tenantId: s.tenantId, status: e.target.value as SubscriptionStatus })}
                        disabled={setStatus.isPending}
                        className="border border-white/10 bg-transparent px-2 py-1 text-[11px] text-white/70"
                      >
                        {ALL_STATUSES.map((st) => (
                          <option key={st} value={st} className="text-black">
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </OpsShell>
  );
}

function ChangePlanDialog({
  tenantName,
  currentPlanId,
  plans,
  pending,
  onChange,
}: {
  tenantName: string;
  currentPlanId: string;
  plans: { id: string; name: string; maxBusinessUnits: number | null }[];
  pending: boolean;
  onChange: (planId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-xs">Change plan</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Change plan — {tenantName}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2">
          {plans.map((p) => (
            <button
              key={p.id}
              disabled={pending || p.id === currentPlanId}
              onClick={() => {
                onChange(p.id);
                setOpen(false);
              }}
              className="text-left border border-hairline px-4 py-2.5 text-sm hover:bg-stone/60 transition disabled:opacity-40"
            >
              <div className="font-medium">{p.name}</div>
              <div className="text-[11px] text-subtle">
                {p.maxBusinessUnits === null ? "Unlimited Business Units" : `Up to ${p.maxBusinessUnits} Business Unit(s)`}
                {p.id === currentPlanId ? " · current plan" : ""}
              </div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
