import { createFileRoute } from "@tanstack/react-router";
import { AccommodationWorkspace } from "@/components/accommodation/AccommodationWorkspace";

export const Route = createFileRoute("/dashboard/accommodation/residential")({
  head: () => ({ meta: [{ title: "Residential Rental | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: () => <AccommodationWorkspace model="RESIDENTIAL_RENTAL" />,
});
