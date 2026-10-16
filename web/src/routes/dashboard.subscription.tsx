import { useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Boxes, CreditCard, ExternalLink, Loader2, Lock, Sparkles } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useHasDerived } from "@/hooks/use-capabilities";
import { ApiError } from "@/lib/api/client";
import { createMySubscriptionInvoice, getMySubscription, listMySubscriptionInvoices, listSubscriptionPlans, startMySubscriptionCheckout } from "@/lib/api/subscriptions";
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
  const [paymentMethod, setPaymentMethod] = useState<"MPESA" | "CARD">("MPESA");
  const [phone, setPhone] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);

  const subscription = useQuery({ queryKey: ["my-subscription"], queryFn: getMySubscription, enabled: isReady });
  const plans = useQuery({ queryKey: ["subscription-plans"], queryFn: listSubscriptionPlans, enabled: isReady && portfolioMode });
  const invoices = useQuery({ queryKey: ["subscription-invoices"], queryFn: listMySubscriptionInvoices, enabled: isReady && portfolioMode });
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
      toast.error("Could not activate this Business Unit.");
    },
  });

  const createInvoice = useMutation({
    mutationFn: createMySubscriptionInvoice,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["subscription-invoices"] }),
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not create the subscription invoice."),
  });

  const checkout = useMutation({
    mutationFn: (invoiceId: string) => startMySubscriptionCheckout(invoiceId, { method: paymentMethod, customerEmail: user!.email, customerPhone: paymentMethod === "MPESA" ? phone : undefined }),
    onSuccess: (attempt) => {
      queryClient.invalidateQueries({ queryKey: ["subscription-invoices"] });
      if (attempt.checkoutUrl) window.open(attempt.checkoutUrl, "_blank", "noopener,noreferrer");
      toast.success("Checkout created. Payment confirmation will update this invoice automatically.");
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not start checkout."),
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

      {portfolioMode && (
        <div className="mt-8 grid gap-6">
          <Panel title="Plans & subscription payment">
            <div className="p-5">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {(plans.data ?? []).map((plan) => {
                  const selected = (selectedPlanId ?? sub?.planId) === plan.id;
                  return (
                    <button key={plan.id} type="button" onClick={() => setSelectedPlanId(plan.id)} className={`rounded-lg border p-4 text-left transition ${selected ? "border-primary bg-primary/5" : "border-hairline hover:border-primary/40"}`}>
                      <div className="text-xs font-semibold uppercase tracking-wide text-subtle">{plan.name}</div>
                      <div className="mt-2 text-2xl font-semibold">{plan.priceAmount === null ? "Custom" : `${plan.currency} ${Number(plan.priceAmount).toLocaleString()}`}</div>
                      <div className="mt-1 text-xs text-subtle">{plan.billingInterval.toLowerCase()} · {plan.maxProperties ?? "Unlimited"} branches · {plan.maxBusinessUnits ?? "Unlimited"} units</div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-hairline pt-5">
                <div>
                  <div className="text-xs font-medium">Payment method</div>
                  <div className="mt-2 flex gap-2">
                    {(["MPESA", "CARD"] as const).map((method) => <button key={method} type="button" onClick={() => setPaymentMethod(method)} className={paymentMethod === method ? "btn-primary" : "btn-ghost"}>{method === "MPESA" ? "Mobile money" : "Card"}</button>)}
                  </div>
                </div>
                {paymentMethod === "MPESA" && <label className="grid gap-1 text-xs">Mobile number<input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="2547..." className="h-10 rounded-md border border-hairline bg-card px-3 text-sm" /></label>}
                <button type="button" disabled={createInvoice.isPending} onClick={() => createInvoice.mutate(selectedPlanId ?? sub?.planId)} className="btn-primary ml-auto">
                  {createInvoice.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />} Create invoice
                </button>
              </div>
            </div>
          </Panel>

          <Panel title="Invoices & payment history">
            {(invoices.data ?? []).length === 0 ? <p className="p-6 text-sm text-subtle">No subscription invoices yet.</p> : (
              <div className="divide-y divide-hairline">
                {(invoices.data ?? []).map((invoice) => {
                  const latest = invoice.paymentAttempts[0];
                  const payable = invoice.status === "OPEN" || invoice.status === "PAYMENT_PENDING";
                  return <div key={invoice.id} className="flex flex-wrap items-center gap-4 p-5">
                    <div className="min-w-48 flex-1"><div className="font-medium">{invoice.planName}</div><div className="mt-1 text-xs text-subtle">{new Date(invoice.periodStart).toLocaleDateString()} – {new Date(invoice.periodEnd).toLocaleDateString()} · {invoice.status}</div>{latest?.failureReason && <div className="mt-1 text-xs text-destructive">{latest.failureReason}</div>}</div>
                    <div className="text-right"><div className="font-semibold">{invoice.currency} {Number(invoice.totalAmount).toLocaleString()}</div>{invoice.paidAt && <div className="text-xs text-success">Paid {new Date(invoice.paidAt).toLocaleDateString()}</div>}</div>
                    {payable && <button type="button" disabled={checkout.isPending || (paymentMethod === "MPESA" && phone.trim().length < 7)} onClick={() => checkout.mutate(invoice.id)} className="btn-primary">Pay now <ExternalLink className="h-4 w-4" /></button>}
                  </div>;
                })}
              </div>
            )}
          </Panel>
        </div>
      )}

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
