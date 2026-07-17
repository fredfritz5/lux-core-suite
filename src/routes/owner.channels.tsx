import { createFileRoute } from "@tanstack/react-router";
import { Globe2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";

export const Route = createFileRoute("/owner/channels")({
  component: Channels,
});

function Channels() {
  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Financial"
        title="Channels"
        description="OTA connections — Booking.com, Jumia Travel and iCal sync."
      />
      <GlassPanel className="flex flex-col items-center gap-3 p-12 text-center">
        <Globe2 className="h-8 w-8 text-muted-foreground" />
        <h2 className="font-display text-lg font-medium">Not built yet</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          OTA channel sync (iCal polling now, certified Booking.com / Jumia Travel APIs later) is planned
          for a later phase. The reservation ledger already models "hold source" so this will plug in
          without reworking the booking core — it just hasn't been wired up yet.
        </p>
      </GlassPanel>
    </div>
  );
}
