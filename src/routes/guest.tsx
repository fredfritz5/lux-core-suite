import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — see admin.tsx for why this needs to exist and be
// nothing but an Outlet: guest.login.tsx, guest.register.tsx, and
// guest.index.tsx (the bare "/guest" dashboard) all nest under this route
// by filename convention alone, and without this Outlet none of them could
// ever render.
export const Route = createFileRoute("/guest")({
  component: () => <Outlet />,
});
