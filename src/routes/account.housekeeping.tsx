import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Sparkles } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { GuestServiceRequestSection } from "@/components/guest-portal/GuestServiceRequestSection";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";

const TYPES = [
  { value: "EXTRA_TOWELS", label: "Extra towels" },
  { value: "EXTRA_PILLOWS", label: "Extra pillows" },
  { value: "WATER", label: "Bottled water" },
  { value: "CLEANING", label: "Room cleaning" },
  { value: "DO_NOT_DISTURB", label: "Do not disturb" },
  { value: "MAKE_UP_ROOM", label: "Make up my room" },
  { value: "BABY_COT", label: "Baby cot" },
  { value: "MAINTENANCE", label: "Maintenance issue" },
];

export const Route = createFileRoute("/account/housekeeping")({
  head: () => ({
    meta: [
      { title: "Housekeeping — Guest Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: HousekeepingPage,
});

function HousekeepingPage() {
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
          <Sparkles className="h-5 w-5 text-primary" />
          <div className="eyebrow">Housekeeping</div>
        </div>
        <h1 className="display-lg mt-3">Anything you need in the room.</h1>
        <div className="mt-12">
          <GuestServiceRequestSection category="HOUSEKEEPING" typeOptions={TYPES} />
        </div>
      </div>
    </SiteShell>
  );
}
