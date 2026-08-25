import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard, Loader2, MapPinned, Table2, UtensilsCrossed } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getRestaurantDashboard } from "@/lib/api/restaurant";
import type { RestaurantTableStatus } from "@/lib/api/restaurant";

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

function RestaurantDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({
    queryKey: ["restaurant", "dashboard", filterPropertyId],
    queryFn: getRestaurantDashboard,
    enabled: isReady,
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
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={useNavForRole(user!.role)} propertySwitcher>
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
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
