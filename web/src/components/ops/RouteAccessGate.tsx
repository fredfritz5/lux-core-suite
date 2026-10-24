import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { AccessDenied } from "@/components/ops/AccessDenied";
import { useAuth } from "@/hooks/use-auth";
import { ALL_PROPERTIES, useOptionalPropertyContext } from "@/hooks/use-property-context";
import { useAccessContext, useLandingPath, useRouteAccess } from "@/hooks/use-capabilities";
import { ApiError } from "@/lib/api/client";

const BRANCH_MANAGEMENT_PATHS: ReadonlySet<string> = new Set(["/dashboard/manage", "/dashboard/property"]);

// WP-8A2 — wraps every /dashboard page (dashboard.tsx). Looks the current
// path up in the central route registry and only mounts the page when the
// signed-in user's capabilities allow it, so a denied page never mounts,
// never fetches, and never flashes data. Denial renders a clear state in
// place (no redirect, no loop); only a missing session redirects, to the
// login screen. UX only: the backend enforces every one of these rules
// independently on every API call.
export function RouteAccessGate({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const auth = useAuth();
  const access = useRouteAccess(pathname);
  const navigate = useNavigate();

  const sessionGone = (auth.isError && auth.error instanceof ApiError && auth.error.status === 401) || access.state === "unauthenticated";

  useEffect(() => {
    if (sessionGone) navigate({ to: "/dashboard-login" });
  }, [sessionGone, navigate]);

  // UX-1 — a branch-scoped page (one that belongs to a Business Unit, or the
  // branch management pages) opened while the Owner is in the portfolio view
  // would show its own "select a branch" prompt. When the business has
  // exactly one property there is nothing to choose, so select it and let the
  // page open (typed URL, refresh and bookmarks then work without a detour).
  // Organization-level pages (Subscription, Settings, Owner portfolio) have no
  // Business Unit and keep their organization context.
  const property = useOptionalPropertyContext();
  const onlyProperty = property && !property.isLoading && property.properties.length === 1 ? property.properties[0] : undefined;
  const branchScoped =
    (access.state === "denied" && access.reason === "select-branch") ||
    (access.state === "allowed" && ((access.rule.businessUnits?.length ?? 0) > 0 || BRANCH_MANAGEMENT_PATHS.has(access.rule.path)));
  const needsBranch = Boolean(onlyProperty) && property!.selectedPropertyId === ALL_PROPERTIES && branchScoped;
  useEffect(() => {
    if (needsBranch && onlyProperty) property!.setSelectedPropertyId(onlyProperty.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsBranch, onlyProperty?.id]);

  // /dashboard is the Operations Dashboard, which needs the reports capability. Roles such as Front
  // Desk and Housekeeping legitimately lack it, and a typed URL or bookmark used to dead-end on an
  // access-denied page. For this one route, send them to the workspace their role does have (the same
  // landing sign-in uses). The landing is always an allowed page or the restricted-access screen, so
  // this cannot loop; every other denied page still explains itself in place.
  //
  // The landing must not be computed while the branch's Accommodation models are still loading:
  // hotel-only workspaces (Front Desk, Reservations) evaluate as "loading", look unavailable, and
  // the landing would fall through to an unrelated page. So wait until the models have settled.
  const landing = useLandingPath();
  const accessContext = useAccessContext();
  const modelsSettled = !accessContext.propertySelected || accessContext.activeAccommodationModels !== null || Boolean(accessContext.accommodationModelsError);
  const isDashboardHome = pathname === "/dashboard" || pathname === "/dashboard/";
  const toWorkspace = isDashboardHome && modelsSettled && access.state === "denied" && access.reason === "permission" && landing !== null && landing !== "/dashboard" && landing !== "/dashboard/";
  useEffect(() => {
    if (toWorkspace && landing) navigate({ to: landing, replace: true });
  }, [toWorkspace, landing, navigate]);

  // A page whose Accommodation model is not switched on at this branch used
  // to bounce silently to the Overview. It now renders the same in-place
  // explanation as every other denial (AccessDenied), which names the model
  // and offers a way back, so the user always learns why the page isn't open.
  if (toWorkspace) return <div className="grid min-h-screen place-items-center bg-background" aria-busy="true" aria-label="Opening your workspace"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  if (needsBranch) return <div className="grid min-h-screen place-items-center bg-background" aria-busy="true" aria-label="Opening your branch"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  if (access.state === "allowed") return <>{children}</>;
  if (access.state === "denied" || access.state === "error") return <AccessDenied access={access} />;
  return (
    <div className="grid min-h-screen place-items-center bg-background" aria-busy="true" aria-label="Checking access">
      <Loader2 className="h-6 w-6 animate-spin text-subtle" />
    </div>
  );
}
