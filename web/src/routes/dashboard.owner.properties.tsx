import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Building2, Loader2, Plus, RefreshCw } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { listProperties, listRoomTypes, listRooms } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/owner/properties")({
  head: () => ({ meta: [{ title: "Branches | Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerPropertiesPage,
});

function OwnerPropertiesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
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

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Building2 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Branches</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Every branch in your portfolio, its room types and current inventory. Add or edit inventory from
        Operations → Branches.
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
            </Panel>
          ))}
        </div>
      )}
    </OpsShell>
  );
}
