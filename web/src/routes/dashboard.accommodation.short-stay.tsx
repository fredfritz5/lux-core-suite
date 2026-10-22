import { createFileRoute } from "@tanstack/react-router";
import { AccommodationWorkspace } from "@/components/accommodation/AccommodationWorkspace";

export const Route = createFileRoute("/dashboard/accommodation/short-stay")({
  head: () => ({ meta: [{ title: "Short-Stay Rental | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: () => <AccommodationWorkspace model="SHORT_STAY_RENTAL" />,
});
