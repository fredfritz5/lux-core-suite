import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — matches dashboard.owner.tsx's exact precedent. Every
// dashboard.restaurant.*.tsx file (dashboard.restaurant.index.tsx for the
// bare "/dashboard/restaurant" dashboard, plus tables/dining-areas/menu/
// menu-categories/settings) nests under this route by filename convention
// alone. Was a leaf page itself (a placeholder) before EPIC 2 Phase 1; now
// a layout, same as every other Business Unit with more than one page.
export const Route = createFileRoute("/dashboard/restaurant")({
  component: () => <Outlet />,
});
