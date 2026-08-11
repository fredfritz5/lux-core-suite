import { createFileRoute } from "@tanstack/react-router";
import { ConciergeBell, Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { GuestServiceRequestSection } from "@/components/guest-portal/GuestServiceRequestSection";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";

const TYPES = [
  { value: "TAXI", label: "Taxi" },
  { value: "AIRPORT_TRANSFER", label: "Airport transfer" },
  { value: "TOURS", label: "Tours & excursions" },
  { value: "WAKE_UP_CALL", label: "Wake-up call" },
  { value: "RESTAURANT_RECOMMENDATION", label: "Restaurant recommendation" },
];

export const Route = createFileRoute("/account/concierge")({
  head: () => ({
    meta: [
      { title: "Concierge — Guest Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ConciergePage,
});

function ConciergePage() {
  const { isLoading, isReady } = useRequireGuestAuth();

  if (isLoading || !isReady) {
    return (
      <SiteShell portal>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  return (
    <SiteShell portal>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <ConciergeBell className="h-5 w-5 text-primary" />
          <div className="eyebrow">Concierge</div>
        </div>
        <h1 className="display-lg mt-3">Anything beyond the room.</h1>
        <div className="mt-12">
          <GuestServiceRequestSection category="CONCIERGE" typeOptions={TYPES} />
        </div>
      </div>
    </SiteShell>
  );
}
