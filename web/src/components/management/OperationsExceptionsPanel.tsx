import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { GuardedLink } from "@/components/management/ManagementKit";
import { getOperationsExceptions } from "@/lib/api/operations";
import { currency } from "@/lib/format";

// P3-05 - real operational counts for the branch, straight from GET /operations/exceptions. Each block appears only if the server
// included it (the caller's permissions open that area); nothing is estimated or invented here.
function Row({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
      <span>{label}</span>
      <span className={`font-semibold tabular-nums ${warn && value > 0 ? "text-destructive" : ""}`}>{value}</span>
    </li>
  );
}

export function OperationsExceptionsPanel({ propertyId, enabled }: { propertyId?: string; enabled: boolean }) {
  const q = useQuery({ queryKey: ["operations-exceptions", propertyId ?? "own"], queryFn: () => getOperationsExceptions(propertyId), enabled, refetchInterval: 60_000 });
  if (q.isLoading) return <div className="mt-5 grid h-16 place-items-center"><Loader2 className="h-4 w-4 animate-spin text-subtle" /></div>;
  if (q.isError || !q.data) return null;
  const d = q.data;
  if (!d.stays && !d.rooms && !d.maintenance && !d.approvals && !d.cashiers) return null;
  return (
    <section className="mt-5" aria-labelledby="ops-exceptions" data-testid="ops-exceptions">
      <h2 id="ops-exceptions" className="font-sans text-lg font-semibold tracking-tight">Operations today</h2>
      <p className="text-xs text-subtle">{d.today.date} · {d.today.basis}</p>
      <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {d.stays && (
          <Panel title="Front desk" action={<GuardedLink to="/dashboard/frontdesk">Open</GuardedLink>}>
            <ul className="divide-y divide-hairline">
              <Row label="Arrivals today" value={d.stays.arrivalsToday} />
              <Row label="Departures today" value={d.stays.departuresToday} />
              <Row label="Overdue departures" value={d.stays.overdueDepartures} warn />
              <Row label="Arrivals not checked in (past date)" value={d.stays.lateArrivalsNotCheckedIn} warn />
              <Row label="In house" value={d.stays.inHouse} />
              {d.stays.checkoutsWithBalance.map((c) => (
                <li key={c.reservationId} className="flex justify-between px-4 py-2 text-sm text-destructive">
                  <span>Room {c.room} leaves with a balance</span>
                  <span className="font-semibold tabular-nums">{currency(c.outstanding)}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {d.rooms && (
          <Panel title="Housekeeping" action={<GuardedLink to="/dashboard/housekeeping">Open</GuardedLink>}>
            <ul className="divide-y divide-hairline">
              <Row label="Dirty rooms" value={d.rooms.dirty} />
              <Row label="Dirty and not assigned" value={d.rooms.unassignedDirty} warn />
              <Row label="Being cleaned" value={d.rooms.cleaning} />
              <Row label="Waiting for inspection" value={d.rooms.awaitingInspection} />
              <Row label="Out of service" value={d.rooms.outOfService} warn />
              <Row label="Out of order" value={d.rooms.outOfOrder} warn />
            </ul>
          </Panel>
        )}
        {d.maintenance && (
          <Panel title="Maintenance" action={<GuardedLink to="/dashboard/maintenance">Open</GuardedLink>}>
            <ul className="divide-y divide-hairline">
              <Row label="Open jobs" value={d.maintenance.open} />
              <Row label="Not yet assigned" value={d.maintenance.unassigned} warn />
              <Row label="Blocked" value={d.maintenance.blocked} warn />
            </ul>
          </Panel>
        )}
        {(d.approvals || d.cashiers) && (
          <Panel title="Money and approvals" action={<GuardedLink to="/dashboard/approvals">Approvals</GuardedLink>}>
            <ul className="divide-y divide-hairline">
              {d.approvals && <Row label="Requests waiting for your decision" value={d.approvals.waitingForYou} warn />}
              {d.cashiers && <Row label="Cashier differences to review" value={d.cashiers.discrepanciesToReview} warn />}
              {d.cashiers && <Row label="Cashier sessions open now" value={d.cashiers.openSessions} />}
            </ul>
          </Panel>
        )}
      </div>
    </section>
  );
}
