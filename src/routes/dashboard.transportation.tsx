import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — matches every prior unit's precedent. No
// pre-existing placeholder to convert (same from-scratch situation as
// Bar & Lounge, Laundry Services, and Pool & Recreation).
// dashboard.transportation.index.tsx (dashboard), .vehicles.tsx,
// .drivers.tsx, .service-categories.tsx, .services.tsx, .locations.tsx,
// and .settings.tsx all nest under this route by filename convention.
export const Route = createFileRoute("/dashboard/transportation")({
  component: () => <Outlet />,
});
