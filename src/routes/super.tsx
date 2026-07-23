import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — see admin.tsx for why this needs to exist and be
// nothing but an Outlet: super.billing.tsx and super.index.tsx (the bare
// "/super" Tenants dashboard) both nest under this route by filename
// convention alone, and without this Outlet neither could ever render.
export const Route = createFileRoute("/super")({
  component: () => <Outlet />,
});
