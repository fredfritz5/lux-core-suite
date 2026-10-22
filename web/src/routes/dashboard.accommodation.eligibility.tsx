import { createFileRoute } from "@tanstack/react-router";
import { RoomsPage } from "./dashboard.rooms";

export const Route = createFileRoute("/dashboard/accommodation/eligibility")({
  head: () => ({ meta: [{ title: "Model Eligibility | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: () => <RoomsPage section="eligibility" />,
});
