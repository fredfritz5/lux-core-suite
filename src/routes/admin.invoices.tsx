import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { StatusPill } from "@/components/hospitality/status-pill";
import { listReservations } from "@/lib/api/reservations";
import { listPayments } from "@/lib/api/payments";
import { currency, formatDate } from "@/lib/format";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/invoices")({
  component: Invoices,
});

function nights(checkIn: string, checkOut: string) {
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function Invoices() {
  const { selectedPropertyId } = usePropertyContext();
  const reservations = useQuery({
    queryKey: ["reservations", selectedPropertyId],
    queryFn: () => listReservations(selectedPropertyId),
  });
  const payments = useQuery({
    queryKey: ["payments", selectedPropertyId],
    queryFn: () => listPayments(selectedPropertyId),
  });

  const isLoading = reservations.isLoading || payments.isLoading;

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

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Finance"
        title="Invoices"
        description="Each stay's folio — estimated total based on the room rate, what's been collected, and what's outstanding."
      />

      <GlassPanel className="overflow-hidden">
        {isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : folios.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">No active or past stays yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Room</th>
                  <th className="px-4 py-3">Stay</th>
                  <th className="px-4 py-3 text-right">Est. total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {folios.map(({ reservation: r, nights: n, estimatedTotal, paid, balance }) => (
                  <tr key={r.id} className="transition-colors hover:bg-white/5">
                    <td className="px-4 py-3 font-medium">{r.guest?.name}</td>
                    <td className="px-4 py-3 text-muted-foreground">{r.room?.label}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatDate(r.checkIn, "MMM d")} – {formatDate(r.checkOut, "MMM d")} · {n}n
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{currency(estimatedTotal)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald">{currency(paid)}</td>
                    <td className="px-4 py-3 text-right font-display tabular-nums">{currency(balance)}</td>
                    <td className="px-4 py-3">
                      <StatusPill tone={balance <= 0 ? "emerald" : "amber"}>
                        {balance <= 0 ? "Settled" : "Balance due"}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
