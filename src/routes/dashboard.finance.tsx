import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, PiggyBank } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { getAccountingSummary } from "@/lib/api/accounting";
import { listPayments } from "@/lib/api/payments";
import { listPurchaseOrders } from "@/lib/api/suppliers";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/finance")({
  head: () => ({ meta: [{ title: "Finance — Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: () => <FinancePage />,
});

// The front door of the Finance section — a small overview built entirely
// from data the Payments/Suppliers/Accounting modules already expose, not
// a new ledger of its own. Detail work (recording a payment, managing a
// supplier, the full revenue-by-department breakdown) still happens on
// those modules' own pages, linked from here.
function FinancePage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();

  const summary = useQuery({
    queryKey: ["accounting", "summary", filterPropertyId],
    queryFn: () => getAccountingSummary(filterPropertyId),
    enabled: isReady,
  });
  const payments = useQuery({
    queryKey: ["payments", filterPropertyId],
    queryFn: () => listPayments(filterPropertyId),
    enabled: isReady,
  });
  const purchaseOrders = useQuery({
    queryKey: ["purchase-orders", filterPropertyId],
    queryFn: () => listPurchaseOrders(filterPropertyId),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const recentPayments = (payments.data ?? []).slice(0, 6);
  const outstandingOrders = (purchaseOrders.data ?? []).filter((po) => po.status !== "PAID");
  const outstandingTotal = outstandingOrders.reduce((sum, po) => sum + Number(po.amount), 0);

  return (
    <OpsShell brand="Hospitality" role={`Finance · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <PiggyBank className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Finance</h1>
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Where the money stands right now. For the full detail, see{" "}
        <Link to="/dashboard/accounting" className="underline underline-offset-2">
          Accounting
        </Link>
        ,{" "}
        <Link to="/dashboard/payments" className="underline underline-offset-2">
          Payments
        </Link>{" "}
        or{" "}
        <Link to="/dashboard/suppliers" className="underline underline-offset-2">
          Suppliers
        </Link>
        .
      </p>

      {summary.isLoading ? (
        <div className="mt-8 grid h-24 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-6 grid gap-4 grid-cols-2 md:grid-cols-4">
          <StatCard label="Revenue collected" value={currency(summary.data?.totalRevenue ?? 0)} tone="primary" />
          <StatCard label="Expenses" value={currency(summary.data?.totalExpenses ?? 0)} />
          <StatCard label="Net income" value={currency(summary.data?.netIncome ?? 0)} tone="dark" />
          <StatCard
            label="Owed to suppliers"
            value={currency(outstandingTotal)}
            sub={`${outstandingOrders.length} order${outstandingOrders.length === 1 ? "" : "s"} unpaid`}
          />
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Panel title="Recent payments">
          {payments.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : recentPayments.length === 0 ? (
            <p className="p-6 text-sm text-subtle">No payments recorded yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {recentPayments.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    {/* EPIC1 Phase 8 gap-closure — most Payment rows aren't
                        reservation-linked at all (Bar/Coffee Shop/Spa/
                        Conference & Events/Pool & Recreation/
                        Transportation/Gym sales all have reservationId
                        null), so this used to mislabel every one of them
                        as generically "Reservation." description is
                        Payment's own always-present human-readable label
                        (Master POS's own primary label, same field). */}
                    <div className="truncate text-sm font-medium">{p.description}</div>
                    <div className="mt-0.5 text-[11px] text-subtle">
                      {p.method} · {new Date(p.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="shrink-0 text-sm font-medium tabular-nums">{currency(Number(p.amount))}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Purchase orders awaiting payment">
          {purchaseOrders.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : outstandingOrders.length === 0 ? (
            <p className="p-6 text-sm text-subtle">Nothing owed to suppliers right now.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {outstandingOrders.slice(0, 6).map((po) => (
                <div key={po.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{po.supplier?.name ?? "Supplier"}</div>
                    <div className="mt-0.5 text-[11px] text-subtle">{po.description} · {po.status}</div>
                  </div>
                  <div className="shrink-0 text-sm font-medium tabular-nums">{currency(Number(po.amount))}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
