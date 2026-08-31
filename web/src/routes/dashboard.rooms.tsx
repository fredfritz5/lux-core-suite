import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BedDouble, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { RoomTypeFormDialog } from "@/components/rooms/RoomTypeFormDialog";
import { RoomFormDialog } from "@/components/rooms/RoomFormDialog";
import { BulkCreateRoomsDialog } from "@/components/rooms/BulkCreateRoomsDialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { ApiError } from "@/lib/api/client";
import { deleteRoom, listRoomTypes, listRooms } from "@/lib/api/tenants";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import { ROOM_CATEGORY_LABELS } from "@/lib/room-taxonomy";
import type { RoomStatus } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/rooms")({
  head: () => ({ meta: [{ title: "Rooms — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => <RoomsPage />,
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
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const rooms = useQuery({
    queryKey: ["rooms", filterPropertyId],
    queryFn: () => listRooms(filterPropertyId),
    enabled: isReady,
  });

  // Room type/room management (moved here from Branches, 2026-09-01 — for
  // consistency with every other Business Unit, whose own catalog lives on
  // its own page, scoped to whichever branch the sidebar's PropertySwitcher
  // currently has selected, not embedded in the generic Branches list) only
  // makes sense once a single, specific branch is selected — "All
  // properties" has no one branch to create a room type/room against.
  const activeUnits = useQuery({
    queryKey: ["my-business-units", filterPropertyId],
    queryFn: () => getMyBusinessUnits(filterPropertyId),
    enabled: isReady && !!filterPropertyId,
  });
  const accommodationActive = (activeUnits.data ?? []).some((u) => u.id === "accommodation");

  const roomTypes = useQuery({
    queryKey: ["room-types", filterPropertyId],
    queryFn: () => listRoomTypes(filterPropertyId),
    enabled: isReady && !!filterPropertyId && accommodationActive,
  });

  const deleteRoomMut = useMutation({
    mutationFn: (roomId: string) => deleteRoom(roomId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["rooms", filterPropertyId] });
      toast.success("Room removed");
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not remove the room."),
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
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <BedDouble className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Rooms</h1>
        </div>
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
            <p className="p-6 text-sm text-subtle">No rooms set up yet — add one below.</p>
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

      <div className="mt-8">
        {!filterPropertyId ? (
          <Panel title="Room types & rooms">
            <p className="p-6 text-sm text-subtle">
              Select a specific branch (top of the sidebar) to manage its room types and rooms — "All properties" has
              no single branch to add them to.
            </p>
          </Panel>
        ) : !accommodationActive ? (
          <Panel title="Room types & rooms">
            <p className="p-6 text-sm text-subtle">Enable Accommodation for this branch (from Branches) to manage its room types and rooms.</p>
          </Panel>
        ) : (
          <div className="grid gap-8 md:grid-cols-2">
            <Panel
              title="Room types"
              action={
                <RoomTypeFormDialog
                  propertyId={filterPropertyId}
                  trigger={
                    <button type="button" className="btn-ghost text-xs">
                      <Plus className="h-3.5 w-3.5" /> New room type
                    </button>
                  }
                />
              }
            >
              <ul className="p-6 space-y-4">
                {(roomTypes.data ?? []).map((rt) => (
                  <li key={rt.id} className="border-b border-hairline pb-4 last:border-0 last:pb-0">
                    <div className="flex justify-between items-start text-sm gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{rt.name}</span>
                          <span className="text-[10px] uppercase tracking-wide text-subtle border border-hairline px-1.5 py-0.5">
                            {ROOM_CATEGORY_LABELS[rt.category]}
                          </span>
                          {!rt.visibility && <span className="text-[10px] uppercase tracking-wide text-subtle">Hidden</span>}
                        </div>
                        <div className="text-xs text-subtle mt-1">
                          {rt.maxOccupancy ? `Sleeps ${rt.maxOccupancy} · ` : ""}
                          {rt.amenities.length} amenities
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-subtle">{currency(rt.basePrice)} / night</span>
                        <RoomTypeFormDialog
                          propertyId={filterPropertyId}
                          existing={rt}
                          trigger={<button className="text-xs text-subtle hover:text-foreground underline">Edit</button>}
                        />
                      </div>
                    </div>
                    <div className="mt-2">
                      <MediaUploader category="ROOM" linkedToId={rt.id} label="Photos" />
                    </div>
                  </li>
                ))}
                {(roomTypes.data ?? []).length === 0 && <p className="text-xs text-subtle">No room types yet — add one above.</p>}
              </ul>
            </Panel>

            <Panel
              title="Rooms"
              action={
                <div className="flex items-center gap-2">
                  <RoomFormDialog
                    propertyId={filterPropertyId}
                    roomTypes={roomTypes.data ?? []}
                    trigger={
                      <button type="button" className="btn-ghost text-xs" disabled={(roomTypes.data ?? []).length === 0}>
                        <Plus className="h-3.5 w-3.5" /> New room
                      </button>
                    }
                  />
                  <BulkCreateRoomsDialog
                    propertyId={filterPropertyId}
                    roomTypes={roomTypes.data ?? []}
                    trigger={
                      <button type="button" className="btn-ghost text-xs">
                        <Plus className="h-3.5 w-3.5" /> Bulk create
                      </button>
                    }
                  />
                </div>
              }
            >
              <div className="p-6">
                <ul className="flex flex-wrap gap-2">
                  {all.map((r) => (
                    <li key={r.id} className="flex items-center gap-1.5 border border-hairline pl-3 pr-1.5 py-1 text-sm">
                      {r.label}
                      <RoomFormDialog
                        propertyId={filterPropertyId}
                        roomTypes={roomTypes.data ?? []}
                        existing={r}
                        trigger={
                          <button type="button" className="px-1 text-[11px] text-subtle underline hover:text-foreground" title="Edit room">
                            Edit
                          </button>
                        }
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Remove room ${r.label}?`)) deleteRoomMut.mutate(r.id);
                        }}
                        className="px-1 text-subtle hover:text-destructive"
                        title="Remove room"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
                {all.length === 0 && <p className="mt-4 text-xs text-subtle">No rooms yet — add one above or bulk-create several at once.</p>}
              </div>
            </Panel>
          </div>
        )}
      </div>
    </OpsShell>
  );
}
