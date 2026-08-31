import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — matches dashboard.spa.tsx/dashboard.gym.tsx/
// dashboard.conference-events.tsx's exact precedent. Every
// dashboard.coffee-shop.*.tsx file nests under this route by filename
// convention alone. Was a leaf page itself (the EPIC 1 placeholder) before
// EPIC 6 Phase 1; now a layout, the same transformation every prior unit
// went through.
export const Route = createFileRoute("/dashboard/coffee-shop")({
  component: () => <Outlet />,
});
