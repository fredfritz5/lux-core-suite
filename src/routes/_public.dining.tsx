import { createFileRoute } from "@tanstack/react-router";
import { FacilityTypePage } from "@/components/guest/facility-type-page";

export const Route = createFileRoute("/_public/dining")({
  head: () => ({ meta: [{ title: "Dining" }] }),
  component: () => (
    <FacilityTypePage
      facilityType="RESTAURANT_TABLE"
      eyebrow="Table"
      title="Dining"
      gradient="linear-gradient(135deg, #6b3f2f 0%, #2e1a12 100%)"
      fallbackDescription="A table set aside, whenever you'd like one."
    />
  ),
});
