import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BedDouble, Loader2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { listMyCompletedRooms, listMyRooms, reportRoomProblem, startMyCleaning, submitMyRoomForInspection, type MyRoom, type RoomStatus } from "@/lib/api/myWork";

// P3-04 - My Rooms: a room attendant's own list, for a phone. Only the rooms assigned to the signed-in person at this branch
// (the server decides - no staff id is sent), with room facts only: no guest, booking, bill or payment information. The
// attendant cleans and SENDS FOR INSPECTION; passing or failing the inspection stays with a supervisor.
export const Route = createFileRoute("/dashboard/my-rooms")({
  head: () => ({ meta: [{ title: "My Rooms" }, { name: "robots", content: "noindex" }] }),
  component: () => <MyRoomsPage />,
});

const STATUS_TEXT: Record<RoomStatus, { text: string; tone: string }> = {
  DIRTY: { text: "Needs cleaning", tone: "bg-amber-100 text-amber-900" },
  CLEANING: { text: "Cleaning in progress", tone: "bg-sky-100 text-sky-900" },
  INSPECTION: { text: "Waiting for the supervisor to inspect", tone: "bg-violet-100 text-violet-900" },
  READY: { text: "Clean and ready", tone: "bg-emerald-100 text-emerald-900" },
  OCCUPIED: { text: "Guest in the room", tone: "bg-stone-200 text-stone-800" },
  OUT_OF_SERVICE: { text: "Out of service", tone: "bg-stone-200 text-stone-800" },
  OUT_OF_ORDER: { text: "Out of order (broken)", tone: "bg-destructive/10 text-destructive" },
};
const RANK: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");

function MyRoomsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const qc = useQueryClient();
  const rooms = useQuery({ queryKey: ["my-rooms"], queryFn: listMyRooms, enabled: isReady, refetchInterval: 30_000 });
  const done = useQuery({ queryKey: ["my-rooms-done"], queryFn: listMyCompletedRooms, enabled: isReady });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["my-rooms"] });
    qc.invalidateQueries({ queryKey: ["my-rooms-done"] });
  };

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }
  const list = [...(rooms.data ?? [])].sort((a, b) => (RANK[a.priority ?? "MEDIUM"] ?? 2) - (RANK[b.priority ?? "MEDIUM"] ?? 2) || (a.floor ?? "").localeCompare(b.floor ?? "") || a.label.localeCompare(b.label));
  const todo = list.filter((r) => r.status === "DIRTY").length;
  const going = list.filter((r) => r.status === "CLEANING").length;
  const waiting = list.filter((r) => r.status === "INSPECTION").length;

  return (
    <OpsShell brand="Hospitality" role={`My Rooms · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <BedDouble className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">My Rooms</h1>
      </div>
      <p className="mt-1 text-sm text-subtle" data-testid="rooms-summary">{todo} to clean · {going} in progress · {waiting} waiting for inspection</p>

      {rooms.isLoading ? (
        <div className="mt-8 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
      ) : rooms.error ? (
        <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="rooms-error">{errText(rooms.error)}</p>
      ) : list.length === 0 ? (
        <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="no-rooms">No rooms are assigned to you right now.</p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="room-cards">
          {list.map((r) => <RoomCard key={r.id} room={r} onChanged={refresh} />)}
        </ul>
      )}

      {(done.data ?? []).length > 0 && (
        <div className="mt-8">
          <h2 className="text-sm font-semibold">Finished in the last 24 hours</h2>
          <ul className="mt-2 grid gap-1 text-sm text-subtle" data-testid="done-list">
            {done.data!.map((d) => <li key={d.roomId + d.completedAt}>Room {d.label} · {new Date(d.completedAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</li>)}
          </ul>
        </div>
      )}
    </OpsShell>
  );
}

function RoomCard({ room, onChanged }: { room: MyRoom; onChanged: () => void }) {
  const [reporting, setReporting] = useState(false);
  const [text, setText] = useState("");
  const [urgent, setUrgent] = useState(false);
  const act = useMutation({
    mutationFn: (kind: "start" | "submit") => (kind === "start" ? startMyCleaning(room.id) : submitMyRoomForInspection(room.id)),
    onSuccess: (_d, kind) => { toast.success(kind === "start" ? `Room ${room.label}: cleaning started` : `Room ${room.label} sent for inspection`); onChanged(); },
    onError: (e: unknown) => { toast.error(errText(e)); onChanged(); },
  });
  const report = useMutation({
    mutationFn: () => reportRoomProblem({ propertyId: room.propertyId, roomId: room.id, description: text.trim(), priority: urgent ? "HIGH" : "MEDIUM" }),
    onSuccess: () => { toast.success("Problem reported to maintenance"); setReporting(false); setText(""); setUrgent(false); onChanged(); },
    onError: (e: unknown) => toast.error(errText(e)),
  });
  const s = STATUS_TEXT[room.status];
  return (
    <li className="rounded-xl border border-hairline bg-card p-4" data-testid="room-card" data-room={room.label}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-2xl font-semibold">Room {room.label}</div>
          <div className="text-xs text-subtle">{room.floor ? `Floor ${room.floor}` : "Floor not set"}{room.openIssues > 0 ? ` · ${room.openIssues} repair(s) open` : ""}</div>
        </div>
        {room.priority && room.priority !== "MEDIUM" && room.priority !== "LOW" && <span className="rounded bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">{room.priority === "URGENT" ? "Urgent" : "High priority"}</span>}
      </div>
      <div className={`mt-2 inline-block rounded px-2 py-1 text-xs font-medium ${s.tone}`} data-testid="room-status">{s.text}</div>
      {room.supervisorNote && <p className="mt-2 rounded-md bg-primary-wash p-2 text-xs">Supervisor: {room.supervisorNote}</p>}
      <div className="mt-3 grid gap-2">
        {room.status === "DIRTY" && <button type="button" disabled={act.isPending} onClick={() => act.mutate("start")} className="btn-primary h-12 text-base" data-testid="start-cleaning">Start cleaning</button>}
        {room.status === "CLEANING" && <button type="button" disabled={act.isPending} onClick={() => act.mutate("submit")} className="btn-primary h-12 text-base" data-testid="submit-inspection">Finished: send for inspection</button>}
        <button type="button" onClick={() => setReporting((v) => !v)} className="btn-ghost h-10 text-sm" data-testid="report-toggle">Report a problem in this room</button>
      </div>
      {reporting && (
        <div className="mt-3 grid gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500} placeholder="What is wrong? (for example: tap leaking)" className="rounded-md border border-hairline bg-background p-2 text-sm" data-testid="problem-text" />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> This is urgent</label>
          <button type="button" disabled={report.isPending || text.trim().length < 3} onClick={() => report.mutate()} className="btn-primary h-10 text-sm" data-testid="problem-send">Send to maintenance</button>
        </div>
      )}
    </li>
  );
}
