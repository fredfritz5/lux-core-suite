import { createFileRoute } from "@tanstack/react-router";
import { PiggyBank } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";

export const Route = createFileRoute("/owner/forecast")({
  component: Forecast,
});

function Forecast() {
  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Financial"
        title="Forecast"
        description="Revenue and occupancy projections."
      />
      <GlassPanel className="flex flex-col items-center gap-3 p-12 text-center">
        <PiggyBank className="h-8 w-8 text-muted-foreground" />
        <h2 className="font-display text-lg font-medium">Not built yet</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          Forecasting needs enough historical occupancy and revenue data to project against — the
          Analytics and Reports pages already surface everything real that exists today. This view will
          come later, once the AI Operations Intelligence agent is built.
        </p>
      </GlassPanel>
    </div>
  );
}
