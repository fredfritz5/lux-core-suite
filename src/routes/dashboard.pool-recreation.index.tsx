import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Waves } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getPoolRecreationDashboard } from "@/lib/api/poolAreas";

export const Route = createFileRoute("/dashboard/pool-recreation/")({
  head: () => ({ meta: [{ title: "Pool & Recreation Dashboard — Admin" }, { name: "robots", content: "noindex" }] }),
  component: PoolRecreationDashboardPage,
});

function PoolRecreationDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({
    queryKey: ["pool-recreation", "dashboard", filterPropertyId],
    queryFn: getPoolRecreationDashboard,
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
    <OpsShell brand="Hospitality" role={`Pool & Recreation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Waves className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Pool & Recreation Dashboard</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Pools, activities, instructors, and rentals, at a glance.</p>

      {stats.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-4">
            <StatCard label="Pools" value={String(data.poolCount)} tone="primary" />
            <StatCard
              label="Activities active"
              value={`${data.activeActivities} / ${data.totalActivities}`}
              sub={`${data.activityCategoryCount} categories`}
              tone="dark"
            />
            <StatCard label="Instructors" value={String(data.instructorCount)} tone="dark" />
            <StatCard label="Cabanas / Loungers" value={`${data.cabanaCount} / ${data.loungerCount}`} sub={`${data.equipmentCount} equipment`} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Get set up">
              <div className="grid gap-3 p-6 text-sm">
                <Link to="/dashboard/pool-recreation/areas" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Create your pools
                </Link>
                <Link to="/dashboard/pool-recreation/activity-categories" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Create activity categories
                </Link>
                <Link to="/dashboard/pool-recreation/activities" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Build your activities — sessions, day passes, lessons
                </Link>
                <Link to="/dashboard/pool-recreation/instructors" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Add instructors
                </Link>
                <Link to="/dashboard/pool-recreation/rentals" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Set up cabanas, loungers, and equipment
                </Link>
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
