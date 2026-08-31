import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarRange, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listTrainers } from "@/lib/api/gymTrainers";
import {
  listClasses,
  createClass,
  deleteClass,
  bookClass,
  markClassAttended,
  markClassNoShow,
  cancelClassBooking,
} from "@/lib/api/gymClasses";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/gym/classes")({
  head: () => ({ meta: [{ title: "Classes — Gym" }, { name: "robots", content: "noindex" }] }),
  component: ClassesPage,
});

function ClassesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const trainers = useQuery({ queryKey: ["gym", "trainers", filterPropertyId], queryFn: listTrainers, enabled: isReady });
  const classes = useQuery({ queryKey: ["gym", "classes", filterPropertyId], queryFn: listClasses, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["gym", "classes"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [name, setName] = useState("");
  const [trainerId, setTrainerId] = useState("");
  const [capacity, setCapacity] = useState("10");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [bookGuestName, setBookGuestName] = useState<Record<string, string>>({});

  const create = useMutation({
    mutationFn: () =>
      createClass({
        name,
        trainerId: trainerId || undefined,
        capacity: Number(capacity) || 10,
        startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
      }),
    onSuccess: () => {
      toast.success("Class scheduled");
      setName("");
      setTrainerId("");
      setCapacity("10");
      setStartTime("");
      setEndTime("");
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteClass(id),
    onSuccess: () => {
      toast.success("Class removed");
      invalidate();
    },
    onError,
  });
  const book = useMutation({
    mutationFn: ({ id, guestName }: { id: string; guestName: string }) => bookClass(id, { guestName: guestName || undefined }),
    onSuccess: () => {
      toast.success("Booked");
      invalidate();
    },
    onError,
  });
  const attended = useMutation({ mutationFn: markClassAttended, onSuccess: invalidate, onError });
  const noShow = useMutation({ mutationFn: markClassNoShow, onSuccess: invalidate, onError });
  const cancelBooking = useMutation({ mutationFn: cancelClassBooking, onSuccess: invalidate, onError });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const trainerRows = trainers.data ?? [];
  const classRows = classes.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <CalendarRange className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Classes</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Scheduled classes with a fixed capacity — bookings stop once a class is full.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New class">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !startTime || !endTime) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Sunrise Yoga" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Trainer (optional)</span>
              <select value={trainerId} onChange={(e) => setTrainerId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Unassigned</option>
                {trainerRows.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Capacity</span>
              <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Start</span>
                <input type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">End</span>
                <input type="datetime-local" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm" />
              </label>
            </div>
            <button type="submit" disabled={create.isPending || !name.trim() || !startTime || !endTime} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Schedule class
            </button>
          </form>
        </Panel>

        <Panel title="Classes">
          {classes.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : classRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No classes scheduled yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {classRows.map((c) => {
                const activeBookings = (c.bookings ?? []).filter((b) => b.status !== "CANCELLED");
                const full = activeBookings.length >= c.capacity;
                return (
                  <div key={c.id} className="p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="font-medium">{c.name} {c.trainer && `— ${c.trainer.name}`}</div>
                        <div className="text-[11px] text-subtle">
                          {new Date(c.startTime).toLocaleString()} · {activeBookings.length}/{c.capacity} booked
                        </div>
                      </div>
                      <button onClick={() => remove.mutate(c.id)} className="text-subtle hover:text-destructive">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {activeBookings.length > 0 && (
                      <ul className="mt-2 grid gap-1 pl-2">
                        {activeBookings.map((b) => (
                          <li key={b.id} className="flex items-center justify-between text-xs text-subtle">
                            <span>
                              {b.guestName ?? b.guest?.name ?? b.member?.fullName ?? "Guest"} — {b.status}
                            </span>
                            {b.status === "BOOKED" && (
                              <span className="flex gap-2">
                                <button onClick={() => attended.mutate(b.id)} className="text-primary hover:underline">
                                  attended
                                </button>
                                <button onClick={() => noShow.mutate(b.id)} className="hover:underline">
                                  no-show
                                </button>
                                <button onClick={() => cancelBooking.mutate(b.id)} className="text-destructive hover:underline">
                                  cancel
                                </button>
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        value={bookGuestName[c.id] ?? ""}
                        onChange={(e) => setBookGuestName((prev) => ({ ...prev, [c.id]: e.target.value }))}
                        placeholder="Guest name"
                        disabled={full}
                        className="border border-hairline bg-background px-2 py-1 text-xs disabled:opacity-40"
                      />
                      <button
                        onClick={() => book.mutate({ id: c.id, guestName: bookGuestName[c.id] ?? "" })}
                        disabled={full || book.isPending}
                        className="btn-ghost text-xs disabled:opacity-40"
                      >
                        {full ? "Full" : "Book"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
