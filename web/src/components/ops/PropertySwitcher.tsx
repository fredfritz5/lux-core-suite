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

  if (isLoading || (!isOwner && properties.length <= 1)) return null;

  const isOwnerPortfolio = path.startsWith("/dashboard/owner");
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
