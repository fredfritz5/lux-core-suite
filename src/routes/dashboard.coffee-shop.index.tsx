import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Coffee, Loader2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getCoffeeShopDashboard } from "@/lib/api/coffeeShop";

export const Route = createFileRoute("/dashboard/coffee-shop/")({
  head: () => ({ meta: [{ title: "Coffee Shop Dashboard — Admin" }, { name: "robots", content: "noindex" }] }),
  component: CoffeeShopDashboardPage,
});

function CoffeeShopDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({
    queryKey: ["coffee-shop", "dashboard", filterPropertyId],
    queryFn: getCoffeeShopDashboard,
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
    <OpsShell brand="Hospitality" role={`Coffee Shop · ${user!.email}`} items={useNavForRole(user!.role)} propertySwitcher>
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
          <div className="mt-8 grid gap-4 md:grid-cols-4">
            <StatCard label="Counters" value={String(data.counterCount)} tone="primary" />
            <StatCard label="Seating areas" value={String(data.seatingAreaCount)} tone="dark" />
            <StatCard
              label="Menu items active"
              value={`${data.activeItemCount} / ${data.itemCount}`}
              sub={`${data.menuCategoryCount} categories`}
              tone="dark"
            />
            <StatCard label="Modifier groups" value={String(data.modifierGroupCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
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
