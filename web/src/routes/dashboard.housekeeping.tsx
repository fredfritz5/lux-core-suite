import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardList, Loader2, Sparkles, UserCircle2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { GuestServiceRequestsPanel } from "@/components/ops/GuestServiceRequestsPanel";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCapabilities } from "@/hooks/use-capabilities";
import { can } from "@/lib/capabilities/model";
import { canPerform } from "@/lib/capabilities/actions";
import { usePropertyContext } from "@/hooks/use-property-context";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { listRooms } from "@/lib/api/tenants";
import { listStaff } from "@/lib/api/staff";
import { listStaffActivity } from "@/lib/api/staff-activity";
import { listReservationOperationalSummary, type ReservationOperationalSummary } from "@/lib/api/reservations";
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
import { generateHousekeepingPriority } from "@/lib/api/ai";
import { useNavForRole } from "@/lib/role-nav";
import type { Room, RoomStatus } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/housekeeping")({
  head: () => ({ meta: [{ title: "Housekeeping | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: () => <HousekeepingPage />,
});

// Priority is driven by what the system already knows — whether a real
// CONFIRMED reservation is checking into this exact room today — not a
// fabricated urgency score.
function roomUrgency(roomId: string, reservations: ReservationOperationalSummary[]): "high" | "medium" | "low" {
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

const COLUMNS: { key: RoomStatus; label: string; tone: string }[] = [
  { key: "DIRTY", label: "To clean", tone: "bg-primary/15 text-primary" },
  { key: "CLEANING", label: "Cleaning", tone: "bg-primary text-primary-foreground" },
  { key: "INSPECTION", label: "Inspection", tone: "bg-ink text-white" },
  { key: "READY", label: "Ready", tone: "bg-hairline text-foreground" },
  { key: "OUT_OF_ORDER", label: "Out of order", tone: "bg-destructive/15 text-destructive" },
  { key: "OUT_OF_SERVICE", label: "Out of service", tone: "bg-destructive/15 text-destructive" },
];

const UNASSIGNED = "unassigned";

const HOUSEKEEPING_TYPE_LABELS: Record<string, string> = {
  EXTRA_TOWELS: "Extra towels",
  EXTRA_PILLOWS: "Extra pillows",
  WATER: "Bottled water",
  CLEANING: "Room cleaning",
  DO_NOT_DISTURB: "Do not disturb",
  MAKE_UP_ROOM: "Make up room",
  BABY_COT: "Baby cot",
  MAINTENANCE: "Maintenance issue",
};

function HousekeepingPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  // WP-8A2 — capability-based action controls (were OWNER/GM role checks).
  // Assignment = housekeeping_assign (PATCH /rooms/:id/assign); the
  // attendant picker needs the staff list (GET /staff -> staff); the
  // activity feed needs staff_activity. The backend enforces all three.
  const capabilities = useCapabilities();
  const canAssign = canPerform(capabilities, "housekeeping.assign");
  const canListStaff = can(capabilities, "staff");
  const canSeeActivity = can(capabilities, "staff_activity");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const rooms = useQuery({
    queryKey: ["rooms", filterPropertyId],
    queryFn: () => listRooms(filterPropertyId),
    enabled: isReady,
  });
  const reservations = useQuery({
    // WP-8A1 — guest-free operational summary; the full reservation list
    // (guest phone/email/ID) is no longer readable by HOUSEKEEPING.
    queryKey: ["reservations", "operational-summary", filterPropertyId],
    queryFn: () => listReservationOperationalSummary(filterPropertyId),
    enabled: isReady,
  });
  // Phase 2 (staff-linking pattern extension, 2026-08-31) — Room
  // assignment is now Staff-based (Room.assignedToStaffId), not
  // User-based, so a housekeeper with no login account can be offered
  // here too — scoped to Accommodation the same way every other
  // station-assignment dropdown this pass added is scoped to its own BU.
  const staff = useQuery({
    queryKey: ["staff", filterPropertyId, "accommodation"],
    queryFn: () => listStaff(filterPropertyId, "accommodation"),
    enabled: isReady && canAssign && canListStaff,
  });
  const housekeepers = (staff.data ?? []).map((s) => ({ id: s.id, label: s.fullName }));
  const activity = useQuery({
    queryKey: ["staff-activity", filterPropertyId],
    queryFn: () => listStaffActivity(filterPropertyId),
    enabled: isReady && canSeeActivity,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["rooms"] });
  const onError = (error: unknown) => toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doStartCleaning = useMutation({ mutationFn: startCleaning, onSuccess: invalidate, onError });
  const doSubmitForInspection = useMutation({ mutationFn: submitForInspection, onSuccess: invalidate, onError });
  const doPassInspection = useMutation({ mutationFn: passInspection, onSuccess: invalidate, onError });
  const doFailInspection = useMutation({ mutationFn: failInspection, onSuccess: invalidate, onError });
  const doFlagOutOfService = useMutation({ mutationFn: flagOutOfService, onSuccess: invalidate, onError });
  const doFlagOutOfOrder = useMutation({
    mutationFn: ({ roomId, reason }: { roomId: string; reason: string }) => flagOutOfOrder(roomId, reason),
    onSuccess: () => {
      toast.success("Room flagged out of order — a maintenance task was opened for it");
      invalidate();
    },
    onError,
  });
  const [flaggingRoom, setFlaggingRoom] = useState<Room | null>(null);
  const doMarkBackInService = useMutation({ mutationFn: markBackInService, onSuccess: invalidate, onError });
  const doAssign = useMutation({
    mutationFn: ({ roomId, staffId }: { roomId: string; staffId: string | null }) => assignRoom(roomId, staffId),
    onSuccess: invalidate,
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = rooms.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Housekeeping · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <ClipboardList className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Housekeeping</h1>
        </div>
        <div className="flex items-center gap-3">
          <PrioritySuggestionDialog propertyId={filterPropertyId} />
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Every room's real servicing status. Move a room forward as work happens. Nothing here is simulated.
      </p>

      {rooms.isLoading ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {COLUMNS.map((col) => {
            const inPipeline = col.key === "DIRTY" || col.key === "CLEANING" || col.key === "INSPECTION";
            const items = all
              .filter((r) => r.status === col.key)
              .sort((a, b) =>
                inPipeline
                  ? URGENCY_ORDER[roomUrgency(a.id, reservations.data ?? [])] - URGENCY_ORDER[roomUrgency(b.id, reservations.data ?? [])]
                  : 0,
              );
            return (
              <div key={col.key} className="border border-hairline bg-card p-4">
                <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
                  <span className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${col.tone}`}>{col.label}</span>
                  <span className="text-xs text-subtle">{items.length}</span>
                </div>
                <div className="grid gap-3">
                  {items.map((r: Room) => {
                    const urgency = roomUrgency(r.id, reservations.data ?? []);
                    return (
                      <div key={r.id} className="border border-hairline p-3 hover:bg-stone/60 transition">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-mono text-xs font-semibold">Room {r.label}</div>
                          {inPipeline && urgency === "high" && (
                            <span className="px-1.5 py-0.5 text-[9px] uppercase tracking-wide font-medium bg-destructive/15 text-destructive">
                              Arrival today
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-subtle">{r.roomType?.name}</div>

                        {col.key !== "READY" && col.key !== "OUT_OF_SERVICE" && col.key !== "OUT_OF_ORDER" && (
                          <div className="mt-2">
                            {canAssign ? (
                              <Select
                                value={r.assignedToStaffId ?? UNASSIGNED}
                                onValueChange={(value) => doAssign.mutate({ roomId: r.id, staffId: value === UNASSIGNED ? null : value })}
                              >
                                <SelectTrigger className="h-7 text-[11px]">
                                  <SelectValue placeholder="Unassigned" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                                  {housekeepers.map((h) => (
                                    <SelectItem key={h.id} value={h.id}>
                                      {h.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : r.assignedToStaff ? (
                              <div className="flex items-center gap-1.5 text-[11px] text-subtle">
                                <UserCircle2 className="h-3.5 w-3.5" />
                                {r.assignedToStaff.fullName}
                              </div>
                            ) : (
                              <div className="text-[11px] text-subtle">Unassigned</div>
                            )}
                          </div>
                        )}

                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {col.key === "DIRTY" && (
                            <button onClick={() => doStartCleaning.mutate(r.id)} className="btn-ghost text-[11px] px-2 py-1">
                              Start cleaning
                            </button>
                          )}
                          {col.key === "CLEANING" && (
                            <button onClick={() => doSubmitForInspection.mutate(r.id)} className="btn-ghost text-[11px] px-2 py-1">
                              Submit for inspection
                            </button>
                          )}
                          {col.key === "INSPECTION" && (
                            <>
                              <button onClick={() => doPassInspection.mutate(r.id)} className="btn-primary text-[11px] px-2 py-1">
                                Pass
                              </button>
                              <button onClick={() => doFailInspection.mutate(r.id)} className="btn-ghost text-[11px] px-2 py-1">
                                Fail
                              </button>
                            </>
                          )}
                          {(col.key === "OUT_OF_SERVICE" || col.key === "OUT_OF_ORDER") && (
                            <button onClick={() => doMarkBackInService.mutate(r.id)} className="btn-primary text-[11px] px-2 py-1">
                              Back in service
                            </button>
                          )}
                          {col.key !== "OUT_OF_SERVICE" && col.key !== "OUT_OF_ORDER" && col.key !== "READY" && (
                            <>
                              <button onClick={() => doFlagOutOfService.mutate(r.id)} className="btn-ghost text-[11px] px-2 py-1">
                                Flag OOS
                              </button>
                              <button onClick={() => setFlaggingRoom(r)} className="btn-ghost text-[11px] px-2 py-1">
                                Flag OOO
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {items.length === 0 && (
                    <div className="border border-dashed border-hairline p-6 text-center text-xs text-subtle">Nothing here</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-8">
        <GuestServiceRequestsPanel category="HOUSEKEEPING" typeLabels={HOUSEKEEPING_TYPE_LABELS} />
      </div>

      {canSeeActivity && (
        <div className="mt-8">
          <Panel title="Recent activity">
            <p className="px-6 pt-4 text-xs text-subtle">
              A real record of completed work: who cleaned a room, who checked a guest in, and when.
            </p>
            {activity.isLoading ? (
              <div className="grid h-24 place-items-center">
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              </div>
            ) : (activity.data ?? []).length === 0 ? (
              <p className="p-6 text-sm text-subtle">No completed work logged yet.</p>
            ) : (
              <div className="mt-2 divide-y divide-hairline">
                {(activity.data ?? []).map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">
                        {ACTIVITY_LABELS[entry.action] ?? entry.action}
                        {entry.refLabel && <span className="text-subtle"> · {entry.refLabel}</span>}
                      </div>
                      <div className="mt-0.5 text-[11px] text-subtle">{entry.user?.email}</div>
                    </div>
                    <div className="shrink-0 text-[11px] text-subtle">
                      {new Date(entry.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
      {flaggingRoom && (
        <FlagOutOfOrderDialog
          room={flaggingRoom}
          onClose={() => setFlaggingRoom(null)}
          onConfirm={(reason) => {
            doFlagOutOfOrder.mutate({ roomId: flaggingRoom.id, reason });
            setFlaggingRoom(null);
          }}
        />
      )}
    </OpsShell>
  );
}

function FlagOutOfOrderDialog({
  room,
  onClose,
  onConfirm,
}: {
  room: Room;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Flag Room {room.label} out of order</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Unplanned and actually broken — a repair task is opened for this room automatically. What's wrong?
        </p>
        <div className="grid gap-4">
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. AC not working, water leak in bathroom"
            rows={3}
            className="border border-hairline bg-background px-3 py-2 text-sm"
          />
          <button
            onClick={() => reason.trim() && onConfirm(reason.trim())}
            disabled={!reason.trim()}
            className="btn-primary justify-center disabled:opacity-50"
          >
            Flag out of order
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Advisory only — the model suggests an order and explains why, it never
// assigns or reorders anything itself. A supervisor still moves rooms
// through the board by hand, same as always; this just informs the call.
function PrioritySuggestionDialog({ propertyId }: { propertyId?: string }) {
  const [open, setOpen] = useState(false);
  const [suggestion, setSuggestion] = useState<string | null>(null);

  const generate = useMutation({
    mutationFn: () => generateHousekeepingPriority(propertyId),
    onSuccess: (data) => setSuggestion(data.suggestion),
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not generate a suggestion."),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v && !suggestion) generate.mutate();
      }}
    >
      <DialogTrigger className="btn-ghost text-xs">
        <Sparkles className="h-3.5 w-3.5" /> Suggest priority order
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Suggested cleaning order</DialogTitle>
        </DialogHeader>
        {generate.isPending ? (
          <div className="flex items-center gap-2 py-6 text-sm text-subtle">
            <Loader2 className="h-4 w-4 animate-spin" /> Looking at today's rooms and arrivals...
          </div>
        ) : (
          <p className="whitespace-pre-line text-sm leading-relaxed">{suggestion}</p>
        )}
        <button onClick={() => generate.mutate()} disabled={generate.isPending} className="btn-ghost mt-2 text-xs self-start">
          Regenerate
        </button>
      </DialogContent>
    </Dialog>
  );
}
