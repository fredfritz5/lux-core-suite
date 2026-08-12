import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Receipt } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import { listReservations } from "@/lib/api/reservations";
import { listPayments } from "@/lib/api/payments";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/invoices")({
  head: () => ({ meta: [{ title: "Invoices — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <PropertyProvider>
      <InvoicesPage />
    </PropertyProvider>
  ),
});

function nights(checkIn: string, checkOut: string) {
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function InvoicesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const { filterPropertyId } = usePropertyContext();

  const reservations = useQuery({
    queryKey: ["reservations", filterPropertyId],
    queryFn: () => listReservations(filterPropertyId),
    enabled: isReady,
  });
  const payments = useQuery({
    queryKey: ["payments", filterPropertyId],
    queryFn: () => listPayments(filterPropertyId),
    enabled: isReady,
  });

  const folios = useMemo(() => {
    return (reservations.data ?? [])
      .filter((r) => r.status !== "CANCELLED" && r.status !== "NO_SHOW")
      .map((r) => {
        const n = nights(r.checkIn, r.checkOut);
        const estimatedTotal = Number(r.room?.roomType?.basePrice ?? 0) * n;
        const paid = (payments.data ?? [])
          .filter((p) => p.reservationId === r.id && p.status === "COMPLETED")
          .reduce((sum, p) => sum + Number(p.amount), 0);
        return { reservation: r, nights: n, estimatedTotal, paid, balance: estimatedTotal - paid };
      });
  }, [reservations.data, payments.data]);

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Receipt className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Invoices</h1>
        </div>
        <PropertySwitcher />
      </div>
      <p className="mt-2 text-sm text-subtle">
        Each stay's folio — estimated total based on the room rate, what's been collected, and
        what's outstanding.
      </p>

      <div className="mt-8">
        <Panel title={`Folios · ${folios.length}`}>
          {reservations.isLoading || payments.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : folios.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No active or past stays yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Guest</th>
                    <th className="px-6 py-3">Room</th>
                    <th className="px-6 py-3">Stay</th>
                    <th className="px-6 py-3 text-right">Est. total</th>
                    <th className="px-6 py-3 text-right">Paid</th>
                    <th className="px-6 py-3 text-right">Balance</th>
                    <th className="px-6 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {folios.map(({ reservation: r, nights: n, estimatedTotal, paid, balance }) => (
                    <tr key={r.id} className="hover:bg-stone/60 transition">
                      <td className="px-6 py-3 font-medium">{r.guest?.name}</td>
                      <td className="px-6 py-3 text-subtle">{r.room?.label}</td>
                      <td className="px-6 py-3 text-subtle">
                        {new Date(r.checkIn).toLocaleDateString()} –{" "}
                        {new Date(r.checkOut).toLocaleDateString()} · {n}n
                      </td>
                      <td className="px-6 py-3 text-right tabular-nums">
                        {currency(estimatedTotal)}
                      </td>
                      <td className="px-6 py-3 text-right tabular-nums text-primary">
                        {currency(paid)}
                      </td>
                      <td className="px-6 py-3 text-right font-semibold tabular-nums">
                        {currency(balance)}
                      </td>
                      <td className="px-6 py-3">
                        <span
                          className={`inline-block px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                            balance <= 0
                              ? "bg-primary text-primary-foreground"
                              : "bg-primary/15 text-primary"
                          }`}
                        >
                          {balance <= 0 ? "Settled" : "Balance due"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
