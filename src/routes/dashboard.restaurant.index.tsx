import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarCheck, LayoutDashboard, Loader2, MapPinned, Table2, TrendingUp, UtensilsCrossed } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getRestaurantDashboard } from "@/lib/api/restaurant";
import type { KitchenOrderStatusForDashboard, RestaurantTableStatus } from "@/lib/api/restaurant";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/restaurant/")({
  head: () => ({ meta: [{ title: "Restaurant Dashboard — Admin" }, { name: "robots", content: "noindex" }] }),
  component: RestaurantDashboardPage,
});

const STATUS_LABEL: Record<RestaurantTableStatus, string> = {
  AVAILABLE: "Available",
  OCCUPIED: "Occupied",
  RESERVED: "Reserved",
  CLEANING: "Cleaning",
  OUT_OF_SERVICE: "Out of service",
};

const STATUS_TONE: Record<RestaurantTableStatus, string> = {
  AVAILABLE: "bg-primary text-primary-foreground",
  OCCUPIED: "bg-destructive/15 text-destructive",
  RESERVED: "bg-amber-500/15 text-amber-600",
  CLEANING: "bg-blue-500/15 text-blue-600",
  OUT_OF_SERVICE: "bg-subtle/20 text-subtle",
};

const ORDER_STATUS_LABEL: Record<KitchenOrderStatusForDashboard, string> = {
  PENDING: "New",
  PREPARING: "Preparing",
  READY: "Ready",
  DELIVERED: "Delivered",
  PAID: "Paid",
  VOIDED: "Voided",
  CANCELLED: "Cancelled",
};

function RestaurantDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({
    queryKey: ["restaurant", "dashboard", filterPropertyId],
    queryFn: getRestaurantDashboard,
    enabled: isReady,
    // A genuinely live operational dashboard, not a snapshot from whenever
    // the page happened to load — refreshes on its own through a shift.
    refetchInterval: 30_000,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const data = stats.data;

  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <LayoutDashboard className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Restaurant Dashboard</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        What's happening in your restaurant right now — dining areas, tables, and menu, at a glance.
      </p>

      {stats.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          {data.lowStockIngredientCount > 0 && (
            <Link
              to="/dashboard/inventory"
              className="mt-6 flex items-center gap-3 border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-700 transition hover:bg-amber-500/15"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {data.lowStockIngredientCount} food/beverage ingredient{data.lowStockIngredientCount === 1 ? " is" : "s are"} at or below par —
              review Inventory.
            </Link>
          )}

          <div className="mt-6 grid gap-4 md:grid-cols-5">
            <StatCard label="Revenue today" value={currency(data.revenueToday)} tone="primary" />
            <StatCard label="Orders today" value={String(data.ordersTodayCount)} sub={`${data.orderStatusCountsToday.PENDING + data.orderStatusCountsToday.PREPARING + data.orderStatusCountsToday.READY} active now`} tone="dark" />
            <StatCard label="Average order value" value={currency(data.averageOrderValueToday)} tone="dark" />
            <StatCard label="Reservations today" value={String(data.reservationsTodayCount)} tone="dark" />
            <StatCard label="Staff working now" value={String(data.staffWorkingCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <StatCard label="Dining areas" value={String(data.diningAreaCount)} tone="primary" />
            <StatCard label="Tables" value={String(data.tableCount)} tone="dark" />
            <StatCard
              label="Menu items available"
              value={`${data.menuItemAvailableCount} / ${data.menuItemCount}`}
              sub={`${data.menuCategoryCount} categories`}
              tone="dark"
            />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Table status">
              {data.tableCount === 0 ? (
                <div className="p-8 text-center text-sm text-subtle">
                  No tables yet.{" "}
                  <Link to="/dashboard/restaurant/tables" className="link-underline text-foreground">
                    Add your first table
                  </Link>
                  .
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 p-6 sm:grid-cols-3">
                  {(Object.keys(STATUS_LABEL) as RestaurantTableStatus[]).map((status) => (
                    <div key={status} className="border border-hairline p-4 text-center">
                      <span className={`inline-block px-2 py-0.5 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[status]}`}>
                        {STATUS_LABEL[status]}
                      </span>
                      <div className="mt-2 font-sans text-2xl font-semibold tabular-nums">{data.tableStatusCounts[status]}</div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Orders today, by status">
              {data.ordersTodayCount === 0 ? (
                <div className="p-8 text-center text-sm text-subtle">No orders yet today.</div>
              ) : (
                <div className="grid grid-cols-2 gap-3 p-6 sm:grid-cols-3">
                  {(Object.keys(ORDER_STATUS_LABEL) as KitchenOrderStatusForDashboard[])
                    .filter((s) => data.orderStatusCountsToday[s] > 0)
                    .map((status) => (
                      <div key={status} className="border border-hairline p-4 text-center">
                        <span className="text-[10px] uppercase tracking-wide font-medium text-subtle">{ORDER_STATUS_LABEL[status]}</span>
                        <div className="mt-2 font-sans text-2xl font-semibold tabular-nums">{data.orderStatusCountsToday[status]}</div>
                      </div>
                    ))}
                </div>
              )}
            </Panel>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Panel title="Top sellers today">
              {data.topItemsToday.length === 0 ? (
                <div className="p-8 text-center text-sm text-subtle">No items sold yet today.</div>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.topItemsToday.map((item, i) => (
                    <div key={item.name} className="flex items-center justify-between gap-4 p-4">
                      <div className="flex items-center gap-3">
                        <span className="font-sans text-sm font-semibold text-subtle tabular-nums">#{i + 1}</span>
                        <span className="text-sm font-medium">{item.name}</span>
                      </div>
                      <span className="flex items-center gap-1 text-sm text-subtle tabular-nums">
                        <TrendingUp className="h-3.5 w-3.5" /> {item.quantity} sold
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Get set up">
              <div className="grid gap-3 p-6 text-sm">
                <Link to="/dashboard/restaurant/dining-areas" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  <MapPinned className="h-4 w-4 text-subtle" /> Create dining areas
                </Link>
                <Link to="/dashboard/restaurant/tables" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  <Table2 className="h-4 w-4 text-subtle" /> Add tables
                </Link>
                <Link to="/dashboard/restaurant/menu" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  <UtensilsCrossed className="h-4 w-4 text-subtle" /> Build your menu
                </Link>
                <Link to="/dashboard/restaurant/reservations" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  <CalendarCheck className="h-4 w-4 text-subtle" /> Manage reservations
                </Link>
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
