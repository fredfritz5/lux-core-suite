import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Coffee, Loader2, TrendingUp } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getCoffeeShopDashboard } from "@/lib/api/coffeeShop";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/coffee-shop/")({
  head: () => ({ meta: [{ title: "Coffee Shop Dashboard | Admin" }, { name: "robots", content: "noindex" }] }),
  component: CoffeeShopDashboardPage,
});

function CoffeeShopDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({
    queryKey: ["coffee-shop", "dashboard", filterPropertyId],
    queryFn: getCoffeeShopDashboard,
    enabled: isReady,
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
    <OpsShell brand="Hospitality" role={`Coffee Shop · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Coffee className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Coffee Shop Dashboard</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Counters, seating, menu, and modifiers, at a glance.</p>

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
            <StatCard label="Menu items active" value={`${data.activeItemCount} / ${data.itemCount}`} sub={`${data.menuCategoryCount} categories`} tone="dark" />
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <StatCard label="Counters" value={String(data.counterCount)} tone="primary" />
            <StatCard label="Seating areas" value={String(data.seatingAreaCount)} tone="dark" />
            <StatCard label="Modifier groups" value={String(data.modifierGroupCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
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
                <Link to="/dashboard/coffee-shop/counters" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Add counters and seating areas
                </Link>
                <Link to="/dashboard/coffee-shop/menu-categories" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Create menu categories
                </Link>
                <Link to="/dashboard/coffee-shop/menu" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Build your menu
                </Link>
                <Link to="/dashboard/coffee-shop/modifiers" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Set up modifier groups
                </Link>
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
