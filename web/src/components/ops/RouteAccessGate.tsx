import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { AccessDenied } from "@/components/ops/AccessDenied";
import { useAuth } from "@/hooks/use-auth";
import { useRouteAccess } from "@/hooks/use-capabilities";
import { ApiError } from "@/lib/api/client";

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
  const modelDisabled = access.state === "denied" && access.reason === "operating-model";

  useEffect(() => {
    if (sessionGone) navigate({ to: "/dashboard-login" });
  }, [sessionGone, navigate]);

  useEffect(() => {
    if (modelDisabled) navigate({ to: "/dashboard/accommodation" });
  }, [modelDisabled, navigate]);

  if (access.state === "allowed") return <>{children}</>;
  if (modelDisabled) return <div className="grid min-h-screen place-items-center bg-background" aria-busy="true" aria-label="Returning to Accommodation Overview"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  if (access.state === "denied" || access.state === "error") return <AccessDenied access={access} />;
  return (
    <div className="grid min-h-screen place-items-center bg-background" aria-busy="true" aria-label="Checking access">
      <Loader2 className="h-6 w-6 animate-spin text-subtle" />
    </div>
  );
}
