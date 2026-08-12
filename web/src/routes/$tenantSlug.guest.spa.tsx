import { createFileRoute, redirect } from "@tanstack/react-router";

// Spa is no longer its own page — it's a section within Facilities (see
// $tenantSlug.guest.facilities.tsx's type-grouped rendering). This route
// only still exists so an old bookmark or shared link to /guest/spa lands
// somewhere real instead of a 404.
export const Route = createFileRoute("/$tenantSlug/guest/spa")({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/$tenantSlug/guest/facilities",
      params: { tenantSlug: params.tenantSlug },
    });
  },
});
