import { useEffect } from "react";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { ALL_PROPERTIES, usePropertyContext } from "@/hooks/use-property-context";
import { useHasDerived } from "@/hooks/use-capabilities";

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
function OwnerLayout() {
  const portfolio = useHasDerived("platform.portfolio");
  const { selectedPropertyId, setSelectedPropertyId, isLoading } = usePropertyContext();
  useEffect(() => {
    if (portfolio && !isLoading && selectedPropertyId !== undefined && selectedPropertyId !== ALL_PROPERTIES) {
      setSelectedPropertyId(ALL_PROPERTIES);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portfolio, isLoading, selectedPropertyId]);
  // Hold the portfolio pages until the switch has happened, so their first
  // queries can't go out (and be cached) under the old branch header.
  if (portfolio && selectedPropertyId !== undefined && selectedPropertyId !== ALL_PROPERTIES) return null;
  return <Outlet />;
}

export const Route = createFileRoute("/dashboard/owner")({
  component: OwnerLayout,
});
