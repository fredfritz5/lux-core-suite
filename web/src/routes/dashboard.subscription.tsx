import type { ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Boxes, Loader2, Lock, Sparkles } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useHasDerived } from "@/hooks/use-capabilities";
import { ApiError } from "@/lib/api/client";
import { getMySubscription } from "@/lib/api/subscriptions";
import { getBusinessUnitCatalog, getMyBusinessUnits, installBusinessUnit, type BusinessUnitSummary } from "@/lib/api/businessUnits";
import { bucketBusinessUnits } from "@/lib/business-unit-buckets";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/subscription")({
  head: () => ({ meta: [{ title: "Subscription & Business Units | Admin" }, { name: "robots", content: "noindex" }] }),
  component: SubscriptionPage,
});

function SubscriptionPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { filterPropertyId, properties } = usePropertyContext();
  const portfolioMode = useHasDerived("platform.portfolio") && filterPropertyId === undefined;
  const queryClient = useQueryClient();

  const subscription = useQuery({ queryKey: ["my-subscription"], queryFn: getMySubscription, enabled: isReady });
  const catalog = useQuery({ queryKey: ["business-unit-catalog"], queryFn: getBusinessUnitCatalog, enabled: isReady });
  const activeHere = useQuery({
    queryKey: ["my-business-units", filterPropertyId ?? "all"],
    queryFn: () => getMyBusinessUnits(filterPropertyId),
    enabled: isReady,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["my-business-units"] });
    queryClient.invalidateQueries({ queryKey: ["my-subscription"] });
  };

  const activate = useMutation({
    mutationFn: (businessUnitId: string) => installBusinessUnit(businessUnitId, filterPropertyId),
    onSuccess: (_data, businessUnitId) => {
      const unit = (catalog.data ?? []).find((u) => u.id === businessUnitId);
      toast.success(`${unit?.name ?? "Business Unit"} activated`);
      invalidate();
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && error.message === "upgrade_required") {
        toast.error("Your current plan doesn't include this Business Unit. Upgrade to activate it.");
        return;
      }
      toast.error(error instanceof ApiError ? error.message : "Could not activate this Business Unit.");
    },
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const sub = subscription.data ?? null;
  const allUnits = catalog.data ?? [];
  const activeIds = new Set((activeHere.data ?? []).map((u) => u.id));
  // No Subscription row at all is the grandfather rule (subscriptionService.ts's
  // isBusinessUnitEntitled) — this tenant predates entitlements, so nothing is
  // restricted for it and every non-active unit is available to activate, none
  // locked.
  const entitledIds = sub ? new Set(sub.entitlements.map((e) => e.businessUnitId)) : null;
  const { active, available, locked } = bucketBusinessUnits(allUnits, activeIds, entitledIds);

  const currentPropertyLabel =
    filterPropertyId === undefined ? "All properties" : (properties.find((p) => p.id === filterPropertyId)?.name ?? "–");

  return (
    <OpsShell brand={portfolioMode ? "Portfolio" : "Hospitality"} role={`${portfolioMode ? "Ownership" : "Branch Admin"} · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Boxes className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Subscription & Billing</h1>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-subtle">
        A Business Unit is an operational service your organization runs (Accommodation, Restaurant, Spa, ...). What
        your plan <em>allows</em> is separate from what's <em>active</em> at a given property. Facilities (pools,
        conference rooms, event spaces) are physical assets booked by guests, not Business Units; they live under{" "}
        <span className="font-medium text-foreground">Facilities</span> in the sidebar, unaffected by this page.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <StatCard label="Current plan" value={sub?.plan.name ?? "Unrestricted"} sub={sub ? sub.status : "No subscription on file"} />
        <StatCard label="Business Units included" value={String(sub ? sub.entitlements.length : allUnits.length)} />
        <StatCard label="Current property" value={currentPropertyLabel} />
      </div>

      {/* P1-A — entitlement and limit visibility. Read-only by design: the
          tenant self-service plan change (PATCH /subscriptions/me/plan) has
          no payment step, so it is NOT offered here (it would be a free,
          unpaid upgrade). Paid plan changes and invoicing are deferred to the
          subscription-billing phase (DEC-16 / GAP-P01, GAP-P03). */}
      <div className="mt-6">
        <Panel title="Plan, limits and billing">
          <dl className="grid gap-4 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-[10px] uppercase tracking-widest text-subtle">Status</dt><dd className="mt-1 font-medium">{sub ? sub.status.toLowerCase().replace("_", " ") : "No subscription on file"}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-widest text-subtle">Branches</dt><dd className="mt-1 font-medium">{properties.length}{sub?.plan.maxProperties != null ? ` of ${sub.plan.maxProperties}` : " (no limit)"}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-widest text-subtle">Business Units in plan</dt><dd className="mt-1 font-medium">{sub ? sub.entitlements.filter((e) => !e.revokedAt).length : allUnits.length}{sub?.plan.maxBusinessUnits != null ? ` of ${sub.plan.maxBusinessUnits}` : ""}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-widest text-subtle">{sub?.trialEndsAt ? "Trial ends" : "Current period ends"}</dt><dd className="mt-1 font-medium">{sub?.trialEndsAt ? new Date(sub.trialEndsAt).toLocaleDateString() : sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString() : "–"}</dd></div>
          </dl>
          <p className="border-t border-hairline px-5 py-3 text-xs text-subtle">
            Plan changes, invoices and payment of your subscription are not available in self-service yet. Contact the platform team to change
            plan. Activating a Business Unit is limited to the units your plan includes.
          </p>
        </Panel>
      </div>

      <div className="mt-8 grid gap-6">
        <Panel title={`Active here · ${active.length}`}>
          {active.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">Nothing active at this branch yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {active.map((unit) => (
                <UnitRow key={unit.id} unit={unit} />
              ))}
            </div>
          )}
        </Panel>

        <Panel title={`Available to activate · ${available.length}`}>
          {available.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">Nothing else your plan includes right now.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {available.map((unit) => (
                <UnitRow
                  key={unit.id}
                  unit={unit}
                  action={
                    <button
                      onClick={() => activate.mutate(unit.id)}
                      disabled={activate.isPending}
                      className="btn-primary text-xs"
                    >
                      {activate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      Activate
                    </button>
                  }
                />
              ))}
            </div>
          )}
        </Panel>

        {locked.length > 0 && (
          <Panel title={`Locked · ${locked.length}`}>
            <div className="divide-y divide-hairline">
              {locked.map((unit) => (
                <UnitRow key={unit.id} unit={unit} locked planName={sub?.plan.name} />
              ))}
            </div>
          </Panel>
        )}
      </div>
    </OpsShell>
  );
}

function UnitRow({
  unit,
  action,
  locked = false,
  planName,
}: {
  unit: Pick<BusinessUnitSummary, "id" | "name" | "description">;
  action?: ReactNode;
  locked?: boolean;
  planName?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 p-4">
      <div className="min-w-0">
        <div className="text-sm font-medium">{unit.name}</div>
        <div className="mt-0.5 text-[11px] text-subtle">{unit.description}</div>
      </div>
      <div className="shrink-0">
        {locked ? (
          <span className="flex items-center gap-1.5 text-[11px] text-subtle">
            <Lock className="h-3.5 w-3.5" /> Upgrade{planName ? ` from "${planName}"` : ""} to unlock
          </span>
        ) : (
          action
        )}
      </div>
    </div>
  );
}
