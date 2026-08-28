import { createFileRoute } from "@tanstack/react-router";
import { Loader2, IdCard } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { GuestServiceRequestsPanel } from "@/components/ops/GuestServiceRequestsPanel";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/concierge")({
  head: () => ({ meta: [{ title: "Concierge — Hospitality Core" }, { name: "robots", content: "noindex" }] }),
  component: ConciergePage,
});

// Moved out of Front Desk's own page — it was one panel bolted onto an
// already-dense arrivals/departures/room-board screen. Front Desk still
// sees concierge asks alongside every other department's on the Guest
// Requests queue; this page is where they're actually worked.
const CONCIERGE_TYPE_LABELS: Record<string, string> = {
  TAXI: "Taxi",
  AIRPORT_TRANSFER: "Airport transfer",
  TOURS: "Tours & excursions",
  WAKE_UP_CALL: "Wake-up call",
  RESTAURANT_RECOMMENDATION: "Restaurant recommendation",
};

function ConciergePage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "FRONT_DESK"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Concierge · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <IdCard className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Concierge</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Taxis, tours, wake-up calls, recommendations — every guest ask that isn't a room or a plate.</p>

      <div className="mt-6">
        <GuestServiceRequestsPanel category="CONCIERGE" typeLabels={CONCIERGE_TYPE_LABELS} />
      </div>
    </OpsShell>
  );
}
