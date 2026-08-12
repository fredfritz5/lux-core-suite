import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Search, Users } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createGuest, listGuests } from "@/lib/api/guests";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/guests")({
  head: () => ({ meta: [{ title: "Guests — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <PropertyProvider>
      <GuestsPage />
    </PropertyProvider>
  ),
});

function GuestsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "FRONT_DESK"]);
  const { filterPropertyId } = usePropertyContext();
  const [query, setQuery] = useState("");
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
  const withReservations = all.filter((g) => (g.reservations?.length ?? 0) > 0).length;
  const filtered = all.filter((g) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      g.name.toLowerCase().includes(q) ||
      (g.phone ?? "").toLowerCase().includes(q) ||
      (g.email ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Guests</h1>
        </div>
        <div className="flex items-center gap-3">
          <PropertySwitcher />
          <NewGuestDialog
            onCreated={() => queryClient.invalidateQueries({ queryKey: ["guests"] })}
          />
        </div>
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <StatCard label="Total guests" value={String(all.length)} tone="primary" />
        <StatCard label="With email on file" value={String(withEmail)} />
        <StatCard label="With reservation history" value={String(withReservations)} />
      </div>

      <div className="mt-8">
        <Panel
          title={`Directory · ${filtered.length}`}
          action={
            <div className="flex items-center gap-2 border border-hairline px-3 h-9 w-64">
              <Search className="h-3.5 w-3.5 text-subtle" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, phone, email…"
                className="bg-transparent outline-none text-sm flex-1"
              />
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
            <div className="overflow-x-auto">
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
                    <tr key={g.id} className="hover:bg-stone/60 transition">
                      <td className="px-6 py-3">
                        <div className="flex items-center gap-3">
                          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-stone text-[10px] font-medium">
                            {g.name
                              .split(" ")
                              .map((s) => s[0])
                              .slice(0, 2)
                              .join("")}
                          </div>
                          <div className="font-medium">{g.name}</div>
                        </div>
                      </td>
                      <td className="px-6 py-3 text-subtle">{g.phone ?? "—"}</td>
                      <td className="px-6 py-3 text-subtle">{g.email ?? "—"}</td>
                      <td className="px-6 py-3 text-subtle">
                        {new Date(g.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-3 text-right tabular-nums">
                        {g.reservations?.length ?? 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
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
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not add guest."),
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
              <Label>Email (optional)</Label>
              <Input
                type="email"
                className="mt-1.5"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add guest"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
