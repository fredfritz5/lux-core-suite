import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck, Loader2, MoreHorizontal, Plus } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { GuestCredentialsDialog } from "@/components/ops/GuestCredentialsDialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  activateGuestPortal,
  beginCheckIn,
  cancelReservation,
  checkInReservation,
  checkOutReservation,
  createReservation,
  deactivateGuestPortal,
  listReservations,
  markNoShow,
  type ActivateGuestPortalResult,
} from "@/lib/api/reservations";
import { listProperties, listRooms } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import type { Reservation, ReservationStatus } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/reservations")({
  head: () => ({
    meta: [{ title: "Reservations — Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <PropertyProvider>
      <ReservationsPage />
    </PropertyProvider>
  ),
});

const STATUS_TONE: Record<ReservationStatus, string> = {
  CONFIRMED: "bg-stone text-foreground",
  CHECKING_IN: "bg-primary/15 text-primary",
  CHECKED_IN: "bg-primary text-primary-foreground",
  CHECKED_OUT: "bg-hairline text-subtle",
  CANCELLED: "bg-destructive/15 text-destructive",
  NO_SHOW: "bg-destructive/15 text-destructive",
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
        (r.status === "CONFIRMED" || r.status === "CHECKING_IN") &&
        new Date(r.checkIn).toDateString() === today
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

function ReservationsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "FRONT_DESK"]);
  const { filterPropertyId } = usePropertyContext();
  const [tab, setTab] = useState<Tab>("All");
  const [credentials, setCredentials] = useState<ActivateGuestPortalResult | null>(null);
  const queryClient = useQueryClient();

  const reservations = useQuery({
    queryKey: ["reservations", filterPropertyId],
    queryFn: () => listReservations(filterPropertyId),
    enabled: isReady,
  });

  // Check-in/check-out/cancel/no-show all change a room's status too, now
  // synchronously on the backend — invalidating rooms alongside
  // reservations means the room board reflects that immediately.
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["reservations"] });
    queryClient.invalidateQueries({ queryKey: ["rooms"] });
  };
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const startCheckIn = useMutation({ mutationFn: beginCheckIn, onSuccess: invalidate, onError });
  const checkIn = useMutation({
    mutationFn: (id: string) => checkInReservation(id),
    onSuccess: invalidate,
    onError,
  });
  const checkOut = useMutation({ mutationFn: checkOutReservation, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelReservation, onSuccess: invalidate, onError });
  const noShow = useMutation({ mutationFn: markNoShow, onSuccess: invalidate, onError });
  const activatePortal = useMutation({
    mutationFn: activateGuestPortal,
    onSuccess: (result) => {
      invalidate();
      setCredentials(result);
    },
    onError,
  });
  const deactivatePortal = useMutation({
    mutationFn: deactivateGuestPortal,
    onSuccess: () => {
      invalidate();
      toast.success("Guest portal access deactivated");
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

  const today = new Date().toDateString();
  const all = reservations.data ?? [];
  const filtered = all.filter((r) => matchesTab(r, tab, today));

  const stats = {
    arrivingToday: all.filter((r) => matchesTab(r, "Arrivals", today)).length,
    inHouse: all.filter((r) => r.status === "CHECKED_IN").length,
    departingToday: all.filter((r) => matchesTab(r, "Departures", today)).length,
    cancelled: all.filter((r) => matchesTab(r, "Cancelled", today)).length,
  };

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <CalendarCheck className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Reservations</h1>
        </div>
        <div className="flex items-center gap-3">
          <PropertySwitcher />
          <NewReservationDialog onCreated={invalidate} />
        </div>
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-4">
        <StatCard label="Arriving today" value={String(stats.arrivingToday)} tone="primary" />
        <StatCard label="In-house" value={String(stats.inHouse)} />
        <StatCard label="Departing today" value={String(stats.departingToday)} />
        <StatCard label="Cancelled / no-show" value={String(stats.cancelled)} tone="dark" />
      </div>

      <div className="mt-8">
        <Panel
          title={`Reservations · ${filtered.length}`}
          action={
            <div className="flex gap-1 border border-hairline p-1">
              {tabs.map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`px-3 py-1 text-[11px] font-medium transition ${
                    t === tab ? "bg-stone text-foreground" : "text-subtle hover:text-foreground"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          }
        >
          {reservations.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No reservations in this view.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Guest</th>
                    <th className="px-6 py-3">Room</th>
                    <th className="px-6 py-3">Check-in</th>
                    <th className="px-6 py-3">Check-out</th>
                    <th className="px-6 py-3">Nights</th>
                    <th className="px-6 py-3">Source</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Est. total</th>
                    <th className="w-10 px-6 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {filtered.map((r) => {
                    const n = nights(r.checkIn, r.checkOut);
                    const basePrice = Number(r.room?.roomType?.basePrice ?? 0);
                    return (
                      <tr key={r.id} className="hover:bg-stone/60 transition">
                        <td className="px-6 py-3">
                          <div className="flex items-center gap-3">
                            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-stone text-[10px] font-medium">
                              {(r.guest?.name ?? "?")
                                .split(" ")
                                .map((s) => s[0])
                                .slice(0, 2)
                                .join("")}
                            </div>
                            <div>
                              <div className="font-medium">{r.guest?.name}</div>
                              <div className="text-[11px] text-subtle">
                                {r.room?.roomType?.name}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-3 font-medium">{r.room?.label}</td>
                        <td className="px-6 py-3 text-subtle">
                          {new Date(r.checkIn).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-3 text-subtle">
                          {new Date(r.checkOut).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-3 tabular-nums">{n}</td>
                        <td className="px-6 py-3 text-subtle">{r.source.replace(/_/g, " ")}</td>
                        <td className="px-6 py-3">
                          <span
                            className={`inline-block px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[r.status]}`}
                          >
                            {r.status.replace(/_/g, " ")}
                          </span>
                        </td>
                        <td className="px-6 py-3 text-right font-semibold tabular-nums">
                          {currency(basePrice * n)}
                        </td>
                        <td className="px-6 py-3">
                          <DropdownMenu>
                            <DropdownMenuTrigger className="p-1.5 text-subtle hover:bg-stone hover:text-foreground">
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
                                <>
                                  {r.guest?.portalActive ? (
                                    <DropdownMenuItem onClick={() => deactivatePortal.mutate(r.id)}>
                                      Deactivate guest portal
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem onClick={() => activatePortal.mutate(r.id)}>
                                      {r.guest?.portalActivatedAt
                                        ? "Reactivate guest portal"
                                        : "Activate guest portal"}
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem onClick={() => checkOut.mutate(r.id)}>
                                    Check out
                                  </DropdownMenuItem>
                                </>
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
        </Panel>
      </div>

      {credentials && (
        <GuestCredentialsDialog result={credentials} onClose={() => setCredentials(null)} />
      )}
    </OpsShell>
  );
}

function NewReservationDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");

  // Deliberately its own property picker, not the page-level filter —
  // that filter defaults to "All properties" (and, for a single-property
  // tenant, never even shows a switcher to change it), so borrowing it
  // here meant a reservation could never actually be created: propertyId
  // would always be empty and there'd be no way to tell why.
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  useEffect(() => {
    if (open && !propertyId && properties.data?.length === 1) {
      setPropertyId(properties.data[0].id);
    }
  }, [open, propertyId, properties.data]);

  const rooms = useQuery({
    queryKey: ["rooms", propertyId],
    queryFn: () => listRooms(propertyId || undefined),
    enabled: open && Boolean(propertyId),
  });
  const availableRooms = useMemo(
    () => (rooms.data ?? []).filter((r) => r.status === "READY" || r.status === "OCCUPIED"),
    [rooms.data],
  );

  const create = useMutation({
    mutationFn: createReservation,
    onSuccess: () => {
      toast.success("Reservation created");
      onCreated();
      setOpen(false);
      setPropertyId("");
      setRoomId("");
      setName("");
      setPhone("");
      setEmail("");
      setCheckIn("");
      setCheckOut("");
    },
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not create reservation."),
  });

  const submit = () => {
    if (!propertyId || !roomId || !name || !email || !checkIn || !checkOut) {
      toast.error("Fill in property, room, guest name, email, and both dates.");
      return;
    }
    create.mutate({
      propertyId,
      roomId,
      guest: { name, phone: phone || undefined, email },
      checkIn,
      checkOut,
      source: "WALK_IN",
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New reservation
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-sans">New reservation</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          {(properties.data?.length ?? 0) > 1 && (
            <div>
              <Label>Property</Label>
              <Select
                value={propertyId}
                onValueChange={(v) => {
                  setPropertyId(v);
                  setRoomId("");
                }}
              >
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
          )}
          <div>
            <Label>Room</Label>
            <Select value={roomId} onValueChange={setRoomId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue
                  placeholder={
                    !propertyId
                      ? "Select a property first"
                      : rooms.isLoading
                        ? "Loading rooms…"
                        : "Select a room"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {availableRooms.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.label} · {r.roomType?.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Check-in</Label>
              <Input
                type="date"
                className="mt-1.5"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
              />
            </div>
            <div>
              <Label>Check-out</Label>
              <Input
                type="date"
                className="mt-1.5"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label>Guest name</Label>
            <Input
              className="mt-1.5"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Doe"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Phone (optional)</Label>
              <Input className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <Label>Email</Label>
              <Input
                required
                type="email"
                className="mt-1.5"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Needed for guest portal access"
              />
            </div>
          </div>
          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create reservation"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
