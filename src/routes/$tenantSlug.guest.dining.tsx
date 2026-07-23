import { createFileRoute } from "@tanstack/react-router";
import { FacilityTypePage } from "@/components/site/FacilityTypePage";
import dining from "@/assets/dining.jpg";

export const Route = createFileRoute("/$tenantSlug/guest/dining")({
  head: () => ({
    meta: [
      { title: "Dining — Hospitality Core" },
      { name: "description", content: "Dining at the property." },
      { property: "og:title", content: "Dining — Hospitality Core" },
    ],
  }),
  component: DiningPage,
});

function DiningPage() {
  return (
    <FacilityTypePage
      facilityType="RESTAURANT_TABLE"
      eyebrow="Restaurant"
      title="Dining."
      intro="A table set aside, whenever you'd like one."
      image={dining}
      fallbackDescription="Ingredients treated with care, served without hurry."
    />
  );
}
