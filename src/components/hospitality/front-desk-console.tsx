import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { NewReservationDialog } from "@/components/hospitality/new-reservation-dialog";
import { checkInReservation, checkOutReservation, listReservations } from "@/lib/api/reservations";

export function FrontDeskConsole() {
  const queryClient = useQueryClient();
  const reservations = useQuery({ queryKey: ["reservations"], queryFn: listReservations });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["reservations"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const checkIn = useMutation({ mutationFn: checkInReservation, onSuccess: invalidate, onError });
  const checkOut = useMutation({ mutationFn: checkOutReservation, onSuccess: invalidate, onError });

  const today = new Date().toDateString();
  const all = reservations.data ?? [];
  const arrivals = all.filter((r) => r.status === "CONFIRMED" && new Date(r.checkIn).toDateString() === today);
  const departures = all.filter((r) => r.status === "CHECKED_IN" && new Date(r.checkOut).toDateString() === today);
  const inHouse = all.filter((r) => r.status === "CHECKED_IN");

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Today"
        title="Front desk"
        description="Check guests in, check them out, and take walk-ins — everything the desk needs for today."
        actions={<NewReservationDialog />}
      />

      {reservations.isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          <GlassPanel className="flex flex-col p-0">
            <div className="border-b border-white/5 p-5">
              <div className="text-eyebrow">Expected today</div>
              <h2 className="mt-1 font-display text-lg font-medium">Arrivals · {arrivals.length}</h2>
            </div>
            {arrivals.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">No arrivals expected today.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {arrivals.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {r.room?.roomType?.name} · Room {r.room?.label}
                      </div>
                    </div>
                    <PrimaryButton
                      variant="emerald"
                      size="sm"
                      disabled={checkIn.isPending}
                      onClick={() => checkIn.mutate(r.id)}
                    >
                      Check in
                    </PrimaryButton>
                  </li>
                ))}
              </ul>
            )}
          </GlassPanel>

          <GlassPanel className="flex flex-col p-0">
            <div className="border-b border-white/5 p-5">
              <div className="text-eyebrow">Expected today</div>
              <h2 className="mt-1 font-display text-lg font-medium">Departures · {departures.length}</h2>
            </div>
            {departures.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">No departures expected today.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {departures.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {r.room?.roomType?.name} · Room {r.room?.label}
                      </div>
                    </div>
                    <PrimaryButton
                      variant="ghost"
                      size="sm"
                      disabled={checkOut.isPending}
                      onClick={() => checkOut.mutate(r.id)}
                    >
                      Check out
                    </PrimaryButton>
                  </li>
                ))}
              </ul>
            )}
          </GlassPanel>

          <GlassPanel className="flex flex-col p-0">
            <div className="border-b border-white/5 p-5">
              <div className="text-eyebrow">Right now</div>
              <h2 className="mt-1 font-display text-lg font-medium">In-house · {inHouse.length}</h2>
            </div>
            {inHouse.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">No guests currently in-house.</p>
            ) : (
              <ul className="max-h-[420px] divide-y divide-white/5 overflow-y-auto">
                {inHouse.map((r) => (
                  <li key={r.id} className="p-4">
                    <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {r.room?.roomType?.name} · Room {r.room?.label}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </GlassPanel>
        </div>
      )}
    </div>
  );
}
