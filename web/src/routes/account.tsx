import { createFileRoute, Outlet } from "@tanstack/react-router";

// Pure layout route — see dashboard.tsx for why this needs to exist and be
// nothing but an Outlet: account.login.tsx, account.register.tsx, and
// account.index.tsx (the bare "/account" dashboard) all nest under this
// route by filename convention alone, and without this Outlet none of them
// could ever render.
export const Route = createFileRoute("/account")({
  component: () => <Outlet />,
});
