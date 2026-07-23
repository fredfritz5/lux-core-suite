import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — see admin.tsx for why this needs to exist and be
// nothing but an Outlet: every owner.*.tsx file (including owner.index.tsx
// for the bare "/owner" dashboard) nests under this route by filename
// convention alone, and without this Outlet none of them could ever render.
export const Route = createFileRoute("/owner")({
  component: () => <Outlet />,
});
