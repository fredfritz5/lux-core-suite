import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, BadgeDollarSign, BedDouble, ClipboardCheck, CreditCard, HelpCircle, Layers, Loader2, SprayCan, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { useRouteAccess } from "@/hooks/use-capabilities";
import { listRooms } from "@/lib/api/tenants";
import { listReservationOperationalSummary } from "@/lib/api/reservations";
import { localDateIso, todaysMovements } from "@/lib/accommodation/overview";
import { summariseRooms } from "@/lib/accommodation/inventory";

type ShortcutPath =
  | "/dashboard/accommodation/units" | "/dashboard/accommodation/unit-types" | "/dashboard/accommodation/rates" | "/dashboard/reservations"
  | "/dashboard/frontdesk" | "/dashboard/housekeeping" | "/dashboard/payments" | "/dashboard/accommodation/reports"
  | "/dashboard/maintenance" | "/dashboard/help";

// AC-S3 — the one Accommodation entry point for a branch: real numbers for today, and shortcuts to everything the signed-in
// user may open. (It used to be a model selector with readiness panels and "Not available yet" placeholders.)
export function AccommodationWorkspace() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { properties, filterPropertyId, isLoading: propertyLoading, setSelectedPropertyId } = usePropertyContext();
  const property = properties.find((p) => p.id === filterPropertyId);

  const rooms = useQuery({ queryKey: ["rooms", filterPropertyId], queryFn: () => listRooms(filterPropertyId), enabled: isReady && Boolean(filterPropertyId) });
  const stays = useQuery({
    queryKey: ["reservations", "operational-summary", filterPropertyId],
    queryFn: () => listReservationOperationalSummary(filterPropertyId),
    enabled: isReady && Boolean(filterPropertyId),
  });

  const access = {
    units: useRouteAccess("/dashboard/accommodation/units"),
    types: useRouteAccess("/dashboard/accommodation/unit-types"),
    rates: useRouteAccess("/dashboard/accommodation/rates"),
    bookings: useRouteAccess("/dashboard/reservations"),
    frontdesk: useRouteAccess("/dashboard/frontdesk"),
    housekeeping: useRouteAccess("/dashboard/housekeeping"),
    payments: useRouteAccess("/dashboard/payments"),
    reports: useRouteAccess("/dashboard/accommodation/reports"),
    maintenance: useRouteAccess("/dashboard/maintenance"),
    help: useRouteAccess("/dashboard/help"),
  };

  if (isLoading || !isReady || propertyLoading) {
    return <div className="grid min-h-64 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-subtle" aria-label="Loading accommodation" /></div>;
  }
  if (!user) return null;

  const roomRows = rooms.data ?? [];
  const summary = summariseRooms(roomRows);
  const today = todaysMovements(stays.data ?? [], localDateIso());
  const loadFailed = rooms.isError || stays.isError;

  return (
    <OpsShell brand="Accommodation" role={`Branch operations · ${user.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Accommodation" }]}>
      {!filterPropertyId ? (
        <Panel title="Choose a branch">
          <div className="p-5 text-sm text-subtle">
            <p>Accommodation is run one branch at a time. Select a branch in the header, then open its workspace.</p>
            <div className="mt-4 flex flex-wrap gap-2">{properties.map((p) => <Button key={p.id} variant="outline" onClick={() => setSelectedPropertyId(p.id)}>{p.name}</Button>)}</div>
          </div>
        </Panel>
      ) : (
        <>
          <PageHeader title="Accommodation" subtitle={`Rooms, bookings and today's work at ${property?.name ?? "this branch"}.`} />

          {rooms.isSuccess && roomRows.length === 0 && (
            <section aria-label="Getting started" className="mt-5 rounded-xl border border-primary/30 bg-primary/5 p-5">
              <h2 className="font-semibold">Start here</h2>
              <p className="mt-1 text-sm text-subtle">You have no rooms yet. Add your room types, then your rooms (or import them from Excel) and you can take your first booking.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {access.types.state === "allowed" && <Button asChild size="sm"><Link to="/dashboard/accommodation/unit-types">Add room types</Link></Button>}
                {access.units.state === "allowed" && <Button asChild size="sm" variant="outline"><Link to="/dashboard/accommodation/units">Add rooms</Link></Button>}
                {access.help.state === "allowed" && <Button asChild size="sm" variant="ghost"><Link to="/dashboard/help">Open Help & Getting Started</Link></Button>}
              </div>
            </section>
          )}

          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Rooms" value={rooms.data ? String(roomRows.length) : rooms.isError ? "Unavailable" : "—"} />
            <StatCard label="Occupied now" value={rooms.data ? String(summary.occupied) : "—"} />
            <StatCard label="Ready to sell" value={rooms.data ? String(summary.available) : "—"} />
            <StatCard label="Need cleaning" value={rooms.data ? String(summary.needsCleaning) : "—"} />
          </div>
          {loadFailed && <p role="status" className="mt-3 flex items-center gap-2 text-xs text-destructive"><AlertCircle className="h-4 w-4" />Some figures could not be loaded. Refresh the page to try again.</p>}

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <Panel title="Today" action={access.frontdesk.state === "allowed" ? <Link to="/dashboard/frontdesk" className="text-sm font-medium text-primary">Open Front Desk <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link> : undefined}>
              <dl className="grid grid-cols-2 gap-4 p-5 text-sm">
                <div><dt className="text-subtle">Arriving today</dt><dd className="text-2xl font-semibold">{stays.data ? today.arrivals : "—"}</dd></div>
                <div><dt className="text-subtle">Leaving today</dt><dd className="text-2xl font-semibold">{stays.data ? today.departures : "—"}</dd></div>
                <div><dt className="text-subtle">In the hotel now</dt><dd className="text-2xl font-semibold">{stays.data ? today.inHouse : "—"}</dd></div>
                <div><dt className="text-subtle">Overdue check-outs</dt><dd className={`text-2xl font-semibold ${today.overdueCheckOuts > 0 ? "text-destructive" : ""}`}>{stays.data ? today.overdueCheckOuts : "—"}</dd></div>
              </dl>
              {summary.outOfService > 0 && <p className="border-t border-hairline px-5 py-3 text-xs text-subtle">{summary.outOfService} room{summary.outOfService === 1 ? " is" : "s are"} out of service.</p>}
            </Panel>
            <Panel title="Open a screen">
              <div className="grid gap-2 p-5 sm:grid-cols-2">
                <Shortcut to="/dashboard/accommodation/units" icon={<BedDouble className="h-4 w-4" />} label="Rooms" allowed={access.units.state === "allowed"} />
                <Shortcut to="/dashboard/accommodation/unit-types" icon={<Layers className="h-4 w-4" />} label="Room Types" allowed={access.types.state === "allowed"} />
                <Shortcut to="/dashboard/accommodation/rates" icon={<BadgeDollarSign className="h-4 w-4" />} label="Prices" allowed={access.rates.state === "allowed"} />
                <Shortcut to="/dashboard/reservations" icon={<ClipboardCheck className="h-4 w-4" />} label="Bookings" allowed={access.bookings.state === "allowed"} />
                <Shortcut to="/dashboard/frontdesk" icon={<ClipboardCheck className="h-4 w-4" />} label="Front Desk" allowed={access.frontdesk.state === "allowed"} />
                <Shortcut to="/dashboard/housekeeping" icon={<SprayCan className="h-4 w-4" />} label="Housekeeping" allowed={access.housekeeping.state === "allowed"} />
                <Shortcut to="/dashboard/payments" icon={<CreditCard className="h-4 w-4" />} label="Bills & Payments" allowed={access.payments.state === "allowed"} />
                <Shortcut to="/dashboard/accommodation/reports" icon={<ClipboardCheck className="h-4 w-4" />} label="Reports" allowed={access.reports.state === "allowed"} />
                <Shortcut to="/dashboard/maintenance" icon={<Wrench className="h-4 w-4" />} label="Maintenance" allowed={access.maintenance.state === "allowed"} />
                <Shortcut to="/dashboard/help" icon={<HelpCircle className="h-4 w-4" />} label="Help & Getting Started" allowed={access.help.state === "allowed"} />
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}

function Shortcut({ to, icon, label, allowed }: { to: ShortcutPath; icon: ReactNode; label: string; allowed: boolean }) {
  if (!allowed) return null;
  return (
    <Link to={to} className="flex min-h-11 items-center gap-2 rounded-md border border-hairline px-3 text-sm hover:border-primary/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
      {icon}{label}
    </Link>
  );
}
