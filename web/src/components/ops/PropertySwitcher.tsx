import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { ArrowLeft, Building2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ALL_PROPERTIES, usePropertyContext } from "@/hooks/use-property-context";
import { useHasDerived } from "@/hooks/use-capabilities";
import { landingForBranch } from "@/lib/post-auth-routing";

// The one place a staff member actually changes which property's data
// they're looking at — every page's queries already filter by
// usePropertyContext().filterPropertyId, but until this existed there was
// no UI at all to move that selection away from whichever property
// happened to load first. Renders nothing for a single-property tenant,
// since there's nothing to switch between.
export function PropertySwitcher() {
  const { properties, selectedPropertyId, setSelectedPropertyId, isLoading } = usePropertyContext();
  // WP-8A2 — "Portfolio overview" (All properties) is the backend's
  // UNRESTRICTED branch scope; read from the server-reported capability,
  // not the role name.
  const isOwner = useHasDerived("platform.portfolio");
  const navigate = useNavigate();
  const path = useRouterState({ select: (state) => state.location.pathname });

  if (isLoading) return null;

  // UX-4 — a staff member tied to one property has nothing to switch, but should still see which property
  // they are working in, on a phone as much as on a desktop. Read-only: no dropdown, no link.
  if (!isOwner && properties.length === 1) {
    return (
      <span className="inline-flex h-9 max-w-[14rem] items-center gap-1.5 rounded-md border border-hairline bg-card px-3 text-xs" title={properties[0].name}>
        <Building2 className="h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden="true" />
        <span className="truncate">{properties[0].name}</span>
      </span>
    );
  }
  if (!isOwner && properties.length === 0) return null;

  const isOwnerPortfolio = path.startsWith("/dashboard/owner");

  // UX-1 — a business with exactly one property has nothing to choose
  // between, so no dropdown: on a branch page show the property's name and a
  // way back to the business view; on a portfolio page show nothing (the page
  // itself offers the one-click way into the branch).
  if (isOwner && properties.length === 1) {
    // Portfolio pages and organization-level pages (selection is "All
    // properties") have no branch to name.
    if (isOwnerPortfolio || selectedPropertyId === ALL_PROPERTIES) return null;
    return (
      <div className="flex items-center gap-2">
        {/* No onClick selection change here: the Owner layout returns the
            selection to portfolio scope when this navigation lands, and
            changing it first would be undone by the single-property
            auto-select in RouteAccessGate. */}
        <Link
          to="/dashboard/owner"
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-hairline bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Portfolio
        </Link>
        <span className="inline-flex h-9 max-w-[12rem] items-center gap-1.5 rounded-md border border-hairline bg-card px-3 text-xs">
          <Building2 className="h-3.5 w-3.5 shrink-0 text-subtle" />
          <span className="truncate">{properties[0].name}</span>
        </span>
      </div>
    );
  }
  const changeProperty = async (id: string) => {
    setSelectedPropertyId(id);
    if (isOwner && id === ALL_PROPERTIES && !isOwnerPortfolio) {
      navigate({ to: "/dashboard/owner" });
    } else if (isOwner && id !== ALL_PROPERTIES && isOwnerPortfolio) {
      navigate({ to: await landingForBranch(id) });
    }
  };

  return (
    <div className="flex items-center gap-2">
      {isOwner && !isOwnerPortfolio && (
        <Link
          to="/dashboard/owner"
          onClick={() => setSelectedPropertyId(ALL_PROPERTIES)}
          className="hidden h-9 items-center gap-1.5 rounded-md border border-hairline bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-primary-soft lg:flex"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Portfolio
        </Link>
      )}
      <Select value={isOwnerPortfolio ? ALL_PROPERTIES : (selectedPropertyId ?? ALL_PROPERTIES)} onValueChange={(id) => void changeProperty(id)}>
        <SelectTrigger className="w-48 text-xs">
          <Building2 className="h-3.5 w-3.5 text-subtle" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {isOwner && <SelectItem value={ALL_PROPERTIES}>Portfolio overview</SelectItem>}
          {properties.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
