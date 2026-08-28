import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, ChevronLeft, ChevronRight, LogIn, LogOut, Loader2, Plus, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  clockIn,
  clockOut,
  createStaffShift,
  deleteStaffShift,
  listStaffShifts,
  markShiftAttendance,
} from "@/lib/api/staffShifts";
import { listProperties } from "@/lib/api/tenants";
import { listStaff } from "@/lib/api/staff";
import { useNavForRole } from "@/lib/role-nav";
import { roleLabel } from "@/lib/format";
import type { ShiftAttendanceStatus, ShiftPeriod, StaffShift } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/staff")({
  head: () => ({ meta: [{ title: "Staff — Hospitality Core" }, { name: "robots", content: "noindex" }] }),
  component: () => <StaffPage />,
});

const PERIODS: { key: ShiftPeriod; label: string }[] = [
  { key: "MORNING", label: "Morning" },
  { key: "AFTERNOON", label: "Afternoon" },
  { key: "NIGHT", label: "Night" },
];

const ATTENDANCE_TONE: Record<ShiftAttendanceStatus, string> = {
  SCHEDULED: "bg-stone text-foreground",
  PRESENT: "bg-primary text-primary-foreground",
  LATE: "bg-primary/15 text-primary",
  ABSENT: "bg-destructive/15 text-destructive",
  ON_LEAVE: "bg-stone text-subtle",
  EARLY_DEPARTURE: "bg-primary/15 text-primary",
  OVERTIME: "bg-primary/15 text-primary",
};

function formatTime(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(iso: string, delta: number) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + delta);
  return d.toISOString().slice(0, 10);
}

function StaffPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();
  const [date, setDate] = useState(todayIso());

  const shifts = useQuery({
    queryKey: ["staff-shifts", filterPropertyId, date],
    queryFn: () => listStaffShifts({ propertyId: filterPropertyId, date }),
    enabled: isReady,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["staff-shifts"] });
  const onError = (error: unknown) => toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doMarkAttendance = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ShiftAttendanceStatus }) => markShiftAttendance(id, status),
    onSuccess: invalidate,
    onError,
  });
  const doDelete = useMutation({ mutationFn: deleteStaffShift, onSuccess: invalidate, onError });
  const doClockIn = useMutation({ mutationFn: clockIn, onSuccess: invalidate, onError });
  const doClockOut = useMutation({ mutationFn: clockOut, onSuccess: invalidate, onError });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = shifts.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Staff · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <CalendarClock className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Staff</h1>
        </div>
        <div className="flex items-center gap-3">
          <NewShiftDialog date={date} onCreated={invalidate} />
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">Who's scheduled to work, and who actually showed up.</p>

      <div className="mt-6 flex items-center justify-center gap-3">
        <button onClick={() => setDate((d) => addDays(d, -1))} className="btn-ghost p-2" aria-label="Previous day">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="text-sm font-medium tabular-nums w-40 text-center">
          {new Date(date + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
        </div>
        <button onClick={() => setDate((d) => addDays(d, 1))} className="btn-ghost p-2" aria-label="Next day">
          <ChevronRight className="h-4 w-4" />
        </button>
        {date !== todayIso() && (
          <button onClick={() => setDate(todayIso())} className="btn-ghost text-xs px-2 py-1">
            Today
          </button>
        )}
      </div>

      {shifts.isLoading ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {PERIODS.map((period) => {
            const items = all.filter((s) => s.period === period.key);
            return (
              <div key={period.key} className="border border-hairline bg-card p-4">
                <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
                  <span className="text-[10px] uppercase tracking-wide font-medium text-subtle">{period.label}</span>
                  <span className="text-xs text-subtle">{items.length}</span>
                </div>
                <div className="grid gap-3">
                  {items.map((shift) => (
                    <ShiftCard
                      key={shift.id}
                      shift={shift}
                      onMark={(status) => doMarkAttendance.mutate({ id: shift.id, status })}
                      onRemove={() => doDelete.mutate(shift.id)}
                      onClockIn={() => doClockIn.mutate(shift.id)}
                      onClockOut={() => doClockOut.mutate(shift.id)}
                    />
                  ))}
                  {items.length === 0 && (
                    <div className="border border-dashed border-hairline p-6 text-center text-xs text-subtle">Nobody scheduled</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </OpsShell>
  );
}

function ShiftCard({
  shift,
  onMark,
  onRemove,
  onClockIn,
  onClockOut,
}: {
  shift: StaffShift;
  onMark: (status: ShiftAttendanceStatus) => void;
  onRemove: () => void;
  onClockIn: () => void;
  onClockOut: () => void;
}) {
  const scheduled = shift.scheduledStart || shift.scheduledEnd;
  return (
    <div className="border border-hairline p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">{shift.staff?.fullName}</div>
          <div className="mt-0.5 text-[10px] uppercase tracking-wide text-subtle">
            {shift.staff?.jobTitle ?? (shift.staff?.user ? roleLabel(shift.staff.user.role) : null)}
          </div>
        </div>
        <button onClick={onRemove} className="text-subtle hover:text-destructive" aria-label="Remove shift">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {shift.note && <p className="mt-1.5 text-[11px] text-subtle">{shift.note}</p>}
      {scheduled && (
        <p className="mt-1.5 text-[11px] text-subtle tabular-nums">
          Scheduled {formatTime(shift.scheduledStart)} – {formatTime(shift.scheduledEnd)}
        </p>
      )}
      <div className="mt-1.5 text-[11px] text-subtle tabular-nums">
        {shift.actualClockIn ? (
          <span>
            In {formatTime(shift.actualClockIn)}
            {shift.lateMinutes ? ` (${shift.lateMinutes}m late)` : ""}
          </span>
        ) : null}
        {shift.actualClockIn && !shift.actualClockOut ? " · " : null}
        {shift.actualClockOut ? (
          <span>
            Out {formatTime(shift.actualClockOut)}
            {shift.overtimeMinutes ? ` (${shift.overtimeMinutes}m OT)` : ""}
          </span>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {!shift.actualClockIn ? (
          <button
            onClick={onClockIn}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] uppercase tracking-wide font-medium bg-primary text-primary-foreground"
          >
            <LogIn className="h-3 w-3" /> Clock in
          </button>
        ) : !shift.actualClockOut ? (
          <button
            onClick={onClockOut}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] uppercase tracking-wide font-medium bg-hairline text-foreground hover:bg-primary/15"
          >
            <LogOut className="h-3 w-3" /> Clock out
          </button>
        ) : null}
        {(["PRESENT", "LATE", "ABSENT"] as ShiftAttendanceStatus[]).map((status) => (
          <button
            key={status}
            onClick={() => onMark(status)}
            className={`px-1.5 py-0.5 text-[9px] uppercase tracking-wide font-medium ${
              shift.status === status ? ATTENDANCE_TONE[status] : "bg-hairline text-subtle hover:text-foreground"
            }`}
          >
            {status}
          </button>
        ))}
      </div>
    </div>
  );
}

function NewShiftDialog({ date, onCreated }: { date: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [period, setPeriod] = useState<ShiftPeriod>("MORNING");
  const [note, setNote] = useState("");
  const [scheduledStart, setScheduledStart] = useState("");
  const [scheduledEnd, setScheduledEnd] = useState("");
  const { filterPropertyId } = usePropertyContext();

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => listStaff(), enabled: open });

  const create = useMutation({
    mutationFn: () =>
      createStaffShift({
        propertyId,
        staffId,
        date,
        period,
        note: note.trim() || undefined,
        scheduledStart: scheduledStart ? new Date(`${date}T${scheduledStart}:00`).toISOString() : undefined,
        scheduledEnd: scheduledEnd ? new Date(`${date}T${scheduledEnd}:00`).toISOString() : undefined,
      }),
    onSuccess: () => {
      toast.success("Shift scheduled");
      onCreated();
      setOpen(false);
      setPropertyId("");
      setStaffId("");
      setPeriod("MORNING");
      setNote("");
      setScheduledStart("");
      setScheduledEnd("");
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not schedule this shift."),
  });

  const submit = () => {
    if (!propertyId) {
      toast.error("Select a property first.");
      return;
    }
    if (!staffId) {
      toast.error("Select who's working this shift.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v && !propertyId && filterPropertyId) setPropertyId(filterPropertyId);
      }}
    >
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Add shift
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Schedule a shift</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Branch</Label>
            <Select value={propertyId} onValueChange={setPropertyId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Select property" />
              </SelectTrigger>
              <SelectContent>
                {(properties.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Staff member</Label>
            <Select value={staffId} onValueChange={setStaffId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Select staff" />
              </SelectTrigger>
              <SelectContent>
                {(staff.data ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.fullName}
                    {s.jobTitle ? ` · ${s.jobTitle}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Period</Label>
            <Select value={period} onValueChange={(v) => setPeriod(v as ShiftPeriod)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIODS.map((p) => (
                  <SelectItem key={p.key} value={p.key}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Scheduled start (optional)</Label>
              <Input type="time" className="mt-1.5" value={scheduledStart} onChange={(e) => setScheduledStart(e.target.value)} />
            </div>
            <div>
              <Label>Scheduled end (optional)</Label>
              <Input type="time" className="mt-1.5" value={scheduledEnd} onChange={(e) => setScheduledEnd(e.target.value)} />
            </div>
          </div>
          <p className="-mt-2.5 text-[11px] text-subtle">Set these to enable real clock-in/out lateness and overtime tracking for this shift.</p>
          <div>
            <Label>Note (optional)</Label>
            <Textarea className="mt-1.5" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Schedule shift"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
