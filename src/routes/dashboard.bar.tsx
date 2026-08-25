import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — matches every prior unit's precedent, but this is
// the first one written directly as a layout from the start, since there
// was no leaf placeholder to convert (Bar & Lounge had no placeholder at
// all before EPIC 7 Phase 1). dashboard.bar.index.tsx (dashboard),
// .areas.tsx, .seating.tsx, .drink-categories.tsx, .drinks.tsx, and
// .settings.tsx all nest under this route by filename convention.
export const Route = createFileRoute("/dashboard/bar")({
  component: () => <Outlet />,
});
