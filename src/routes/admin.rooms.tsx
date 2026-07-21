import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { listProperties, listRooms } from "@/lib/api/tenants";
import type { Room, RoomStatus } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/rooms")({
  component: Rooms,
});

const tileStyle: Record<RoomStatus, string> = {
  OCCUPIED: "bg-emerald-soft text-emerald ring-emerald/30",
  READY: "bg-white/[0.03] text-muted-foreground ring-border",
  DIRTY: "bg-amber/10 text-amber ring-amber/30",
  CLEANING: "bg-amber/10 text-amber ring-amber/30",
  INSPECTION: "bg-gold-soft text-gold ring-gold/40",
  OUT_OF_SERVICE: "bg-danger/10 text-danger ring-danger/40",
  OUT_OF_ORDER: "bg-danger/10 text-danger ring-danger/40",
};

function Rooms() {
  const { selectedPropertyId } = usePropertyContext();
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties });
  const rooms = useQuery({
    queryKey: ["rooms", selectedPropertyId],
    queryFn: () => listRooms(selectedPropertyId),
  });

  const isLoading = properties.isLoading || rooms.isLoading;
  const all = rooms.data ?? [];

  const counts = {
    occupied: all.filter((r) => r.status === "OCCUPIED").length,
    ready: all.filter((r) => r.status === "READY").length,
    needsCleaning: all.filter((r) => (["DIRTY", "CLEANING", "INSPECTION"] as RoomStatus[]).includes(r.status)).length,
    ooo: all.filter((r) => r.status === "OUT_OF_SERVICE" || r.status === "OUT_OF_ORDER").length,
  };

  const byProperty = (properties.data ?? []).map((p) => ({
    property: p,
    rooms: all.filter((r) => r.propertyId === p.id),
  }));

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Inventory"
        title="Rooms"
        description="Live status across every room in your portfolio. Add new rooms and room types from the Property page."
      />

      {isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-4">
            {[
              { label: "Occupied", value: counts.occupied, tone: "text-emerald" },
              { label: "Ready", value: counts.ready, tone: "text-foreground" },
              { label: "Needs cleaning", value: counts.needsCleaning, tone: "text-amber" },
              { label: "Out of service", value: counts.ooo, tone: "text-danger" },
            ].map((s) => (
              <GlassPanel key={s.label} className="p-5">
                <div className="text-eyebrow">{s.label}</div>
                <div className={cn("mt-1 font-display text-3xl font-medium tabular-nums", s.tone)}>
                  {s.value}
                </div>
              </GlassPanel>
            ))}
          </div>

          <div className="mt-8 space-y-8">
            {byProperty.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No properties set up yet — head to the Property page to add your first one.
              </p>
            )}
            {byProperty.map(({ property, rooms: propertyRooms }) => (
              <GlassPanel key={property.id} className="p-6">
                <div className="mb-5 flex items-center justify-between">
                  <h2 className="font-display text-lg font-medium">{property.name}</h2>
                  <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
                    {propertyRooms.length} rooms
                  </span>
                </div>
                {propertyRooms.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No rooms added for this property yet.</p>
                ) : (
                  <div className="grid grid-cols-8 gap-2 md:grid-cols-16">
                    {propertyRooms.map((r: Room) => (
                      <div
                        key={r.id}
                        title={`${r.roomType?.name ?? ""} · ${r.status}`}
                        className={cn(
                          "aspect-square cursor-pointer rounded-md p-2 text-[10px] font-semibold ring-1 transition-all hover:scale-105",
                          tileStyle[r.status],
                        )}
                      >
                        {r.label}
                      </div>
                    ))}
                  </div>
                )}
              </GlassPanel>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
