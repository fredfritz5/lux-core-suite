import { createFileRoute } from "@tanstack/react-router";
import { AccommodationWorkspace } from "@/components/accommodation/AccommodationWorkspace";

export const Route = createFileRoute("/dashboard/accommodation")({
  head: () => ({ meta: [{ title: "Accommodation Overview | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: () => <AccommodationWorkspace />,
});
