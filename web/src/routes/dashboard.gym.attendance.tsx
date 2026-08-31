import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { IdCard, Loader2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listMembers } from "@/lib/api/gymMembers";
import { listAttendance, checkIn, checkOut } from "@/lib/api/gymAttendance";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/gym/attendance")({
  head: () => ({ meta: [{ title: "Attendance — Gym" }, { name: "robots", content: "noindex" }] }),
  component: AttendancePage,
});

function AttendancePage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const members = useQuery({ queryKey: ["gym", "members", filterPropertyId], queryFn: listMembers, enabled: isReady });
  const attendance = useQuery({ queryKey: ["gym", "attendance", filterPropertyId], queryFn: listAttendance, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["gym", "attendance"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [memberId, setMemberId] = useState("");

  const doCheckIn = useMutation({
    mutationFn: () => checkIn(memberId),
    onSuccess: () => {
      toast.success("Checked in");
      setMemberId("");
      invalidate();
    },
    onError,
  });
  const doCheckOut = useMutation({ mutationFn: checkOut, onSuccess: invalidate, onError });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const activeMembers = (members.data ?? []).filter((m) => m.status === "ACTIVE");
  const attendanceRows = attendance.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <IdCard className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Attendance</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Plain gym-floor check-ins — independent of any class or PT session.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="Check in a member">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!memberId) return;
              doCheckIn.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Member</span>
              <select value={memberId} onChange={(e) => setMemberId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select an active member…</option>
                {activeMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName}
                  </option>
                ))}
              </select>
              {activeMembers.length === 0 && <span className="text-[11px] text-subtle">No active members yet.</span>}
            </label>
            <button type="submit" disabled={doCheckIn.isPending || !memberId} className="btn-primary justify-center disabled:opacity-50">
              {doCheckIn.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Check in"}
            </button>
          </form>
        </Panel>

        <Panel title="Today's activity">
          {attendance.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : attendanceRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No check-ins yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {attendanceRows.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{a.member?.fullName}</div>
                    <div className="text-[11px] text-subtle">
                      In {new Date(a.checkedInAt).toLocaleTimeString()}
                      {a.checkedOutAt && ` · Out ${new Date(a.checkedOutAt).toLocaleTimeString()}`}
                    </div>
                  </div>
                  {!a.checkedOutAt && (
                    <button onClick={() => doCheckOut.mutate(a.id)} className="btn-ghost text-xs">
                      Check out
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
