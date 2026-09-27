import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listTreatments } from "@/lib/api/spaTreatments";
import { listTherapists } from "@/lib/api/spaTherapists";
import { listTreatmentRooms } from "@/lib/api/spa";
import { listRooms } from "@/lib/api/tenants";
import {
  listAppointments,
  createAppointment,
  confirmAppointment,
  checkInAppointment,
  startAppointment,
  completeAppointment,
  cancelAppointment,
  markNoShow,
  payAppointment,
  voidAppointment,
  type SpaAppointmentStatus,
} from "@/lib/api/spaAppointments";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/spa/appointments")({
  head: () => ({ meta: [{ title: "Appointments | Spa" }, { name: "robots", content: "noindex" }] }),
  component: SpaAppointmentsPage,
});

const STATUS_LABEL: Record<SpaAppointmentStatus, string> = {
  BOOKED: "Booked",
  CONFIRMED: "Confirmed",
  CHECKED_IN: "Checked in",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  PAID: "Paid",
  CANCELLED: "Cancelled",
  NO_SHOW: "No-show",
};

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

const STATUS_VARIANT: Record<SpaAppointmentStatus, BadgeVariant> = {
  BOOKED: "neutral",
  CONFIRMED: "success",
  CHECKED_IN: "warning",
  IN_PROGRESS: "warning",
  COMPLETED: "success",
  PAID: "success",
  CANCELLED: "error",
  NO_SHOW: "error",
};

function SpaAppointmentsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const treatments = useQuery({ queryKey: ["spa", "treatments", filterPropertyId], queryFn: () => listTreatments(), enabled: isReady });
  const therapists = useQuery({ queryKey: ["spa", "therapists", filterPropertyId], queryFn: listTherapists, enabled: isReady });
  const rooms = useQuery({ queryKey: ["spa", "treatment-rooms", filterPropertyId], queryFn: listTreatmentRooms, enabled: isReady });
  const accommodationRooms = useQuery({ queryKey: ["rooms", filterPropertyId], queryFn: () => listRooms(), enabled: isReady });
  const appointments = useQuery({ queryKey: ["spa", "appointments", filterPropertyId], queryFn: listAppointments, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["spa", "appointments"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [treatmentId, setTreatmentId] = useState("");
  const [therapistId, setTherapistId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [accommodationRoomId, setAccommodationRoomId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [startTime, setStartTime] = useState("");
  const [specialRequests, setSpecialRequests] = useState("");
  const [cardCheckout, setCardCheckout] = useState<{ id: string; url: string } | null>(null);

  const create = useMutation({
    mutationFn: () =>
      createAppointment({
        treatmentId,
        therapistId: therapistId || undefined,
        roomId: roomId || undefined,
        accommodationRoomId: accommodationRoomId || undefined,
        guestName: guestName || undefined,
        guestPhone: guestPhone || undefined,
        startTime: new Date(startTime).toISOString(),
        specialRequests: specialRequests || undefined,
      }),
    onSuccess: () => {
      toast.success("Appointment booked");
      setTreatmentId("");
      setTherapistId("");
      setRoomId("");
      setAccommodationRoomId("");
      setGuestName("");
      setGuestPhone("");
      setStartTime("");
      setSpecialRequests("");
      invalidate();
    },
    onError,
  });

  const confirm = useMutation({ mutationFn: confirmAppointment, onSuccess: invalidate, onError });
  const checkIn = useMutation({ mutationFn: checkInAppointment, onSuccess: invalidate, onError });
  const start = useMutation({ mutationFn: startAppointment, onSuccess: invalidate, onError });
  const complete = useMutation({ mutationFn: completeAppointment, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelAppointment, onSuccess: invalidate, onError });
  const noShow = useMutation({ mutationFn: markNoShow, onSuccess: invalidate, onError });
  const pay = useMutation({
    mutationFn: ({ id, method }: { id: string; method: "CASH" | "CARD" }) => payAppointment(id, method),
    onSuccess: (data, variables) => {
      if (data.paymentPending && data.checkoutUrl) {
        setCardCheckout({ id: variables.id, url: data.checkoutUrl });
        return;
      }
      toast.success("Payment recorded");
      invalidate();
    },
    onError,
  });
  const voidAppt = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => voidAppointment(id, reason),
    onSuccess: () => {
      toast.success("Appointment voided and payment refunded");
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
  const accommodationRoomRows = accommodationRooms.data ?? [];
  const appointmentRows = appointments.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Spa · ${user!.email}`} items={navItems} propertySwitcher>
      <PageHeader
        title="Appointments"
        subtitle="Book a treatment, run it through to payment. Works whether or not this property runs Accommodation."
      />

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
                    {t.name} · {currency(Number(t.price))} ({t.durationMinutes}min)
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
              <span className="text-subtle">Guest phone (optional, links to guest record)</span>
              <input value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="254..." className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Bill to room (optional)</span>
              <select value={accommodationRoomId} onChange={(e) => setAccommodationRoomId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Pay directly</option>
                {accommodationRoomRows.map((r) => (
                  <option key={r.id} value={r.id}>
                    Room {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Start time</span>
              <input type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Special requests (optional)</span>
              <input value={specialRequests} onChange={(e) => setSpecialRequests(e.target.value)} placeholder="Unscented oil, extra towels…" className="border border-hairline bg-background px-3 py-2" />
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
            <p className="p-8 text-center text-sm text-subtle">No appointments yet. Book your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {appointmentRows.map((a) => (
                <div key={a.id} className="p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="font-medium">{a.treatment?.name} · {a.guestName ?? a.guest?.name ?? "Walk-in"}</div>
                      <div className="text-[11px] text-subtle">
                        {new Date(a.startTime).toLocaleString()} {a.therapist ? `· ${a.therapist.name}` : ""} {a.room ? `· ${a.room.name}` : ""} · {currency(Number(a.price))}
                      </div>
                      {a.specialRequests && <div className="mt-1 text-[11px] italic text-subtle">"{a.specialRequests}"</div>}
                      {a.voidedAt && a.voidReason && <div className="mt-1 text-[11px] text-destructive">Voided: {a.voidReason}</div>}
                    </div>
                    <Badge variant={STATUS_VARIANT[a.status]} className="shrink-0">
                      {STATUS_LABEL[a.status]}
                    </Badge>
                  </div>

                  {a.status === "COMPLETED" && !a.reservationId && (
                    <div className="mt-3 flex items-center justify-between rounded-md bg-primary-wash px-3 py-2">
                      <span className="text-[11px] uppercase tracking-wide text-subtle">Amount due</span>
                      <span className="text-base font-semibold tabular-nums text-foreground">{currency(Number(a.price))}</span>
                    </div>
                  )}
                  {a.status === "COMPLETED" && a.reservationId && (
                    <div className="mt-3 rounded-md bg-stone/50 px-3 py-2 text-[11px] text-primary">
                      Billed to room {a.accommodationRoom?.label ?? ""} · settles at checkout
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {a.status === "BOOKED" && (
                      <>
                        <button onClick={() => confirm.mutate(a.id)} className="btn-ghost text-xs">
                          Confirm
                        </button>
                        <button onClick={() => checkIn.mutate(a.id)} className="btn-ghost text-xs">
                          Check in
                        </button>
                        <button onClick={() => start.mutate(a.id)} className="btn-ghost text-xs">
                          Start
                        </button>
                        <button onClick={() => noShow.mutate(a.id)} className="btn-ghost text-xs">
                          No-show
                        </button>
                      </>
                    )}
                    {a.status === "CONFIRMED" && (
                      <>
                        <button onClick={() => checkIn.mutate(a.id)} className="btn-ghost text-xs">
                          Check in
                        </button>
                        <button onClick={() => start.mutate(a.id)} className="btn-ghost text-xs">
                          Start
                        </button>
                        <button onClick={() => noShow.mutate(a.id)} className="btn-ghost text-xs">
                          No-show
                        </button>
                      </>
                    )}
                    {a.status === "CHECKED_IN" && (
                      <button onClick={() => start.mutate(a.id)} className="btn-ghost text-xs">
                        Start treatment
                      </button>
                    )}
                    {a.status === "IN_PROGRESS" && (
                      <button onClick={() => complete.mutate(a.id)} className="btn-ghost text-xs">
                        Mark completed
                      </button>
                    )}
                    {a.status === "PAID" && (
                      <button
                        onClick={() => {
                          const reason = window.prompt("Reason for voiding this paid appointment (refunds the payment):");
                          if (reason !== null) voidAppt.mutate({ id: a.id, reason: reason || undefined });
                        }}
                        disabled={voidAppt.isPending}
                        className="btn-ghost text-xs text-destructive disabled:opacity-50"
                      >
                        Void &amp; refund
                      </button>
                    )}
                    {(a.status === "BOOKED" || a.status === "CONFIRMED" || a.status === "CHECKED_IN" || a.status === "IN_PROGRESS") && (
                      <button onClick={() => cancel.mutate(a.id)} className="text-subtle hover:text-destructive">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Payment is the moment that closes the sale — a visually
                      distinct, larger-touch-target row separated from the
                      compact management actions above, per the design
                      system's "payment actions should be prominent" rule. */}
                  {a.status === "COMPLETED" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
                      <button
                        onClick={() => pay.mutate({ id: a.id, method: "CASH" })}
                        disabled={pay.isPending}
                        className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
                      >
                        Pay cash
                      </button>
                      <button
                        onClick={() => pay.mutate({ id: a.id, method: "CARD" })}
                        disabled={pay.isPending}
                        className="inline-flex h-9 items-center justify-center rounded-md border border-input px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
                      >
                        Pay card
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {cardCheckout && (
        <CardCheckoutDialog
          checkoutUrl={cardCheckout.url}
          settled={appointmentRows.find((a) => a.id === cardCheckout.id)?.status === "PAID"}
          onPoll={invalidate}
          onClose={() => setCardCheckout(null)}
        />
      )}
    </OpsShell>
  );
}
