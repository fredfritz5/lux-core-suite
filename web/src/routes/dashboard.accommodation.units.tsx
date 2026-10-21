import { createFileRoute } from "@tanstack/react-router";
import { RoomsPage } from "./dashboard.rooms";

// Canonical name for the shared physical Accommodation inventory. The
// backward-compatible /dashboard/rooms route renders the same component.
export const Route = createFileRoute("/dashboard/accommodation/units")({
  head: () => ({ meta: [{ title: "Accommodation Units | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: RoomsPage,
});
