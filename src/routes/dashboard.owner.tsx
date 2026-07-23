import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — see dashboard.tsx for why this needs to exist and be
// nothing but an Outlet: every dashboard.owner.*.tsx file (including
// dashboard.owner.index.tsx for the bare "/dashboard/owner" portfolio view)
// nests under this route by filename convention alone, and without this
// Outlet none of them could ever render.
export const Route = createFileRoute("/dashboard/owner")({
  component: () => <Outlet />,
});
