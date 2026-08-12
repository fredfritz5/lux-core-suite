import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BedDouble, Loader2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import { listRooms } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import type { RoomStatus } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/rooms")({
  head: () => ({ meta: [{ title: "Rooms — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <PropertyProvider>
      <RoomsPage />
    </PropertyProvider>
  ),
});

const TILE: Record<RoomStatus, string> = {
  OCCUPIED: "bg-primary text-primary-foreground",
  READY: "bg-hairline text-foreground",
  DIRTY: "bg-destructive/15 text-destructive",
  CLEANING: "bg-destructive/15 text-destructive",
  INSPECTION: "bg-ink text-white",
  OUT_OF_SERVICE: "bg-stone text-subtle",
  OUT_OF_ORDER: "bg-stone text-subtle",
};

function RoomsPage() {
  const { user, isLoading, isReady } = useRequireAuth([
    "OWNER",
    "GM",
    "FRONT_DESK",
    "HOUSEKEEPING",
  ]);
  const { filterPropertyId } = usePropertyContext();
  const rooms = useQuery({
    queryKey: ["rooms", filterPropertyId],
    queryFn: () => listRooms(filterPropertyId),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = rooms.data ?? [];
  const occupied = all.filter((r) => r.status === "OCCUPIED").length;
  const ready = all.filter((r) => r.status === "READY").length;
  const dirty = all.filter((r) => ["DIRTY", "CLEANING", "INSPECTION"].includes(r.status)).length;
  const oos = all.filter((r) => ["OUT_OF_SERVICE", "OUT_OF_ORDER"].includes(r.status)).length;

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <BedDouble className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Rooms</h1>
        </div>
        <PropertySwitcher />
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-4">
        <StatCard label="Occupied" value={String(occupied)} tone="primary" />
        <StatCard label="Ready" value={String(ready)} />
        <StatCard label="Needs cleaning" value={String(dirty)} />
        <StatCard label="Out of service" value={String(oos)} tone="dark" />
      </div>

      <div className="mt-8">
        <Panel title={`All rooms · ${all.length}`}>
          {rooms.isLoading ? (
            <div className="grid h-40 place-items-center">
              <Loader2 className="h-6 w-6 animate-spin text-subtle" />
            </div>
          ) : all.length === 0 ? (
            <p className="p-6 text-sm text-subtle">
              No rooms set up yet — add them from Properties.
            </p>
          ) : (
            <div className="p-6 grid grid-cols-6 md:grid-cols-10 gap-2">
              {all.map((r) => (
                <div
                  key={r.id}
                  title={`${r.label} · ${r.roomType?.name} · ${r.status}`}
                  className={`aspect-square grid place-items-center text-xs font-medium ${TILE[r.status]}`}
                >
                  {r.label}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
