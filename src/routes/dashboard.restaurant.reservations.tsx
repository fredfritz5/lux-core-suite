import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck, Loader2, Plus, UtensilsCrossed } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listDiningAreas, listTables } from "@/lib/api/restaurant";
import {
  listTableReservations,
  createTableReservation,
  cancelTableReservation,
  markTableReservationNoShow,
  completeTableReservation,
  type TableReservation,
  type TableReservationStatus,
} from "@/lib/api/restaurantReservations";
import { ApiError } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/dashboard/restaurant/reservations")({
  head: () => ({ meta: [{ title: "Reservations — Restaurant" }, { name: "robots", content: "noindex" }] }),
  component: ReservationsPage,
});

const STATUS_TONE: Record<TableReservationStatus, string> = {
  CONFIRMED: "bg-primary/15 text-primary",
  SEATED: "bg-primary text-primary-foreground",
  COMPLETED: "bg-hairline text-subtle",
  CANCELLED: "bg-destructive/15 text-destructive",
  NO_SHOW: "bg-amber-500/15 text-amber-600",
};

function ReservationsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "FRONT_DESK"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const reservations = useQuery({
    queryKey: ["restaurant", "table-reservations", filterPropertyId],
    queryFn: listTableReservations,
    enabled: isReady,
  });
  const tables = useQuery({ queryKey: ["restaurant", "tables", filterPropertyId], queryFn: () => listTables(), enabled: isReady });
  const areas = useQuery({ queryKey: ["restaurant", "dining-areas", filterPropertyId], queryFn: listDiningAreas, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["restaurant", "table-reservations"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const cancel = useMutation({ mutationFn: cancelTableReservation, onSuccess: invalidate, onError });
  const noShow = useMutation({ mutationFn: markTableReservationNoShow, onSuccess: invalidate, onError });
  const complete = useMutation({ mutationFn: completeTableReservation, onSuccess: invalidate, onError });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const rows = (reservations.data ?? []).filter((r) => r.status !== "CANCELLED" && r.status !== "COMPLETED");
  const past = (reservations.data ?? []).filter((r) => r.status === "CANCELLED" || r.status === "COMPLETED").slice(0, 20);

  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CalendarCheck className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Reservations</h1>
        </div>
        <NewReservationDialog tables={tables.data ?? []} areas={areas.data ?? []} onCreated={invalidate} />
      </div>
      <p className="mt-2 text-sm text-subtle">
        A real future-dated table booking — a table's live floor status (Available/Occupied/Cleaning) is separate and
        unaffected by these.
      </p>

      <div className="mt-8 grid gap-6">
        <Panel title="Upcoming">
          {reservations.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No upcoming reservations.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">
                      {r.guestName} · party of {r.partySize}
                    </div>
                    <div className="text-[11px] text-subtle">
                      {formatDate(r.startsAt, "MMM d, yyyy · h:mm a")} · Table {r.table?.name}
                      {r.phone && ` · ${r.phone}`}
                      {r.notes && ` · ${r.notes}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[r.status]}`}>{r.status}</span>
                    {r.status === "CONFIRMED" && (
                      <>
                        <Link
                          to="/dashboard/kitchen"
                          search={{ tableId: r.tableId, reservationId: r.id }}
                          className="btn-primary text-[11px] px-2 py-1"
                        >
                          <UtensilsCrossed className="h-3.5 w-3.5" /> Seat
                        </Link>
                        <button onClick={() => noShow.mutate(r.id)} className="btn-ghost text-[11px] px-2 py-1">
                          No-show
                        </button>
                        <button onClick={() => cancel.mutate(r.id)} className="btn-ghost text-[11px] px-2 py-1 text-destructive">
                          Cancel
                        </button>
                      </>
                    )}
                    {r.status === "SEATED" && (
                      <button onClick={() => complete.mutate(r.id)} className="btn-primary text-[11px] px-2 py-1">
                        Complete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {past.length > 0 && (
          <Panel title="Recent history">
            <div className="divide-y divide-hairline">
              {past.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-4 p-3 text-sm">
                  <div>
                    <span className="font-medium">{r.guestName}</span>
                    <span className="text-[11px] text-subtle"> · {formatDate(r.startsAt, "MMM d, yyyy · h:mm a")} · Table {r.table?.name}</span>
                  </div>
                  <span className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[r.status]}`}>{r.status}</span>
                </div>
              ))}
            </div>
          </Panel>
        )}
      </div>
    </OpsShell>
  );
}

function NewReservationDialog({
  tables,
  areas,
  onCreated,
}: {
  tables: { id: string; name: string; diningAreaId: string; capacity: number }[];
  areas: { id: string; name: string }[];
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [tableId, setTableId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [phone, setPhone] = useState("");
  const [partySize, setPartySize] = useState("2");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [notes, setNotes] = useState("");

  const reset = () => {
    setTableId("");
    setGuestName("");
    setPhone("");
    setPartySize("2");
    setDate("");
    setTime("");
    setNotes("");
  };

  const create = useMutation({
    mutationFn: () =>
      createTableReservation({
        tableId,
        guestName,
        phone: phone || undefined,
        partySize: Number(partySize),
        startsAt: new Date(`${date}T${time}`).toISOString(),
        notes: notes || undefined,
      }),
    onSuccess: () => {
      toast.success("Reservation booked");
      onCreated();
      setOpen(false);
      reset();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not book that reservation."),
  });

  const canSubmit = tableId && guestName.trim() && partySize && date && time;

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) reset(); }}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New reservation
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Book a table</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Table</Label>
            <select value={tableId} onChange={(e) => setTableId(e.target.value)} className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm">
              <option value="">Select a table</option>
              {tables.map((t) => {
                const area = areas.find((a) => a.id === t.diningAreaId);
                return (
                  <option key={t.id} value={t.id}>
                    {area ? `${area.name} — ${t.name}` : t.name} (seats {t.capacity})
                  </option>
                );
              })}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Guest name</Label>
              <Input className="mt-1.5" value={guestName} onChange={(e) => setGuestName(e.target.value)} />
            </div>
            <div>
              <Label>Phone (optional)</Label>
              <Input className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07..." />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Party size</Label>
              <Input type="number" min={1} className="mt-1.5" value={partySize} onChange={(e) => setPartySize(e.target.value)} />
            </div>
            <div>
              <Label>Date</Label>
              <Input type="date" className="mt-1.5" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <Label>Time</Label>
              <Input type="time" className="mt-1.5" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Notes (optional)</Label>
            <Input className="mt-1.5" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Window seat, allergy, ..." />
          </div>
          <button onClick={() => create.mutate()} disabled={!canSubmit || create.isPending} className="btn-primary mt-2 justify-center disabled:opacity-50">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Book table"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
