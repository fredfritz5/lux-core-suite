import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — matches dashboard.restaurant.tsx's exact precedent.
// Every dashboard.spa.*.tsx file (dashboard.spa.index.tsx for the bare
// "/dashboard/spa" dashboard, plus treatments/treatment-categories/
// treatment-rooms/therapists/packages/settings) nests under this route by
// filename convention alone. Was a leaf page itself (the EPIC 1 placeholder)
// before EPIC 3 Phase 1; now a layout, the same transformation Restaurant
// went through in EPIC 2 Phase 1.
export const Route = createFileRoute("/dashboard/spa")({
  component: () => <Outlet />,
});
