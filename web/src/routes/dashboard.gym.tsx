import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — matches dashboard.spa.tsx's exact precedent. Every
// dashboard.gym.*.tsx file (dashboard.gym.index.tsx for the bare
// "/dashboard/gym" dashboard, plus membership-plans/members/trainers/
// fitness-areas/equipment/settings) nests under this route by filename
// convention alone. Was a leaf page itself (the EPIC 1 placeholder) before
// EPIC 4 Phase 1; now a layout, the same transformation Restaurant and Spa
// went through.
export const Route = createFileRoute("/dashboard/gym")({
  component: () => <Outlet />,
});
