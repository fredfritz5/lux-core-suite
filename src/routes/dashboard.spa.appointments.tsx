import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listTreatments } from "@/lib/api/spaTreatments";
import { listTherapists } from "@/lib/api/spaTherapists";
import { listTreatmentRooms } from "@/lib/api/spa";
import {
  listAppointments,
  createAppointment,
  startAppointment,
  completeAppointment,
  cancelAppointment,
  markNoShow,
  payAppointment,
  type SpaAppointmentStatus,
} from "@/lib/api/spaAppointments";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/spa/appointments")({
  head: () => ({ meta: [{ title: "Appointments — Spa" }, { name: "robots", content: "noindex" }] }),
  component: SpaAppointmentsPage,
});

const STATUS_LABEL: Record<SpaAppointmentStatus, string> = {
  BOOKED: "Booked",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  PAID: "Paid",
  CANCELLED: "Cancelled",
  NO_SHOW: "No-show",
};

const STATUS_TONE: Record<SpaAppointmentStatus, string> = {
  BOOKED: "bg-subtle/20 text-subtle",
  IN_PROGRESS: "bg-amber-500/15 text-amber-600",
  COMPLETED: "bg-blue-500/15 text-blue-600",
  PAID: "bg-primary text-primary-foreground",
  CANCELLED: "bg-destructive/15 text-destructive",
  NO_SHOW: "bg-destructive/15 text-destructive",
};

function SpaAppointmentsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const treatments = useQuery({ queryKey: ["spa", "treatments", filterPropertyId], queryFn: () => listTreatments(), enabled: isReady });
  const therapists = useQuery({ queryKey: ["spa", "therapists", filterPropertyId], queryFn: listTherapists, enabled: isReady });
  const rooms = useQuery({ queryKey: ["spa", "treatment-rooms", filterPropertyId], queryFn: listTreatmentRooms, enabled: isReady });
  const appointments = useQuery({ queryKey: ["spa", "appointments", filterPropertyId], queryFn: listAppointments, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["spa", "appointments"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [treatmentId, setTreatmentId] = useState("");
  const [therapistId, setTherapistId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [startTime, setStartTime] = useState("");

  const create = useMutation({
    mutationFn: () =>
      createAppointment({
        treatmentId,
        therapistId: therapistId || undefined,
        roomId: roomId || undefined,
        guestName: guestName || undefined,
        startTime: new Date(startTime).toISOString(),
      }),
    onSuccess: () => {
      toast.success("Appointment booked");
      setTreatmentId("");
      setTherapistId("");
      setRoomId("");
      setGuestName("");
      setStartTime("");
      invalidate();
    },
    onError,
  });

  const start = useMutation({ mutationFn: startAppointment, onSuccess: invalidate, onError });
  const complete = useMutation({ mutationFn: completeAppointment, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelAppointment, onSuccess: invalidate, onError });
  const noShow = useMutation({ mutationFn: markNoShow, onSuccess: invalidate, onError });
  const pay = useMutation({
    mutationFn: ({ id, method }: { id: string; method: "CASH" | "CARD" }) => payAppointment(id, method),
    onSuccess: () => {
      toast.success("Payment recorded");
      invalidate();
    },
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const treatmentRows = treatments.data ?? [];
  const therapistRows = therapists.data ?? [];
  const roomRows = rooms.data ?? [];
  const appointmentRows = appointments.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Spa · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <CalendarCheck className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Appointments</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Book a treatment, run it through to payment — works whether or not this property runs Accommodation.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New appointment">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!treatmentId || !startTime) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Treatment</span>
              <select value={treatmentId} onChange={(e) => setTreatmentId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select a treatment…</option>
                {treatmentRows.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} — {currency(Number(t.price))} ({t.durationMinutes}min)
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Therapist (optional)</span>
              <select value={therapistId} onChange={(e) => setTherapistId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Unassigned</option>
                {therapistRows.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Room (optional)</span>
              <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Unassigned</option>
                {roomRows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest name (optional)</span>
              <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Walk-in" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Start time</span>
              <input type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>

            <button type="submit" disabled={create.isPending || !treatmentId || !startTime} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Book appointment
            </button>
          </form>
        </Panel>

        <Panel title="Appointments">
          {appointments.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : appointmentRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No appointments yet — book your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {appointmentRows.map((a) => (
                <div key={a.id} className="p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="font-medium">{a.treatment?.name} — {a.guestName ?? "Walk-in"}</div>
                      <div className="text-[11px] text-subtle">
                        {new Date(a.startTime).toLocaleString()} {a.therapist ? `· ${a.therapist.name}` : ""} {a.room ? `· ${a.room.name}` : ""} · {currency(Number(a.price))}
                      </div>
                    </div>
                    <span className={`shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[a.status]}`}>
                      {STATUS_LABEL[a.status]}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {a.status === "BOOKED" && (
                      <>
                        <button onClick={() => start.mutate(a.id)} className="btn-ghost text-xs">
                          Start
                        </button>
                        <button onClick={() => noShow.mutate(a.id)} className="btn-ghost text-xs">
                          No-show
                        </button>
                      </>
                    )}
                    {a.status === "IN_PROGRESS" && (
                      <button onClick={() => complete.mutate(a.id)} className="btn-ghost text-xs">
                        Mark completed
                      </button>
                    )}
                    {a.status === "COMPLETED" && (
                      <>
                        <button onClick={() => pay.mutate({ id: a.id, method: "CASH" })} disabled={pay.isPending} className="btn-primary text-xs disabled:opacity-50">
                          Pay cash
                        </button>
                        <button onClick={() => pay.mutate({ id: a.id, method: "CARD" })} disabled={pay.isPending} className="btn-ghost text-xs disabled:opacity-50">
                          Pay card
                        </button>
                      </>
                    )}
                    {(a.status === "BOOKED" || a.status === "IN_PROGRESS") && (
                      <button onClick={() => cancel.mutate(a.id)} className="text-subtle hover:text-destructive">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
