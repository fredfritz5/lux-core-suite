import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { GuardedLink, moneyLabel } from "@/components/management/ManagementKit";
import { useCanAny } from "@/hooks/use-capabilities";
import type { ManagementSummaryUnitRow } from "@/lib/api/reports";
import { getDashboardReport } from "@/lib/api/reports";
import { listReservationOperationalSummary } from "@/lib/api/reservations";
import { getRestaurantDashboard } from "@/lib/api/restaurant";
import { getBarDashboard } from "@/lib/api/bar";
import { getCoffeeShopDashboard } from "@/lib/api/coffeeShop";
import { getGymDashboard } from "@/lib/api/gym";
import { BUSINESS_UNIT_HOME, BUSINESS_UNIT_REPORTS, businessUnitName } from "@/lib/business-unit-names";

// P1-B — one card per Business Unit ACTIVE at the current branch. Every
// card shows the branch's authoritative "collected" figure for that unit
// (management summary) and, where the unit already exposes live
// operational counts, those counts — fetched only when the user holds
// that unit's own key (the same key the server checks), so a GM of a
// Restaurant-only branch never triggers an Accommodation call, and a
// custom role without a unit's key simply sees the money line.
//
// Unit dashboards' own "revenue today" fields are deliberately NOT shown
// here: they are computed per unit on a different basis and would put a
// second, unreconciled revenue number next to "Collected".
//
// Unit dashboard endpoints take the branch from the x-property-id header;
// the branch id is part of every query key so switching branch never
// shows the previous branch's cached figures.

const EMPTY = { total: 0, count: 0 };

function todayKey(d: string | Date): string {
  return new Date(d).toISOString().slice(0, 10);
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1 text-sm">
      <span className="text-subtle">{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function AccommodationLines({ propertyId }: { propertyId?: string }) {
  const canReport = useCanAny("reports");
  const canOps = useCanAny("accommodation.reservations.view", "housekeeping", "housekeeping_assign", "maintenance_manage");
  const report = useQuery({ queryKey: ["reports", "dashboard", propertyId], queryFn: () => getDashboardReport(propertyId), enabled: canReport });
  const ops = useQuery({ queryKey: ["reservations", "operational-summary", propertyId], queryFn: () => listReservationOperationalSummary(propertyId), enabled: canOps });
  const today = todayKey(new Date());
  const rows = ops.data ?? [];
  return (
    <>
      {canReport && (
        <Line
          label="Occupancy now"
          value={report.isLoading ? "…" : report.isError ? "–" : `${report.data?.occupiedRooms ?? 0} / ${report.data?.totalRooms ?? 0} rooms (${report.data?.occupancy ?? 0}%)`}
        />
      )}
      {canOps && (
        <>
          <Line label="Arrivals today" value={ops.isLoading ? "…" : ops.isError ? "–" : String(rows.filter((r) => r.status !== "CHECKED_IN" && todayKey(r.checkIn) === today).length)} />
          <Line label="Departures today" value={ops.isLoading ? "…" : ops.isError ? "–" : String(rows.filter((r) => r.status === "CHECKED_IN" && todayKey(r.checkOut) === today).length)} />
          <Line label="In house" value={ops.isLoading ? "…" : ops.isError ? "–" : String(rows.filter((r) => r.status === "CHECKED_IN").length)} />
        </>
      )}
    </>
  );
}

function RestaurantLines({ propertyId }: { propertyId?: string }) {
  const can = useCanAny("restaurant.dashboard.view");
  const q = useQuery({ queryKey: ["restaurant", "dashboard", propertyId ?? "all"], queryFn: getRestaurantDashboard, enabled: can });
  if (!can) return null;
  return (
    <>
      <Line label="Orders today" value={q.isLoading ? "…" : q.isError ? "–" : String(q.data?.ordersTodayCount ?? 0)} />
      <Line label="Table reservations today" value={q.isLoading ? "…" : q.isError ? "–" : String(q.data?.reservationsTodayCount ?? 0)} />
      <Line label="Menu items available" value={q.isLoading ? "…" : q.isError ? "–" : `${q.data?.menuItemAvailableCount ?? 0} / ${q.data?.menuItemCount ?? 0}`} />
    </>
  );
}

function BarLines({ propertyId }: { propertyId?: string }) {
  const can = useCanAny("bar.dashboard.view");
  const q = useQuery({ queryKey: ["bar", "dashboard", propertyId ?? "all"], queryFn: getBarDashboard, enabled: can });
  if (!can) return null;
  return <Line label="Orders today" value={q.isLoading ? "…" : q.isError ? "–" : String(q.data?.ordersTodayCount ?? 0)} />;
}

function CoffeeLines({ propertyId }: { propertyId?: string }) {
  const can = useCanAny("coffeeShop.dashboard.view");
  const q = useQuery({ queryKey: ["coffee-shop", "dashboard", propertyId ?? "all"], queryFn: getCoffeeShopDashboard, enabled: can });
  if (!can) return null;
  return <Line label="Orders today" value={q.isLoading ? "…" : q.isError ? "–" : String(q.data?.ordersTodayCount ?? 0)} />;
}

function GymLines({ propertyId }: { propertyId?: string }) {
  const can = useCanAny("gym.dashboard.view");
  const q = useQuery({ queryKey: ["gym", "dashboard", propertyId ?? "all"], queryFn: getGymDashboard, enabled: can });
  if (!can) return null;
  return <Line label="Active members" value={q.isLoading ? "…" : q.isError ? "–" : `${q.data?.memberStatusCounts?.ACTIVE ?? 0} of ${q.data?.memberCount ?? 0}`} />;
}

export function UnitOverviewCard({ unitId, money, propertyId }: { unitId: string; money?: ManagementSummaryUnitRow; propertyId?: string }) {
  return (
    <article className="flex flex-col rounded-xl border border-hairline bg-card p-5 shadow-[var(--shadow-sm)]">
      <h3 className="font-sans text-base font-semibold">{businessUnitName(unitId)}</h3>
      <div className="mt-3 divide-y divide-hairline">
        <Line label="Collected today" value={moneyLabel(money?.today ?? EMPTY)} />
        <Line label="Collected · 7 days" value={moneyLabel(money?.last7Days ?? EMPTY)} />
        {unitId === "accommodation" && <AccommodationLines propertyId={propertyId} />}
        {unitId === "restaurant" && <RestaurantLines propertyId={propertyId} />}
        {unitId === "bar" && <BarLines propertyId={propertyId} />}
        {unitId === "coffee_shop" && <CoffeeLines propertyId={propertyId} />}
        {unitId === "gym" && <GymLines propertyId={propertyId} />}
      </div>
      <div className="mt-auto flex flex-wrap gap-4 pt-4">
        {BUSINESS_UNIT_HOME[unitId] && (
          <GuardedLink to={BUSINESS_UNIT_HOME[unitId]}>
            Open {businessUnitName(unitId)} <ArrowRight className="h-3 w-3" />
          </GuardedLink>
        )}
        {BUSINESS_UNIT_REPORTS[unitId] && <GuardedLink to={BUSINESS_UNIT_REPORTS[unitId]}>Reports</GuardedLink>}
      </div>
    </article>
  );
}
