import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { AccessDenied } from "@/components/ops/AccessDenied";
import { useAuth } from "@/hooks/use-auth";
import { ALL_PROPERTIES, useOptionalPropertyContext } from "@/hooks/use-property-context";
import { useRouteAccess } from "@/hooks/use-capabilities";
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

  // A page whose Accommodation model is not switched on at this branch used
  // to bounce silently to the Overview. It now renders the same in-place
  // explanation as every other denial (AccessDenied), which names the model
  // and offers a way back, so the user always learns why the page isn't open.
  if (needsBranch) return <div className="grid min-h-screen place-items-center bg-background" aria-busy="true" aria-label="Opening your branch"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  if (access.state === "allowed") return <>{children}</>;
  if (access.state === "denied" || access.state === "error") return <AccessDenied access={access} />;
  return (
    <div className="grid min-h-screen place-items-center bg-background" aria-busy="true" aria-label="Checking access">
      <Loader2 className="h-6 w-6 animate-spin text-subtle" />
    </div>
  );
}
