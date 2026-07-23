import { createFileRoute, Outlet } from "@tanstack/react-router";
import { setPreviewTenantSlug } from "@/lib/api/client";

// Pure layout route — every $tenantSlug.guest.*.tsx file (index/rooms/book/
// checkout/confirmation/contact/dining/experiences/facilities/faq/gallery/
// policies/spa) nests under this route by filename convention alone.
// Without this Outlet none of them would ever render — see dashboard.tsx's
// comment (and the 2026-07-23 routing-bug writeup in progress_razzo.html)
// for the exact failure mode this avoids.
//
// beforeLoad runs before this route's component (and therefore before any
// child page's own data-fetching) on both the initial server-rendered load
// and every client-side navigation, so it's the one place that reliably
// captures "/serena-hotel/guest/..." → tenant slug "serena-hotel" before a
// single API call fires for it.
export const Route = createFileRoute("/$tenantSlug/guest")({
  beforeLoad: ({ params }) => {
    setPreviewTenantSlug(params.tenantSlug);
  },
  component: () => <Outlet />,
});
