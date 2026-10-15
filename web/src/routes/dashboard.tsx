import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PropertyProvider } from "@/hooks/use-property-context";
import { RouteAccessGate } from "@/components/ops/RouteAccessGate";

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
//
// PropertyProvider wraps the whole tree here (Phase C) rather than each
// page mounting its own — this is what makes the Current Property Context
// genuinely global: every dashboard.*.tsx page (and useNavForRole, called
// from within OpsShell on every one of them) can call usePropertyContext()
// without needing to know whether its particular route remembered to wrap
// itself. dashboard.properties.tsx dropped its own now-redundant local
// wrap for this same provider.
//
// WP-8A2 — RouteAccessGate sits inside the provider (it needs the current
// branch to know which business units are active) and decides, from the
// central route registry and the user's capabilities, whether the child
// page mounts at all or a clear access-denied state renders instead.
export const Route = createFileRoute("/dashboard")({
  component: () => (
    <PropertyProvider>
      <RouteAccessGate>
        <Outlet />
      </RouteAccessGate>
    </PropertyProvider>
  ),
});
