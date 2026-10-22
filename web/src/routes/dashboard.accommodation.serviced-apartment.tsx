import { createFileRoute } from "@tanstack/react-router";
import { AccommodationWorkspace } from "@/components/accommodation/AccommodationWorkspace";

export const Route = createFileRoute("/dashboard/accommodation/serviced-apartment")({
  head: () => ({ meta: [{ title: "Serviced Apartment | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: () => <AccommodationWorkspace model="SERVICED_APARTMENT" />,
});
