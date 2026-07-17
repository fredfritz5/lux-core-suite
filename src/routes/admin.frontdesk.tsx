import { createFileRoute } from "@tanstack/react-router";
import { FrontDeskConsole } from "@/components/hospitality/front-desk-console";

export const Route = createFileRoute("/admin/frontdesk")({
  component: FrontDeskConsole,
});
