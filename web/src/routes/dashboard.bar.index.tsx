import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Martini, TrendingUp } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getBarDashboard } from "@/lib/api/bar";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/bar/")({
  head: () => ({ meta: [{ title: "Bar Dashboard — Admin" }, { name: "robots", content: "noindex" }] }),
  component: BarDashboardPage,
});

function BarDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({ queryKey: ["bar", "dashboard", filterPropertyId], queryFn: getBarDashboard, enabled: isReady, refetchInterval: 30_000 });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const data = stats.data;

  return (
    <OpsShell brand="Hospitality" role={`Bar & Lounge · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Martini className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Bar Dashboard</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Areas, tables, seats, and drinks, at a glance.</p>

      {stats.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <StatCard label="Revenue today" value={currency(data.revenueToday)} tone="primary" />
            <StatCard
              label="Orders today"
              value={String(data.ordersTodayCount)}
              sub={`${data.orderStatusCountsToday.OPEN + data.orderStatusCountsToday.PREPARING + data.orderStatusCountsToday.SERVED} open now`}
              tone="dark"
            />
            <StatCard label="Average order value" value={currency(data.averageOrderValueToday)} tone="dark" />
            <StatCard label="Drinks active" value={`${data.activeDrinkCount} / ${data.drinkCount}`} sub={`${data.drinkCategoryCount} categories`} tone="dark" />
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <StatCard label="Areas" value={String(data.areaCount)} tone="primary" />
            <StatCard label="Tables" value={String(data.tableCount)} tone="dark" />
            <StatCard label="Bar seats" value={String(data.seatCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Top sellers today">
              {data.topDrinksToday.length === 0 ? (
                <div className="p-8 text-center text-sm text-subtle">No drinks sold yet today.</div>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.topDrinksToday.map((item, i) => (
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
                <Link to="/dashboard/bar/areas" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Create areas
                </Link>
                <Link to="/dashboard/bar/seating" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Add tables and bar seats
                </Link>
                <Link to="/dashboard/bar/drink-categories" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Create drink categories
                </Link>
                <Link to="/dashboard/bar/drinks" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Build your drinks menu
                </Link>
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
