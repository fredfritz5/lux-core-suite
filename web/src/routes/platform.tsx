import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

// Pure layout route — see dashboard.tsx for why this needs to exist and be
// nothing but an Outlet: platform.billing.tsx and platform.index.tsx (the
// bare "/platform" Tenants dashboard) both nest under this route by
// filename convention alone, and without this Outlet neither could ever
// render.
//
// Disabled (2026-07-30): the Super Admin console is being retired in favor
// of owners managing their own facilities directly — kept in the codebase
// rather than deleted, in case any specific piece of it (tenant
// suspension, say) needs to move somewhere else first. This beforeLoad is
// the entire "off switch": every route under /platform inherits it, so
// nothing further down needs its own guard.
export const Route = createFileRoute("/platform")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
  component: () => <Outlet />,
});
