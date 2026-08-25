import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — matches every prior unit's precedent. No
// pre-existing placeholder to convert (same from-scratch situation as
// Bar & Lounge, EPIC 7). dashboard.pool-recreation.index.tsx (dashboard),
// .areas.tsx, .activity-categories.tsx, .activities.tsx,
// .instructors.tsx, .rentals.tsx, and .settings.tsx all nest under this
// route by filename convention.
export const Route = createFileRoute("/dashboard/pool-recreation")({
  component: () => <Outlet />,
});
