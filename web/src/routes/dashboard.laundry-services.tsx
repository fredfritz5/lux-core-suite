import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — matches every prior unit's precedent. Deliberately
// named laundry-services, not laundry, to avoid colliding with the
// pre-existing dashboard.laundry.tsx (the old LaundryRequest system's own
// page). dashboard.laundry-services.index.tsx (dashboard), .categories.tsx,
// .services.tsx, and .settings.tsx all nest under this route by filename
// convention.
export const Route = createFileRoute("/dashboard/laundry-services")({
  component: () => <Outlet />,
});
