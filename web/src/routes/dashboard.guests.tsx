import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Search, Users } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCapabilities } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import { usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createGuest, getGuest, listGuests, updateGuest } from "@/lib/api/guests";
import { useNavForRole } from "@/lib/role-nav";
import type { Guest } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/guests")({
  head: () => ({ meta: [{ title: "Guests | Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => <GuestsPage />,
});

function GuestsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  // WP-8A2 — viewing needs guests.view (route registry); creating and
  // editing need guests.manage server-side (POST/PATCH /guests).
  const canManageGuests = canPerform(useCapabilities(), "guest.manage");
  const { filterPropertyId } = usePropertyContext();
  const [query, setQuery] = useState("");
  const [returningOnly, setReturningOnly] = useState(false);
  const [sortByStays, setSortByStays] = useState(false);
  const [openGuestId, setOpenGuestId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const guests = useQuery({
    queryKey: ["guests", filterPropertyId],
    queryFn: () => listGuests(filterPropertyId),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = guests.data ?? [];
  const withEmail = all.filter((g) => g.email).length;
  const returning = all.filter((g) => (g.reservationCount ?? 0) > 1).length;
  const filtered = all
    .filter((g) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        (g.phone ?? "").toLowerCase().includes(q) ||
        (g.email ?? "").toLowerCase().includes(q)
      );
    })
    .filter((g) => !returningOnly || (g.reservationCount ?? 0) > 1)
    .sort((a, b) => (sortByStays ? (b.reservationCount ?? 0) - (a.reservationCount ?? 0) : 0));

  return (
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Guests</h1>
        </div>
        <div className="flex items-center gap-3">
          {canManageGuests && <NewGuestDialog onCreated={() => queryClient.invalidateQueries({ queryKey: ["guests"] })} />}
        </div>
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <StatCard label="Total guests" value={String(all.length)} tone="primary" />
        <StatCard label="With email on file" value={String(withEmail)} />
        <StatCard label="Returning guests" value={String(returning)} />
      </div>

      <div className="mt-8">
        <Panel
          title={`Directory · ${filtered.length}`}
          action={
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-subtle">
                <input type="checkbox" checked={returningOnly} onChange={(e) => setReturningOnly(e.target.checked)} />
                Returning only
              </label>
              <button
                type="button"
                onClick={() => setSortByStays((s) => !s)}
                className={`text-xs px-2 py-1 border border-hairline ${sortByStays ? "bg-stone text-foreground" : "text-subtle"}`}
              >
                Sort by stays
              </button>
              <div className="flex items-center gap-2 border border-hairline px-3 h-9 w-64">
                <Search className="h-3.5 w-3.5 text-subtle" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name, phone, email…"
                  className="bg-transparent outline-none text-sm flex-1"
                />
              </div>
            </div>
          }
        >
          {guests.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No guests match this search.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Guest</th>
                    <th className="px-6 py-3">Phone</th>
                    <th className="px-6 py-3">Email</th>
                    <th className="px-6 py-3">Guest since</th>
                    <th className="px-6 py-3 text-right">Reservations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {filtered.map((g) => (
                    <tr key={g.id} onClick={() => setOpenGuestId(g.id)} className="hover:bg-stone/60 transition cursor-pointer">
                      <td className="px-6 py-3">
                        <div className="flex items-center gap-3">
                          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-stone text-[10px] font-medium">
                            {g.name.split(" ").map((s) => s[0]).slice(0, 2).join("")}
                          </div>
                          <div className="font-medium">{g.name}</div>
                          {(g.reservationCount ?? 0) > 1 && (
                            <span className="px-1.5 py-0.5 text-[10px] uppercase tracking-wide bg-primary/15 text-primary">Returning</span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-3 text-subtle">{g.phone ?? "–"}</td>
                      <td className="px-6 py-3 text-subtle">{g.email ?? "–"}</td>
                      <td className="px-6 py-3 text-subtle">{new Date(g.createdAt).toLocaleDateString()}</td>
                      <td className="px-6 py-3 text-right tabular-nums">{g.reservationCount ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {openGuestId && <GuestDetailDialog guestId={openGuestId} onClose={() => setOpenGuestId(null)} />}
    </OpsShell>
  );
}

function GuestDetailDialog({ guestId, onClose }: { guestId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const guest = useQuery({ queryKey: ["guests", "detail", guestId], queryFn: () => getGuest(guestId) });
  const [editing, setEditing] = useState(false);
  const canManageGuests = canPerform(useCapabilities(), "guest.manage");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  const startEditing = (g: Guest) => {
    setName(g.name);
    setPhone(g.phone ?? "");
    setEmail(g.email ?? "");
    setEditing(true);
  };

  const save = useMutation({
    mutationFn: () => updateGuest(guestId, { name, phone: phone || undefined, email: email || undefined }),
    onSuccess: () => {
      toast.success("Guest profile updated");
      queryClient.invalidateQueries({ queryKey: ["guests"] });
      setEditing(false);
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not update this guest."),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        {guest.isLoading || !guest.data ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-subtle" />
          </div>
        ) : editing ? (
          <>
            <DialogHeader>
              <DialogTitle className="font-sans">Edit: {guest.data.name}</DialogTitle>
            </DialogHeader>
            <div className="grid gap-4">
              <div>
                <Label>Name</Label>
                <Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Phone</Label>
                  <Input className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
                <div>
                  <Label>Email</Label>
                  <Input type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => setEditing(false)} className="btn-ghost">
                  Cancel
                </button>
                <button onClick={() => save.mutate()} disabled={save.isPending} className="btn-primary justify-center flex-1">
                  {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save changes"}
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-sans">{guest.data.name}</DialogTitle>
            </DialogHeader>
            <div className="flex items-center justify-between">
              <div className="text-sm text-subtle">
                {guest.data.phone ?? "No phone on file"} · {guest.data.email ?? "No email on file"}
              </div>
              {canManageGuests && (
              <button onClick={() => startEditing(guest.data!)} className="btn-ghost text-xs">
                Edit
              </button>
              )}
            </div>

            <div className="mt-4">
              <div className="text-[11px] uppercase tracking-wide text-subtle">
                Stay history · {guest.data.reservations?.length ?? 0}
              </div>
              {(guest.data.reservations?.length ?? 0) === 0 ? (
                <p className="mt-3 text-sm text-subtle">No stays on record yet.</p>
              ) : (
                <ul className="mt-3 max-h-72 overflow-y-auto divide-y divide-hairline">
                  {guest.data.reservations!.map((r) => (
                    <li key={r.id} className="py-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-sm font-medium">
                          {r.room?.roomType?.name ?? "Room"} {r.room?.label ? `· Room ${r.room.label}` : ""}
                        </div>
                        <span className="text-[10px] uppercase tracking-wide text-subtle">{r.status}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-subtle">
                        {new Date(r.checkIn).toLocaleDateString()} → {new Date(r.checkOut).toLocaleDateString()}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function NewGuestDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  const create = useMutation({
    mutationFn: createGuest,
    onSuccess: () => {
      toast.success("Guest added");
      onCreated();
      setOpen(false);
      setName("");
      setPhone("");
      setEmail("");
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not add guest."),
  });

  const submit = () => {
    if (!name.trim()) {
      toast.error("Guest name is required.");
      return;
    }
    create.mutate({ name: name.trim(), phone: phone || undefined, email: email || undefined });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New guest
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New guest</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Name</Label>
            <Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Phone (optional)</Label>
              <Input className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <Label>Email (optional)</Label>
              <Input type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add guest"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
