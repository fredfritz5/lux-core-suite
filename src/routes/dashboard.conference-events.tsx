import { createFileRoute } from "@tanstack/react-router";
import { CalendarRange, Loader2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { BusinessUnitPlaceholder } from "@/components/ops/BusinessUnitPlaceholder";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/conference-events")({
  head: () => ({ meta: [{ title: "Conference & Events — Admin" }, { name: "robots", content: "noindex" }] }),
  component: ConferenceEventsPage,
});

function ConferenceEventsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Property Admin · ${user!.email}`} items={useNavForRole(user!.role)}>
      <div className="flex items-center gap-3">
        <CalendarRange className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Conference & Events</h1>
      </div>
      <BusinessUnitPlaceholder
        icon={<CalendarRange className="h-6 w-6" />}
        name="Conference & Events"
        description="Venue booking, equipment, and event coordination."
      />
    </OpsShell>
  );
}
