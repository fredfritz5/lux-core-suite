import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, MoreHorizontal } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { StatusPill } from "@/components/hospitality/status-pill";
import { NewReservationDialog } from "@/components/hospitality/new-reservation-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  beginCheckIn,
  cancelReservation,
  checkInReservation,
  checkOutReservation,
  listReservations,
  markNoShow,
} from "@/lib/api/reservations";
import type { Reservation, ReservationStatus } from "@/lib/api/types";
import { currency, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/reservations")({
  component: Reservations,
});

const toneMap: Record<ReservationStatus, "emerald" | "gold" | "amber" | "danger" | "muted"> = {
  CONFIRMED: "gold",
  CHECKING_IN: "amber",
  CHECKED_IN: "emerald",
  CHECKED_OUT: "muted",
  CANCELLED: "danger",
  NO_SHOW: "danger",
};

const tabs = ["All", "Arrivals", "In-house", "Departures", "Cancelled"] as const;
type Tab = (typeof tabs)[number];

function nights(checkIn: string, checkOut: string) {
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function matchesTab(r: Reservation, tab: Tab, today: string) {
  switch (tab) {
    case "Arrivals":
      return (
        (r.status === "CONFIRMED" || r.status === "CHECKING_IN") && new Date(r.checkIn).toDateString() === today
      );
    case "In-house":
      return r.status === "CHECKED_IN";
    case "Departures":
      return r.status === "CHECKED_IN" && new Date(r.checkOut).toDateString() === today;
    case "Cancelled":
      return r.status === "CANCELLED" || r.status === "NO_SHOW";
    default:
      return true;
  }
}

function Reservations() {
  const [tab, setTab] = useState<Tab>("All");
  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();

  const reservations = useQuery({
    queryKey: ["reservations", selectedPropertyId],
    queryFn: () => listReservations(selectedPropertyId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["reservations"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const startCheckIn = useMutation({ mutationFn: beginCheckIn, onSuccess: invalidate, onError });
  const checkIn = useMutation({ mutationFn: (id: string) => checkInReservation(id), onSuccess: invalidate, onError });
  const checkOut = useMutation({ mutationFn: checkOutReservation, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelReservation, onSuccess: invalidate, onError });
  const noShow = useMutation({ mutationFn: markNoShow, onSuccess: invalidate, onError });

  const today = new Date().toDateString();
  const all = reservations.data ?? [];

  const stats = useMemo(
    () => ({
      arrivingToday: all.filter((r) => matchesTab(r, "Arrivals", today)).length,
      inHouse: all.filter((r) => r.status === "CHECKED_IN").length,
      departingToday: all.filter((r) => matchesTab(r, "Departures", today)).length,
      cancelled: all.filter((r) => matchesTab(r, "Cancelled", today)).length,
    }),
    [all, today],
  );

  const filtered = all.filter((r) => matchesTab(r, tab, today));

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Front office"
        title="Reservations"
        description="All bookings across every channel. Filter by status to focus on what needs attention."
        actions={<NewReservationDialog />}
      />

      <div className="grid gap-3 md:grid-cols-4">
        {[
          { label: "Arriving today", value: stats.arrivingToday },
          { label: "In-house", value: stats.inHouse },
          { label: "Departing today", value: stats.departingToday },
          { label: "Cancelled / no-show", value: stats.cancelled },
        ].map((s) => (
          <GlassPanel key={s.label} className="p-4">
            <div className="text-eyebrow">{s.label}</div>
            <div className="mt-1 font-display text-2xl font-medium tabular-nums">{s.value}</div>
          </GlassPanel>
        ))}
      </div>

      <GlassPanel className="mt-8 overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border p-4">
          <div className="flex gap-1 rounded-md bg-muted p-1 ring-1 ring-border">
            {tabs.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cn(
                  "rounded px-3 py-1 text-[11px] font-medium",
                  t === tab ? "bg-muted/70 text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="ml-auto text-[10px] uppercase tracking-widest text-muted-foreground">
            {filtered.length} results
          </div>
        </div>

        {reservations.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : filtered.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">No reservations in this view.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Room</th>
                  <th className="px-4 py-3">Check-in</th>
                  <th className="px-4 py-3">Check-out</th>
                  <th className="px-4 py-3">Nights</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Est. total</th>
                  <th className="w-10 px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filtered.map((r) => {
                  const n = nights(r.checkIn, r.checkOut);
                  const basePrice = Number(r.room?.roomType?.basePrice ?? 0);
                  return (
                    <tr key={r.id} className="transition-colors hover:bg-muted">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-[10px] font-medium ring-1 ring-border">
                            {(r.guest?.name ?? "?")
                              .split(" ")
                              .map((s) => s[0])
                              .slice(0, 2)
                              .join("")}
                          </div>
                          <div>
                            <div className="font-medium">{r.guest?.name}</div>
                            <div className="text-[11px] text-muted-foreground">{r.room?.roomType?.name}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium">{r.room?.label}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(r.checkIn)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(r.checkOut)}</td>
                      <td className="px-4 py-3 tabular-nums">{n}</td>
                      <td className="px-4 py-3 text-muted-foreground">{r.source.replace("_", " ")}</td>
                      <td className="px-4 py-3">
                        <StatusPill tone={toneMap[r.status]}>{r.status.replace("_", " ")}</StatusPill>
                      </td>
                      <td className="px-4 py-3 text-right font-display tabular-nums">
                        {currency(basePrice * n)}
                      </td>
                      <td className="px-4 py-3">
                        <DropdownMenu>
                          <DropdownMenuTrigger className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                            <MoreHorizontal className="h-4 w-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {r.status === "CONFIRMED" && (
                              <>
                                <DropdownMenuItem onClick={() => startCheckIn.mutate(r.id)}>
                                  Start check-in
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => checkIn.mutate(r.id)}>
                                  Check in
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => noShow.mutate(r.id)}>
                                  Mark no-show
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => cancel.mutate(r.id)}>
                                  Cancel
                                </DropdownMenuItem>
                              </>
                            )}
                            {r.status === "CHECKING_IN" && (
                              <>
                                <DropdownMenuItem onClick={() => checkIn.mutate(r.id)}>
                                  Complete check-in
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => cancel.mutate(r.id)}>
                                  Cancel
                                </DropdownMenuItem>
                              </>
                            )}
                            {r.status === "CHECKED_IN" && (
                              <DropdownMenuItem onClick={() => checkOut.mutate(r.id)}>
                                Check out
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
