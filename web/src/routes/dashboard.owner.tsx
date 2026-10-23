import { useEffect, useState } from "react";
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { ALL_PROPERTIES, usePropertyContext } from "@/hooks/use-property-context";
import { useHasDerived } from "@/hooks/use-capabilities";
import { landingForBranch } from "@/lib/post-auth-routing";

// Pure layout route — see dashboard.tsx for why this needs to exist and be
// nothing but an Outlet: every dashboard.owner.*.tsx file (including
// dashboard.owner.index.tsx for the bare "/dashboard/owner" portfolio view)
// nests under this route by filename convention alone, and without this
// Outlet none of them could ever render.
//
// P1 — the Portfolio is organization-wide by definition, and the property
// switcher already DISPLAYS "Portfolio overview" on every /dashboard/owner
// page. Make the data scope match what is displayed: when an Owner opens a
// portfolio page while a branch is still stored (typed URL, browser back),
// the stored selection returns to "All properties", so no portfolio query
// is silently sent with that branch's x-property-id. Only users with the
// server-reported portfolio capability are affected; for anyone else the
// route gate denies these pages before they render.
//
// UX-1 — the reset above must only run ON ARRIVAL. It used to re-run on every
// selection change, so when the Owner pressed "Enter <branch>" (which selects
// the branch and then awaits the branch landing before navigating) this layout
// was still mounted and immediately reset the selection back to "All
// properties". The branch screen then opened in portfolio scope with the
// header still reading "Portfolio overview". Now the arrival reset happens
// once; a LATER change to a real branch means the Owner chose that branch
// (Enter button or the header switcher), so the layout opens its workspace.
function OwnerLayout() {
  const portfolio = useHasDerived("platform.portfolio");
  const { selectedPropertyId, setSelectedPropertyId, isLoading } = usePropertyContext();
  const navigate = useNavigate();
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!portfolio || isLoading || selectedPropertyId === undefined) return;
    if (!settled) {
      if (selectedPropertyId !== ALL_PROPERTIES) setSelectedPropertyId(ALL_PROPERTIES);
      setSettled(true);
      return;
    }
    if (selectedPropertyId !== ALL_PROPERTIES) {
      void landingForBranch(selectedPropertyId).then((to) => navigate({ to }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portfolio, isLoading, selectedPropertyId, settled]);
  // Hold the portfolio pages until the arrival switch has happened, so their
  // first queries can't go out (and be cached) under the old branch header.
  if (portfolio && !settled && selectedPropertyId !== undefined && selectedPropertyId !== ALL_PROPERTIES) return null;
  return <Outlet />;
}

export const Route = createFileRoute("/dashboard/owner")({
  component: OwnerLayout,
});
