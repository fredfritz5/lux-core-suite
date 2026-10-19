import { useMemo } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, Building2, Loader2, MapPin, Plus, RefreshCw } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { listProperties, listRoomTypes, listRooms } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import { landingForBranch } from "@/lib/post-auth-routing";

export const Route = createFileRoute("/dashboard/owner/properties")({
  head: () => ({ meta: [{ title: "Enter a Branch | Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerPropertiesPage,
});

function OwnerPropertiesPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const navigate = useNavigate();
  const { setSelectedPropertyId } = usePropertyContext();
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  // Room inventory is supplementary on this portfolio page. A restaurant-
  // only or not-yet-configured organization legitimately receives 403 from
  // Accommodation routes, but its physical branches must still render.
  const hasProperties = (properties.data?.length ?? 0) > 0;
  const roomTypes = useQuery({ queryKey: ["room-types"], queryFn: () => listRoomTypes(), enabled: isReady && hasProperties });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: isReady && hasProperties });

  const byProperty = useMemo(
    () =>
      (properties.data ?? []).map((p) => ({
        property: p,
        roomTypes: (roomTypes.data ?? []).filter((t) => t.propertyId === p.id),
        rooms: (rooms.data ?? []).filter((r) => r.propertyId === p.id),
      })),
    [properties.data, roomTypes.data, rooms.data],
  );

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const busy = properties.isLoading;

  const openBranch = async (propertyId: string) => {
    setSelectedPropertyId(propertyId);
    navigate({ to: await landingForBranch(propertyId) });
  };

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Building2 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Enter a Branch</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Choose a branch to enter its isolated workspace. Once inside, every operational page is scoped to that
        branch until you return to the portfolio.
      </p>

      {busy ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : properties.isError ? (
        <div role="alert" className="mt-8 border border-red-200 bg-red-50 p-5 text-sm text-red-800">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium">Your branches could not be loaded.</p>
              <p className="mt-1 text-xs text-red-700">Check the connection and try again.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void properties.refetch();
            }}
            className="mt-4 inline-flex items-center gap-2 border border-red-300 bg-white px-3 py-2 text-xs font-medium uppercase tracking-wide transition hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : byProperty.length === 0 ? (
        <div className="mt-8 border border-hairline bg-white p-6">
          <h2 className="font-sans text-lg font-semibold">Add your first branch</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-subtle">
            This organization does not have a branch yet. Create the physical location first, then activate the
            Business Units it operates.
          </p>
          <Link to="/dashboard/properties" className="btn-primary mt-5 inline-flex">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create a branch
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {byProperty.map(({ property, roomTypes: types, rooms: propertyRooms }) => (
            <Panel key={property.id} title={property.name} action={<span className="text-[10px] uppercase tracking-widest text-subtle">{propertyRooms.length} rooms</span>}>
              <div className="flex items-center gap-2 border-b border-hairline px-6 py-3 text-xs text-subtle">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{property.address || "Address not added"}</span>
              </div>
              {types.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No room types set up yet.</p>
              ) : (
                <ul className="divide-y divide-hairline">
                  {types.map((t) => {
                    const count = propertyRooms.filter((r) => r.roomTypeId === t.id).length;
                    return (
                      <li key={t.id} className="flex items-center justify-between px-6 py-3 text-sm">
                        <span>
                          {t.name} <span className="text-subtle">· {count} rooms</span>
                        </span>
                        <span className="font-semibold tabular-nums text-subtle">{currency(Number(t.basePrice))}/night</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="border-t border-hairline bg-stone/40 p-4">
                <button
                  type="button"
                  onClick={() => void openBranch(property.id)}
                  className="btn-primary flex w-full items-center justify-center gap-2"
                >
                  Enter {property.name}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <p className="mt-2 text-center text-[11px] text-subtle">
                  Open this branch's operations, staff, finance, and active Business Units.
                </p>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </OpsShell>
  );
}
