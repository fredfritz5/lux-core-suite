import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Boxes, Loader2, Sparkles, Tags, Users } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getSpaDashboard } from "@/lib/api/spa";

export const Route = createFileRoute("/dashboard/spa/")({
  head: () => ({ meta: [{ title: "Spa Dashboard — Admin" }, { name: "robots", content: "noindex" }] }),
  component: SpaDashboardPage,
});

function SpaDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({ queryKey: ["spa", "dashboard", filterPropertyId], queryFn: getSpaDashboard, enabled: isReady });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const data = stats.data;

  return (
    <OpsShell brand="Hospitality" role={`Spa · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Sparkles className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Spa Dashboard</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        What's happening in your spa right now — treatments, treatment rooms, therapists, and packages, at a glance.
      </p>

      {stats.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-4">
            <StatCard label="Treatment categories" value={String(data.treatmentCategoryCount)} tone="primary" />
            <StatCard
              label="Treatments active"
              value={`${data.activeTreatmentCount} / ${data.treatmentCount}`}
              sub={`${data.treatmentRoomCount} treatment rooms`}
              tone="dark"
            />
            <StatCard label="Therapists" value={String(data.therapistCount)} tone="dark" />
            <StatCard label="Packages" value={String(data.packageCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Get set up">
              <div className="grid gap-3 p-6 text-sm">
                <Link to="/dashboard/spa/treatment-categories" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  <Tags className="h-4 w-4 text-subtle" /> Create treatment categories
                </Link>
                <Link to="/dashboard/spa/treatments" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  <Sparkles className="h-4 w-4 text-subtle" /> Build your treatment menu
                </Link>
                <Link to="/dashboard/spa/therapists" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  <Users className="h-4 w-4 text-subtle" /> Add therapists
                </Link>
                <Link to="/dashboard/spa/packages" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  <Boxes className="h-4 w-4 text-subtle" /> Build a package
                </Link>
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
