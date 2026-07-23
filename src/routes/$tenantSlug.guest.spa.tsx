import { createFileRoute } from "@tanstack/react-router";
import { FacilityTypePage } from "@/components/site/FacilityTypePage";
import spa from "@/assets/spa.jpg";

export const Route = createFileRoute("/$tenantSlug/guest/spa")({
  head: () => ({
    meta: [
      { title: "The Spa — Hospitality Core" },
      { name: "description", content: "A quiet space set aside for rest." },
      { property: "og:title", content: "The Spa — Hospitality Core" },
    ],
  }),
  component: SpaPage,
});

function SpaPage() {
  return (
    <FacilityTypePage
      facilityType="SPA"
      eyebrow="Wellness"
      title="A house of stillness."
      intro="A quiet space set aside for rest — treatments, sauna, and time away from the day."
      image={spa}
      fallbackDescription="Slow rituals, unhurried service."
    />
  );
}
