import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Building2, ChevronRight, Loader2, MapPin } from "lucide-react";
import { useRequireAuth } from "@/hooks/use-auth";
import { landingForBranch } from "@/lib/post-auth-routing";
import { usePropertyContext } from "@/hooks/use-property-context";
import { listProperties } from "@/lib/api/tenants";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import type { Property } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/branches")({
  head: () => ({ meta: [{ title: "My Branches | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: BranchesPage,
});

// The landing screen for any organization with more than one branch
// (Phase D2.5 §12) — a single-branch organization never reaches this page
// at all, per routeAfterAuth's routing rule. Opening a branch establishes
// Property Context the same way the in-dashboard PropertySwitcher does
// (setSelectedPropertyId), then hands off to that role's normal home —
// no separate "branch dashboard" concept, just the existing dashboard
// scoped to the branch just chosen.
function BranchesPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navigate = useNavigate();
  const { setSelectedPropertyId } = usePropertyContext();

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const rows = properties.data ?? [];

  const openBranch = async (property: Property) => {
    setSelectedPropertyId(property.id);
    // WP-8A2 — capability-based landing for the branch just chosen.
    navigate({ to: await landingForBranch(property.id) });
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-6 py-16">
        <div className="flex items-center gap-3">
          <Building2 className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">My Branches</h1>
        </div>
        <p className="mt-2 text-sm text-subtle">Choose which branch you want to work in.</p>

        {properties.isLoading ? (
          <div className="mt-16 grid h-32 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : (
          <div className="mt-8 grid gap-3">
            {rows.map((property) => (
              <BranchCard key={property.id} property={property} onOpen={() => openBranch(property)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function BranchCard({ property, onOpen }: { property: Property; onOpen: () => void }) {
  const units = useQuery({
    queryKey: ["my-business-units", property.id],
    queryFn: () => getMyBusinessUnits(property.id),
  });

  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center justify-between gap-4 border border-hairline bg-card p-5 text-left transition hover:border-primary hover:bg-primary/5"
    >
      <div className="min-w-0">
        <div className="font-sans text-lg font-medium">{property.name}</div>
        {property.address && (
          <div className="mt-1 flex items-center gap-1.5 text-xs text-subtle">
            <MapPin className="h-3 w-3 shrink-0" /> {property.address}
          </div>
        )}
        <div className="mt-2 text-xs text-subtle">
          {units.isLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (units.data ?? []).length === 0 ? (
            "No Business Units active here yet"
          ) : (
            (units.data ?? []).map((u) => u.name).join(" · ")
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 text-sm font-medium text-primary">
        Open Branch <ChevronRight className="h-4 w-4" />
      </div>
    </button>
  );
}
