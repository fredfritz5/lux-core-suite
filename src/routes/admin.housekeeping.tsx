import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, UserCircle2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { StatusPill } from "@/components/hospitality/status-pill";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listRooms, listStaff } from "@/lib/api/tenants";
import { listStaffActivity } from "@/lib/api/staff-activity";
import { listReservations } from "@/lib/api/reservations";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useAuth } from "@/hooks/use-auth";
import {
  assignRoom,
  failInspection,
  flagOutOfOrder,
  flagOutOfService,
  markBackInService,
  passInspection,
  startCleaning,
  submitForInspection,
} from "@/lib/api/housekeeping";
import type { Reservation, Room, RoomStatus } from "@/lib/api/types";
import { formatDate } from "@/lib/format";

// Priority is driven by what the system already knows — whether a real
// CONFIRMED reservation is checking into this exact room today — not a
// fabricated urgency score. "high" always sorts to the top of its column,
// so housekeeping works on the rooms that actually block an arriving
// guest first, not whichever room happens to be dirtiest-looking.
function roomUrgency(roomId: string, reservations: Reservation[]): "high" | "medium" | "low" {
  const upcoming = reservations.filter((r) => r.roomId === roomId && r.status === "CONFIRMED");
  const today = new Date().toDateString();
  if (upcoming.some((r) => new Date(r.checkIn).toDateString() === today)) return "high";
  return upcoming.length > 0 ? "medium" : "low";
}

const URGENCY_ORDER: Record<"high" | "medium" | "low", number> = { high: 0, medium: 1, low: 2 };

const ACTIVITY_LABELS: Record<string, string> = {
  "room.cleaned": "Room cleaned",
  "reservation.checked_in": "Guest checked in",
};

export const Route = createFileRoute("/admin/housekeeping")({
  component: Housekeeping,
});

const columns: { key: RoomStatus; label: string; tone: "amber" | "emerald" | "gold" | "muted" | "danger" }[] = [
  { key: "DIRTY", label: "To clean", tone: "amber" },
  { key: "CLEANING", label: "Cleaning", tone: "emerald" },
  { key: "INSPECTION", label: "Inspection", tone: "gold" },
  { key: "READY", label: "Ready", tone: "muted" },
  { key: "OUT_OF_ORDER", label: "Out of order", tone: "danger" },
  { key: "OUT_OF_SERVICE", label: "Out of service", tone: "danger" },
];

const UNASSIGNED = "unassigned";

function Housekeeping() {
  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();
  const { data: auth } = useAuth();
  const canAssign = auth?.user.role === "OWNER" || auth?.user.role === "GM";

  const rooms = useQuery({
    queryKey: ["rooms", selectedPropertyId],
    queryFn: () => listRooms(selectedPropertyId),
  });

  const reservations = useQuery({
    queryKey: ["reservations", selectedPropertyId],
    queryFn: () => listReservations(selectedPropertyId),
  });

  const staff = useQuery({
    queryKey: ["staff"],
    queryFn: listStaff,
    enabled: canAssign,
  });
  const housekeepers = (staff.data ?? []).filter((s) => s.role === "HOUSEKEEPING");

  const activity = useQuery({
    queryKey: ["staff-activity", selectedPropertyId],
    queryFn: () => listStaffActivity(selectedPropertyId),
    enabled: canAssign,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["rooms"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doStartCleaning = useMutation({ mutationFn: startCleaning, onSuccess: invalidate, onError });
  const doSubmitForInspection = useMutation({ mutationFn: submitForInspection, onSuccess: invalidate, onError });
  const doPassInspection = useMutation({ mutationFn: passInspection, onSuccess: invalidate, onError });
  const doFailInspection = useMutation({ mutationFn: failInspection, onSuccess: invalidate, onError });
  const doFlagOutOfService = useMutation({ mutationFn: flagOutOfService, onSuccess: invalidate, onError });
  const doFlagOutOfOrder = useMutation({ mutationFn: flagOutOfOrder, onSuccess: invalidate, onError });
  const doMarkBackInService = useMutation({ mutationFn: markBackInService, onSuccess: invalidate, onError });
  const doAssign = useMutation({
    mutationFn: ({ roomId, userId }: { roomId: string; userId: string | null }) => assignRoom(roomId, userId),
    onSuccess: invalidate,
    onError,
  });

  const all = rooms.data ?? [];

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Live board"
        title="Housekeeping"
        description="Every room's real servicing status. Move a room forward as work happens — nothing here is simulated."
      />

      {rooms.isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-5">
          {columns.map((col) => {
            const inPipeline = col.key === "DIRTY" || col.key === "CLEANING" || col.key === "INSPECTION";
            const items = all
              .filter((r) => r.status === col.key)
              .sort((a, b) =>
                inPipeline
                  ? URGENCY_ORDER[roomUrgency(a.id, reservations.data ?? [])] -
                    URGENCY_ORDER[roomUrgency(b.id, reservations.data ?? [])]
                  : 0,
              );
            return (
              <GlassPanel key={col.key} className="flex flex-col p-4">
                <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <StatusPill tone={col.tone}>{col.label}</StatusPill>
                    <span className="text-xs text-muted-foreground">{items.length}</span>
                  </div>
                </div>
                <div className="space-y-3">
                  {items.map((r: Room) => (
                    <div
                      key={r.id}
                      className="rounded-md bg-white/[0.03] p-3 ring-1 ring-border transition-colors hover:bg-white/[0.06]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-mono text-xs font-semibold text-foreground">Room {r.label}</div>
                        {inPipeline && roomUrgency(r.id, reservations.data ?? []) === "high" && (
                          <StatusPill tone="danger">Arrival today</StatusPill>
                        )}
                      </div>
                      <div className="mt-1 text-[11px] text-muted-foreground">{r.roomType?.name}</div>

                      {col.key !== "READY" && col.key !== "OUT_OF_SERVICE" && col.key !== "OUT_OF_ORDER" && (
                        <div className="mt-2">
                          {canAssign ? (
                            <Select
                              value={r.assignedToUserId ?? UNASSIGNED}
                              onValueChange={(value) =>
                                doAssign.mutate({ roomId: r.id, userId: value === UNASSIGNED ? null : value })
                              }
                            >
                              <SelectTrigger className="h-7 text-[11px]">
                                <SelectValue placeholder="Unassigned" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                                {housekeepers.map((h) => (
                                  <SelectItem key={h.id} value={h.id}>
                                    {h.email}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : r.assignedTo ? (
                            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                              <UserCircle2 className="h-3.5 w-3.5" />
                              {r.assignedTo.email}
                            </div>
                          ) : (
                            <div className="text-[11px] text-muted-foreground">Unassigned</div>
                          )}
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {col.key === "DIRTY" && (
                          <PrimaryButton
                            variant="ghost"
                            size="sm"
                            onClick={() => doStartCleaning.mutate(r.id)}
                          >
                            Start cleaning
                          </PrimaryButton>
                        )}
                        {col.key === "CLEANING" && (
                          <PrimaryButton
                            variant="ghost"
                            size="sm"
                            onClick={() => doSubmitForInspection.mutate(r.id)}
                          >
                            Submit for inspection
                          </PrimaryButton>
                        )}
                        {col.key === "INSPECTION" && (
                          <>
                            <PrimaryButton
                              variant="emerald"
                              size="sm"
                              onClick={() => doPassInspection.mutate(r.id)}
                            >
                              Pass
                            </PrimaryButton>
                            <PrimaryButton
                              variant="ghost"
                              size="sm"
                              onClick={() => doFailInspection.mutate(r.id)}
                            >
                              Fail
                            </PrimaryButton>
                          </>
                        )}
                        {(col.key === "OUT_OF_SERVICE" || col.key === "OUT_OF_ORDER") && (
                          <PrimaryButton
                            variant="emerald"
                            size="sm"
                            onClick={() => doMarkBackInService.mutate(r.id)}
                          >
                            Back in service
                          </PrimaryButton>
                        )}
                        {col.key !== "OUT_OF_SERVICE" && col.key !== "OUT_OF_ORDER" && col.key !== "READY" && (
                          <>
                            <PrimaryButton
                              variant="outline"
                              size="sm"
                              onClick={() => doFlagOutOfService.mutate(r.id)}
                            >
                              Flag OOS
                            </PrimaryButton>
                            <PrimaryButton
                              variant="outline"
                              size="sm"
                              onClick={() => doFlagOutOfOrder.mutate(r.id)}
                            >
                              Flag OOO
                            </PrimaryButton>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                  {items.length === 0 && (
                    <div className="rounded-md border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                      Nothing here
                    </div>
                  )}
                </div>
              </GlassPanel>
            );
          })}
        </div>
      )}

      {canAssign && (
        <GlassPanel className="mt-6 overflow-hidden">
          <div className="border-b border-border p-5">
            <div className="text-eyebrow">Audit trail</div>
            <h2 className="mt-1 font-display text-lg font-medium">Recent activity</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              A real record of completed work — who cleaned a room, who checked a guest in, and when.
            </p>
          </div>
          {activity.isLoading ? (
            <div className="grid h-24 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (activity.data ?? []).length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No completed work logged yet.</p>
          ) : (
            <div className="divide-y divide-white/5">
              {(activity.data ?? []).map((entry) => (
                <div key={entry.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">
                      {ACTIVITY_LABELS[entry.action] ?? entry.action}
                      {entry.refLabel && <span className="text-muted-foreground"> · {entry.refLabel}</span>}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">{entry.user?.email}</div>
                  </div>
                  <div className="shrink-0 text-[11px] text-muted-foreground">
                    {formatDate(entry.createdAt, "MMM d, HH:mm")}
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassPanel>
      )}
    </div>
  );
}
