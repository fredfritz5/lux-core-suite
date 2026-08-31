import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — matches dashboard.spa.tsx/dashboard.gym.tsx's exact
// precedent. dashboard.conference-events.index.tsx (dashboard),
// .venues.tsx, and .settings.tsx nest under this route by filename
// convention alone. Was a leaf page itself (the EPIC 1 placeholder) before
// EPIC 5 Phase 1; now a layout, the same transformation every prior unit
// went through.
export const Route = createFileRoute("/dashboard/conference-events")({
  component: () => <Outlet />,
});
