import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { listProperties, listRoomTypes, listRooms } from "@/lib/api/tenants";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/owner/properties")({
  component: OwnerProperties,
});

function OwnerProperties() {
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties });
  const roomTypes = useQuery({ queryKey: ["room-types"], queryFn: () => listRoomTypes() });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms() });

  const isLoading = properties.isLoading || roomTypes.isLoading || rooms.isLoading;

  const byProperty = useMemo(
    () =>
      (properties.data ?? []).map((p) => ({
        property: p,
        roomTypes: (roomTypes.data ?? []).filter((t) => t.propertyId === p.id),
        rooms: (rooms.data ?? []).filter((r) => r.propertyId === p.id),
      })),
    [properties.data, roomTypes.data, rooms.data],
  );

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Overview"
        title="Properties"
        description="Every property in your portfolio, its room types and current inventory. Add or edit inventory from Operations → Property."
      />

      {isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : byProperty.length === 0 ? (
        <p className="text-sm text-muted-foreground">No properties yet.</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {byProperty.map(({ property, roomTypes: types, rooms: propertyRooms }) => (
            <GlassPanel key={property.id} className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-lg font-medium">{property.name}</h2>
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
                  {propertyRooms.length} rooms
                </span>
              </div>
              {types.length === 0 ? (
                <p className="text-sm text-muted-foreground">No room types set up yet.</p>
              ) : (
                <ul className="space-y-2">
                  {types.map((t) => {
                    const count = propertyRooms.filter((r) => r.roomTypeId === t.id).length;
                    return (
                      <li
                        key={t.id}
                        className="flex items-center justify-between rounded-md bg-white/[0.03] px-3 py-2 text-sm ring-1 ring-white/5"
                      >
                        <span>
                          {t.name} <span className="text-muted-foreground">· {count} rooms</span>
                        </span>
                        <span className="font-display tabular-nums text-muted-foreground">
                          {currency(t.basePrice)}/night
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </GlassPanel>
          ))}
        </div>
      )}
    </div>
  );
}
