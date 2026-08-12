import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Building2, Loader2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { listProperties, listRoomTypes, listRooms } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/owner/properties")({
  head: () => ({ meta: [{ title: "Properties — Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerPropertiesPage,
});

function OwnerPropertiesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const properties = useQuery({
    queryKey: ["properties"],
    queryFn: listProperties,
    enabled: isReady,
  });
  const roomTypes = useQuery({
    queryKey: ["room-types"],
    queryFn: () => listRoomTypes(),
    enabled: isReady,
  });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: isReady });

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

  const busy = properties.isLoading || roomTypes.isLoading || rooms.isLoading;

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={[]} navRole={user!.role}>
      <div className="flex items-center gap-3">
        <Building2 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Properties</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Every property in your portfolio, its room types and current inventory. Add or edit
        inventory from Operations → Properties.
      </p>

      {busy ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : byProperty.length === 0 ? (
        <p className="mt-8 text-sm text-subtle">No properties yet.</p>
      ) : (
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {byProperty.map(({ property, roomTypes: types, rooms: propertyRooms }) => (
            <Panel
              key={property.id}
              title={property.name}
              action={
                <span className="text-[10px] uppercase tracking-widest text-subtle">
                  {propertyRooms.length} rooms
                </span>
              }
            >
              {types.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No room types set up yet.</p>
              ) : (
                <ul className="divide-y divide-hairline">
                  {types.map((t) => {
                    const count = propertyRooms.filter((r) => r.roomTypeId === t.id).length;
                    return (
                      <li
                        key={t.id}
                        className="flex items-center justify-between px-6 py-3 text-sm"
                      >
                        <span>
                          {t.name} <span className="text-subtle">· {count} rooms</span>
                        </span>
                        <span className="font-semibold tabular-nums text-subtle">
                          {currency(Number(t.basePrice))}/night
                        </span>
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
