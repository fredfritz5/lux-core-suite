import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — every real /dashboard page (dashboard.index.tsx for
// the bare "/dashboard" home, plus every dashboard.*.tsx sub-page, plus the
// nested dashboard.owner.* zone) is a *child* of this route under TanStack
// Router's file-naming convention, purely because they share the
// "dashboard." filename prefix. Each child already renders its
// own complete OpsShell page independently, so this parent needs nothing
// beyond the Outlet that lets those children actually mount — without it,
// the router still matches and updates the URL/title on navigation, but
// the child's content never appears (this was the "clicking does nothing"
// bug: title changed, page didn't).
export const Route = createFileRoute("/dashboard")({
  component: () => <Outlet />,
});
