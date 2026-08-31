import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Shirt } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getLaundryServicesDashboard } from "@/lib/api/laundryServices";

export const Route = createFileRoute("/dashboard/laundry-services/")({
  head: () => ({ meta: [{ title: "Laundry Services Dashboard — Admin" }, { name: "robots", content: "noindex" }] }),
  component: LaundryServicesDashboardPage,
});

function LaundryServicesDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({
    queryKey: ["laundry-services", "dashboard", filterPropertyId],
    queryFn: getLaundryServicesDashboard,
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
    <OpsShell brand="Hospitality" role={`Laundry Services · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Shirt className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Laundry Services Dashboard</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Your service catalog, at a glance.</p>

      {stats.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <StatCard label="Categories" value={String(data.categoryCount)} tone="primary" />
            <StatCard label="Services active" value={`${data.activeServices} / ${data.totalServices}`} tone="dark" />
            <StatCard label="Total services" value={String(data.totalServices)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Get set up">
              <div className="grid gap-3 p-6 text-sm">
                <Link to="/dashboard/laundry-services/categories" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Create service categories
                </Link>
                <Link to="/dashboard/laundry-services/services" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Build your service catalog — prices and turnaround times
                </Link>
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
