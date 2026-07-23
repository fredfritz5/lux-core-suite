import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — see dashboard.tsx for why this needs to exist and be
// nothing but an Outlet: platform.billing.tsx and platform.index.tsx (the
// bare "/platform" Tenants dashboard) both nest under this route by
// filename convention alone, and without this Outlet neither could ever
// render.
export const Route = createFileRoute("/platform")({
  component: () => <Outlet />,
});
