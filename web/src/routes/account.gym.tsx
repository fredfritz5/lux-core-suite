import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dumbbell, Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Label } from "@/components/ui/label";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import {
  listGymMembershipPlans,
  listGymTrainers,
  requestGymMembership,
  listMyGymMembership,
  listGymClasses,
  bookGymClass,
  listMyGymBookings,
} from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/account/gym")({
  head: () => ({ meta: [{ title: "Gym & Fitness — Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: GymPage,
});

const STATUS_LABEL: Record<string, string> = {
  PENDING: "Pending activation",
  ACTIVE: "Active",
  FROZEN: "Frozen",
  EXPIRED: "Expired",
  SUSPENDED: "Suspended",
  CANCELLED: "Cancelled",
};

function GymPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [planId, setPlanId] = useState("");

  const plans = useQuery({ queryKey: ["guest", "gym", "plans"], queryFn: listGymMembershipPlans, enabled: isReady });
  const trainers = useQuery({ queryKey: ["guest", "gym", "trainers"], queryFn: listGymTrainers, enabled: isReady });
  const myMembership = useQuery({ queryKey: ["guest", "gym", "membership"], queryFn: listMyGymMembership, enabled: isReady });
  const classes = useQuery({ queryKey: ["guest", "gym", "classes"], queryFn: listGymClasses, enabled: isReady });
  const myBookings = useQuery({ queryKey: ["guest", "gym", "bookings"], queryFn: listMyGymBookings, enabled: isReady });

  const selectedPlan = (plans.data ?? []).find((p) => p.id === planId);
  const today = new Date().toISOString().slice(0, 10);

  const requestMembership = useMutation({
    mutationFn: () => {
      if (!selectedPlan) throw new Error("Select a plan first.");
      const endDate = new Date(Date.now() + selectedPlan.durationDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      return requestGymMembership({ planId, startDate: today, endDate });
    },
    onSuccess: () => {
      toast.success("Request sent — front desk will activate it when you arrive to pay");
      setPlanId("");
      queryClient.invalidateQueries({ queryKey: ["guest", "gym", "membership"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not send that request."),
  });

  const bookClass = useMutation({
    mutationFn: (classId: string) => bookGymClass(classId),
    onSuccess: () => {
      toast.success("Class booked");
      queryClient.invalidateQueries({ queryKey: ["guest", "gym", "classes"] });
      queryClient.invalidateQueries({ queryKey: ["guest", "gym", "bookings"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not book that class."),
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

  const planRows = plans.data ?? [];
  const trainerRows = trainers.data ?? [];
  const membershipRows = myMembership.data ?? [];
  const classRows = classes.data ?? [];
  const bookingRows = myBookings.data ?? [];
  const bookedClassIds = new Set(bookingRows.filter((b) => b.status === "BOOKED").map((b) => b.classId));
  const hasActiveMembership = membershipRows.some((m) => m.status === "ACTIVE" || m.status === "PENDING");

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <Dumbbell className="h-5 w-5 text-primary" />
          <div className="eyebrow">Gym &amp; Fitness</div>
        </div>
        <h1 className="display-lg mt-3">Stay on track during your stay.</h1>

        {membershipRows.length > 0 && (
          <div className="mt-8 grid gap-2">
            {membershipRows.map((m) => (
              <div key={m.id} className="flex items-center justify-between border border-hairline bg-card p-4 text-sm">
                <span>{m.plan?.name ?? "Membership"}</span>
                <span className="px-2 py-1 text-[10px] uppercase tracking-wide font-medium bg-stone text-subtle">{STATUS_LABEL[m.status]}</span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          {!hasActiveMembership && (
            <div className="bg-card border border-hairline p-8">
              <h2 className="font-display text-xl">Request a membership</h2>
              <p className="mt-2 text-sm text-subtle">Front desk activates it and collects payment when you arrive.</p>
              <div className="mt-6 grid gap-4">
                <div>
                  <Label>Plan</Label>
                  <select value={planId} onChange={(e) => setPlanId(e.target.value)} className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm">
                    <option value="">Select a plan…</option>
                    {planRows.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — KSh {Number(p.price).toLocaleString()} / {p.durationDays} days
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  onClick={() => {
                    if (!planId) {
                      toast.error("Select a plan.");
                      return;
                    }
                    requestMembership.mutate();
                  }}
                  disabled={requestMembership.isPending}
                  className="btn-primary mt-2 justify-center"
                >
                  {requestMembership.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Request membership"}
                </button>
              </div>
            </div>
          )}

          <div>
            <h2 className="font-display text-xl">Trainers</h2>
            <div className="mt-6 grid gap-3">
              {trainers.isLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              ) : trainerRows.length === 0 ? (
                <p className="text-sm text-subtle">No trainers listed yet.</p>
              ) : (
                trainerRows.map((t) => (
                  <div key={t.id} className="border border-hairline bg-card p-4">
                    <div className="font-medium text-sm">{t.name}</div>
                    {t.specialties.length > 0 && <div className="mt-1 text-[11px] text-subtle">{t.specialties.join(", ")}</div>}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-2">
            <h2 className="font-display text-xl">Upcoming classes</h2>
            <div className="mt-6">
              {classes.isLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              ) : classRows.length === 0 ? (
                <p className="text-sm text-subtle">No upcoming classes scheduled.</p>
              ) : (
                <ul className="divide-y divide-hairline border border-hairline">
                  {classRows.map((c) => {
                    const activeCount = (c.bookings ?? []).filter((b) => b.status !== "CANCELLED").length;
                    const full = activeCount >= c.capacity;
                    const alreadyBooked = bookedClassIds.has(c.id);
                    return (
                      <li key={c.id} className="flex items-center justify-between gap-3 p-4">
                        <div>
                          <div className="font-medium text-sm">
                            {c.name} {c.trainer && `— ${c.trainer.name}`}
                          </div>
                          <div className="mt-1 text-[11px] text-subtle">{new Date(c.startTime).toLocaleString()}</div>
                        </div>
                        <button
                          onClick={() => bookClass.mutate(c.id)}
                          disabled={full || alreadyBooked || bookClass.isPending}
                          className="btn-ghost text-xs disabled:opacity-40"
                        >
                          {alreadyBooked ? "Booked" : full ? "Full" : "Book"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </SiteShell>
  );
}
