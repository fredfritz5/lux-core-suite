import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Flower2, Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import {
  listMySpaTreatments,
  listMySpaAppointments,
  bookMySpaAppointment,
  type GuestSpaAppointment,
} from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency } from "@/lib/format";

// Phase 6 (Guest Portal completion, 2026-08-31) — booking-request flow
// like account.gym.tsx's membership request, not a cart: a spa
// appointment needs a guest-chosen start time, so this is a
// treatment picker + date/time field + submit, not add-to-cart. No
// therapist picker — see guest-portal.ts's Spa & Wellness section
// comment: there is no guest-facing therapist-listing route, so
// therapistId is left for staff to assign at booking confirmation.

const STATUS_LABEL: Record<GuestSpaAppointment["status"], string> = {
  BOOKED: "Booked",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No show",
};

export const Route = createFileRoute("/account/spa")({
  head: () => ({ meta: [{ title: "Spa & Wellness — Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: SpaPage,
});

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function SpaPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [treatmentId, setTreatmentId] = useState("");
  const [startTime, setStartTime] = useState("");
  const [specialRequests, setSpecialRequests] = useState("");

  const treatments = useQuery({ queryKey: ["guest", "spa", "treatments"], queryFn: listMySpaTreatments, enabled: isReady });
  const appointments = useQuery({ queryKey: ["guest", "spa", "appointments"], queryFn: listMySpaAppointments, enabled: isReady });

  const treatmentRows = treatments.data ?? [];
  const appointmentRows = appointments.data ?? [];
  const selectedTreatment = treatmentRows.find((t) => t.id === treatmentId);
  const minDateTime = toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000));

  const book = useMutation({
    mutationFn: () =>
      bookMySpaAppointment({
        treatmentId,
        startTime: new Date(startTime).toISOString(),
        specialRequests: specialRequests || undefined,
      }),
    onSuccess: () => {
      toast.success("Appointment requested — the spa will confirm shortly");
      setTreatmentId("");
      setStartTime("");
      setSpecialRequests("");
      queryClient.invalidateQueries({ queryKey: ["guest", "spa", "appointments"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not book that appointment."),
  });

  if (isLoading || !isReady) {
    return (
      <SiteShell>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <Flower2 className="h-5 w-5 text-primary" />
          <div className="eyebrow">Spa &amp; Wellness</div>
        </div>
        <h1 className="display-lg mt-3">Book a moment of calm.</h1>

        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <div className="bg-card border border-hairline p-8 h-fit">
            <h2 className="font-display text-xl">Book a treatment</h2>
            <div className="mt-6 grid gap-4">
              <div>
                <Label>Treatment</Label>
                <select
                  value={treatmentId}
                  onChange={(e) => setTreatmentId(e.target.value)}
                  className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm"
                >
                  <option value="">Select a treatment…</option>
                  {treatmentRows.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} — {currency(t.price)} · {t.durationMinutes} min
                    </option>
                  ))}
                </select>
              </div>
              {selectedTreatment?.description && <p className="text-xs text-subtle">{selectedTreatment.description}</p>}
              <div>
                <Label>Preferred date &amp; time</Label>
                <input
                  type="datetime-local"
                  min={minDateTime}
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <Label>Special requests (optional)</Label>
                <Textarea className="mt-1.5" rows={2} value={specialRequests} onChange={(e) => setSpecialRequests(e.target.value)} />
              </div>
              <button
                onClick={() => {
                  if (!treatmentId || !startTime) {
                    toast.error("Select a treatment and a date & time.");
                    return;
                  }
                  book.mutate();
                }}
                disabled={book.isPending}
                className="btn-primary mt-2 justify-center"
              >
                {book.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Request appointment"}
              </button>
            </div>
          </div>

          <div>
            <h2 className="font-display text-xl">Your appointments</h2>
            <div className="mt-6">
              {appointments.isLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              ) : appointmentRows.length === 0 ? (
                <p className="text-sm text-subtle">No appointments yet.</p>
              ) : (
                <ul className="divide-y divide-hairline border border-hairline">
                  {appointmentRows.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 p-4">
                      <div>
                        <div className="font-medium text-sm">{a.treatment?.name ?? "Treatment"}</div>
                        <div className="mt-1 text-[11px] text-subtle">{new Date(a.startTime).toLocaleString()}</div>
                      </div>
                      <span className="px-2 py-1 text-[10px] uppercase tracking-wide font-medium bg-stone text-subtle shrink-0">
                        {STATUS_LABEL[a.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </SiteShell>
  );
}
