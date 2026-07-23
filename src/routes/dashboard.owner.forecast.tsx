import { createFileRoute } from "@tanstack/react-router";
import { PiggyBank } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { getNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/owner/forecast")({
  head: () => ({ meta: [{ title: "Forecast — Owner" }, { name: "robots", content: "noindex" }] }),
  component: ForecastPage,
});

function ForecastPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background" />;
  }

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={getNavForRole(user!.role)} accent="ink">
      <div className="flex items-center gap-3">
        <PiggyBank className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight text-white">Forecast</h1>
      </div>
      <p className="mt-2 text-sm text-white/60">Revenue and occupancy projections.</p>

      <div className="mt-8 flex flex-col items-center gap-3 border border-white/10 bg-card p-12 text-center">
        <PiggyBank className="h-8 w-8 text-subtle" />
        <h2 className="font-sans font-semibold text-lg">Not built yet</h2>
        <p className="max-w-md text-sm text-subtle">
          Forecasting needs enough historical occupancy and revenue data to project against — the Analytics and
          Revenue pages already surface everything real that exists today. This view will come later, once the AI
          Operations Intelligence agent is built.
        </p>
      </div>
    </OpsShell>
  );
}
