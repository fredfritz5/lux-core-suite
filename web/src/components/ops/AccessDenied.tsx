import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, Lock, LogOut, RefreshCw } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { Button } from "@/components/ui/button";
import { useAuth, useLogout } from "@/hooks/use-auth";
import { useCapabilities, useLandingPath, CAPABILITIES_QUERY_KEY } from "@/hooks/use-capabilities";
import { useNavForRole } from "@/lib/role-nav";
import { resourceLabel } from "@/lib/api/permissions";
import { MODEL_LABEL } from "@/lib/accommodation-taxonomy";
import type { AccommodationOperatingModel } from "@/lib/api/types";
import type { RouteAccess } from "@/lib/capabilities/route-registry";

const UNIT_NAMES: Record<string, string> = {
  accommodation: "Accommodation",
  restaurant: "Restaurant",
  bar: "Bar & Lounge",
  coffee_shop: "Coffee Shop",
  spa: "Spa",
  gym: "Gym",
  conference_events: "Conference & Events",
  laundry_services: "Laundry Services",
  pool_recreation: "Pool & Recreation",
  transportation: "Transportation",
};

const DERIVED_EXPLANATIONS: Record<string, string> = {
  "platform.portfolio": "This is an organization-wide (all branches) view. Only the Owner's account has cross-branch scope.",
  "platform.ownerAdministration": "This page is reserved for the organization's Owner account.",
};

function describe(access: Extract<RouteAccess, { state: "denied" }> | { state: "error" }): { title: string; body: string; detail?: string } {
  if (access.state === "error") {
    return {
      title: "We couldn't confirm your access",
      body: "Your permissions could not be loaded, so nothing on this page has been opened. Check your connection and try again.",
    };
  }
  switch (access.reason) {
    case "unregistered":
      return { title: "Page unavailable", body: "This page isn't part of your workspace." };
    case "permission": {
      const derived = access.missing.find((m) => DERIVED_EXPLANATIONS[m]);
      return {
        title: `You don't have access to ${access.rule.label}`,
        body: derived
          ? DERIVED_EXPLANATIONS[derived]
          : "Your role hasn't been granted the permission this page needs. If you need it for your work, ask the Owner to grant it in Staff & Permissions.",
        detail: derived ? undefined : `Needs: ${access.missing.map(resourceLabel).join(" or ")}`,
      };
    }
    case "select-branch":
      return {
        title: "Select a branch to open this page",
        body: `${access.units.map((u) => UNIT_NAMES[u] ?? u).join(" / ")} is installed per branch. You are viewing all properties — choose a branch with the switcher above.`,
      };
    case "business-unit":
      return {
        title: `${access.units.map((u) => UNIT_NAMES[u] ?? u).join(" / ")} isn't available here`,
        body: "This business unit isn't installed and active for the current branch, or isn't included in your organization's subscription.",
      };
    case "operating-model": {
      const model = MODEL_LABEL[access.model as AccommodationOperatingModel] ?? access.rule.label;
      return {
        title: `${access.rule.label} is not switched on at this branch`,
        body: `This branch isn't set up to run ${model}, so this page is closed. Open the Accommodation Overview to see which models are on, or ask the Owner to switch ${model} on for this branch.`,
      };
    }
  }
}

// WP-8A2 — the clear access-denied state shown for direct navigation to a
// page the user can't use (or when authority can't be loaded). It never
// redirects on its own, so there is no route-to-route bounce: it offers the
// user's own workspace (capability-based landing) and sign-out instead.
// Rendered inside the normal shell so the sidebar (already filtered to what
// the user CAN open) stays available.
export function AccessDenied({ access }: { access: Extract<RouteAccess, { state: "denied" }> | { state: "error" } }) {
  const { data: auth } = useAuth();
  const snapshot = useCapabilities();
  const navItems = useNavForRole();
  const landing = useLandingPath();
  const logout = useLogout();
  const queryClient = useQueryClient();
  const text = describe(access);
  const currentPath = access.state === "denied" && access.rule ? access.rule.path : undefined;

  return (
    <OpsShell brand="Hospitality" role={`${snapshot.roleName ?? "Staff"} · ${auth?.user.email ?? ""}`} items={navItems} propertySwitcher>
      <div className="mx-auto max-w-xl py-10">
        <Panel title="Access">
          <div className="p-6" role="alert" aria-live="polite">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-warning-bg text-warning">
              {access.state === "denied" && access.reason === "select-branch" ? <Building2 className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </span>
            <h1 className="mt-4 font-sans text-xl font-semibold tracking-tight">{text.title}</h1>
            <p className="mt-2 text-sm leading-6 text-subtle">{text.body}</p>
            {text.detail && <p className="mt-3 rounded-md border border-hairline bg-stone/45 px-3 py-2 text-xs text-subtle">{text.detail}</p>}
            <div className="mt-6 flex flex-wrap gap-2">
              {access.state === "error" ? (
                <Button onClick={() => queryClient.invalidateQueries({ queryKey: CAPABILITIES_QUERY_KEY })}>
                  <RefreshCw className="h-4 w-4" /> Try again
                </Button>
              ) : access.reason === "operating-model" ? (
                <Button asChild>
                  <Link to="/dashboard/accommodation">Open Accommodation Overview</Link>
                </Button>
              ) : (
                landing &&
                landing !== currentPath && (
                  <Button asChild>
                    <Link to={landing}>Go to my workspace</Link>
                  </Button>
                )
              )}
              <Button variant="outline" onClick={() => logout.mutate()} disabled={logout.isPending}>
                <LogOut className="h-4 w-4" /> Sign out
              </Button>
            </div>
          </div>
        </Panel>
      </div>
    </OpsShell>
  );
}
