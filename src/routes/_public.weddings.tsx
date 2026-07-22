import { createFileRoute } from "@tanstack/react-router";
import { FacilityTypePage } from "@/components/guest/facility-type-page";

export const Route = createFileRoute("/_public/weddings")({
  head: () => ({ meta: [{ title: "Weddings & Events" }] }),
  component: () => (
    <FacilityTypePage
      facilityType="EVENT_SPACE"
      eyebrow="Celebrations"
      title="Weddings & Events"
      gradient="linear-gradient(135deg, #7a5c3e 0%, #3f2f1e 100%)"
      fallbackDescription="A real space for a real occasion — weddings, conferences, and gatherings that call for somewhere considered."
    />
  ),
});
