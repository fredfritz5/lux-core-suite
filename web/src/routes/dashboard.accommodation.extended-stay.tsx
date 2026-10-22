import { createFileRoute } from "@tanstack/react-router";
import { AccommodationWorkspace } from "@/components/accommodation/AccommodationWorkspace";

export const Route = createFileRoute("/dashboard/accommodation/extended-stay")({
  head: () => ({ meta: [{ title: "Extended Stay | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: () => <AccommodationWorkspace model="EXTENDED_STAY" />,
});
