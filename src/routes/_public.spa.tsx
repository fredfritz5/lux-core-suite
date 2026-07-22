import { createFileRoute } from "@tanstack/react-router";
import { FacilityTypePage } from "@/components/guest/facility-type-page";

export const Route = createFileRoute("/_public/spa")({
  head: () => ({ meta: [{ title: "Spa & Wellness" }] }),
  component: () => (
    <FacilityTypePage
      facilityType="SPA"
      eyebrow="Wellness"
      title="Spa & Wellness"
      gradient="linear-gradient(135deg, #2f6b4f 0%, #1c4433 100%)"
      fallbackDescription="A quiet space set aside for rest — treatments, sauna, and time away from the day."
    />
  ),
});
