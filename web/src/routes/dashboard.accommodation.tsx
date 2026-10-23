import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route. Every dashboard.accommodation.*.tsx file (units,
// unit-types, buildings, eligibility, rates, the model workspaces, ...) nests
// under this route by filename convention alone, and a child route can only
// mount where its parent renders an Outlet. This file used to render the
// Accommodation Overview itself, so all of those children silently showed the
// Overview under their own page title. The Overview now lives on the index
// route (dashboard.accommodation.index.tsx), exactly as dashboard.owner.tsx
// and dashboard.owner.index.tsx are split.
export const Route = createFileRoute("/dashboard/accommodation")({
  component: Outlet,
});
