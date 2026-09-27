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
import { listTrainers } from "@/lib/api/gymTrainers";
import { listRooms } from "@/lib/api/tenants";
import {
  listAppointments,
  createAppointment,
  completeAppointment,
  cancelAppointment,
  markNoShow,
  payAppointment,
  type GymPTAppointmentStatus,
} from "@/lib/api/gymPersonalTraining";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/gym/personal-training")({
  head: () => ({ meta: [{ title: "Personal Training | Gym" }, { name: "robots", content: "noindex" }] }),
  component: PersonalTrainingPage,
});

const STATUS_LABEL: Record<GymPTAppointmentStatus, string> = {
  BOOKED: "Booked",
  COMPLETED: "Completed",
  PAID: "Paid",
  CANCELLED: "Cancelled",
  NO_SHOW: "No-show",
};

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

const STATUS_VARIANT: Record<GymPTAppointmentStatus, BadgeVariant> = {
  BOOKED: "neutral",
  COMPLETED: "success",
  PAID: "success",
  CANCELLED: "error",
  NO_SHOW: "error",
};

function PersonalTrainingPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const trainers = useQuery({ queryKey: ["gym", "trainers", filterPropertyId], queryFn: listTrainers, enabled: isReady });
  const appointments = useQuery({ queryKey: ["gym", "personal-training", filterPropertyId], queryFn: listAppointments, enabled: isReady });
  const rooms = useQuery({ queryKey: ["rooms", filterPropertyId], queryFn: () => listRooms(), enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["gym", "personal-training"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [trainerId, setTrainerId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [startTime, setStartTime] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("60");
  const [price, setPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [cardCheckout, setCardCheckout] = useState<{ id: string; url: string } | null>(null);

  const create = useMutation({
    mutationFn: () =>
      createAppointment({
        trainerId,
        roomId: roomId || undefined,
        guestName: guestName || undefined,
        guestPhone: guestPhone || undefined,
        startTime: new Date(startTime).toISOString(),
        durationMinutes: Number(durationMinutes) || 60,
        price: Number(price),
        notes: notes || undefined,
      }),
    onSuccess: () => {
      toast.success("Session booked");
      setTrainerId("");
      setRoomId("");
      setGuestName("");
      setGuestPhone("");
      setStartTime("");
      setDurationMinutes("60");
      setPrice("");
      setNotes("");
      invalidate();
    },
    onError,
  });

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

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const trainerRows = trainers.data ?? [];
  const appointmentRows = appointments.data ?? [];
  const roomRows = rooms.data ?? [];
  const canSubmit = trainerId && startTime && Number(price) >= 0;

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <PageHeader
        title="Personal Training"
        subtitle="One-on-one sessions. A trainer can't be double-booked for an overlapping slot."
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New session">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!canSubmit) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Trainer</span>
              <select value={trainerId} onChange={(e) => setTrainerId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select a trainer…</option>
                {trainerRows.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Client name (optional)</span>
              <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Walk-in" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Client phone (optional, links to guest record)</span>
              <input value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="254..." className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Bill to room (optional)</span>
              <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Pay directly</option>
                {roomRows.map((r) => (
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
              <span className="text-subtle">Duration (minutes)</span>
              <input type="number" min={15} step="15" value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Price (KSh)</span>
              <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Notes (optional)</span>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !canSubmit} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Book session
            </button>
          </form>
        </Panel>

        <Panel title="Sessions">
          {appointments.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : appointmentRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No sessions yet. Book your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {appointmentRows.map((a) => (
                <div key={a.id} className="p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="font-medium">
                        {a.trainer?.name} · {a.guestName ?? a.guest?.name ?? a.member?.fullName ?? "Walk-in"}
                      </div>
                      <div className="text-[11px] text-subtle">
                        {new Date(a.startTime).toLocaleString()} – {new Date(a.endsAt).toLocaleTimeString()} · {currency(Number(a.price))}
                      </div>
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
                      Billed to room {a.room?.label ?? ""} · settles at checkout
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {a.status === "BOOKED" && (
                      <>
                        <button onClick={() => complete.mutate(a.id)} className="btn-ghost text-xs">
                          Mark completed
                        </button>
                        <button onClick={() => noShow.mutate(a.id)} className="btn-ghost text-xs">
                          No-show
                        </button>
                        <button onClick={() => cancel.mutate(a.id)} className="text-subtle hover:text-destructive">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>

                  {/* Payment is the moment that closes the sale — a visually
                      distinct, larger-touch-target row separated from the
                      compact management actions above, per the design
                      system's "payment actions should be prominent" rule. */}
                  {a.status === "COMPLETED" && !a.reservationId && (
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
