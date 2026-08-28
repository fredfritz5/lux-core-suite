import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarOff, Check, Loader2, Plus, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createLeaveRequest, decideLeaveRequest, listLeaveRequests } from "@/lib/api/leave";
import { listStaff } from "@/lib/api/staff";
import { useNavForRole } from "@/lib/role-nav";
import type { LeaveRequest, LeaveStatus, LeaveType } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/staff-leave")({
  head: () => ({ meta: [{ title: "Leave — Hospitality Core" }, { name: "robots", content: "noindex" }] }),
  component: () => <StaffLeavePage />,
});

const TYPE_LABEL: Record<LeaveType, string> = {
  ANNUAL: "Annual",
  SICK: "Sick",
  UNPAID: "Unpaid",
  OTHER: "Other",
};

const STATUS_TONE: Record<LeaveStatus, string> = {
  PENDING: "bg-stone text-foreground",
  APPROVED: "bg-primary text-primary-foreground",
  REJECTED: "bg-destructive/15 text-destructive",
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function StaffLeavePage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();

  const requests = useQuery({ queryKey: ["leave-requests"], queryFn: () => listLeaveRequests(), enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["leave-requests"] });
  const onError = (error: unknown) => toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doDecide = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "APPROVED" | "REJECTED" }) => decideLeaveRequest(id, status),
    onSuccess: invalidate,
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = requests.data ?? [];
  const pending = all.filter((r) => r.status === "PENDING");
  const decided = all.filter((r) => r.status !== "PENDING");

  return (
    <OpsShell brand="Hospitality" role={`Staff · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <CalendarOff className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Leave</h1>
        </div>
        <NewLeaveRequestDialog onCreated={invalidate} />
      </div>
      <p className="mt-2 text-sm text-subtle">Time-off requests, and who's approved to be away.</p>

      <div className="mt-8">
        <Panel title={`Pending · ${pending.length}`}>
          {requests.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : pending.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">Nothing awaiting a decision.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {pending.map((r) => (
                <LeaveRow key={r.id} request={r} onDecide={(status) => doDecide.mutate({ id: r.id, status })} />
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-8">
        <Panel title={`History · ${decided.length}`}>
          {decided.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No decided requests yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {decided.map((r) => (
                <LeaveRow key={r.id} request={r} />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

function LeaveRow({ request, onDecide }: { request: LeaveRequest; onDecide?: (status: "APPROVED" | "REJECTED") => void }) {
  return (
    <div className="flex items-center justify-between gap-4 px-6 py-3">
      <div>
        <div className="text-sm font-semibold">{request.staff?.fullName}</div>
        <div className="mt-0.5 text-[11px] text-subtle">
          {TYPE_LABEL[request.type]} · {formatDate(request.startDate)} – {formatDate(request.endDate)}
        </div>
        {request.reason && <p className="mt-1 text-[11px] text-subtle">{request.reason}</p>}
      </div>
      <div className="flex items-center gap-2">
        <span className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[request.status]}`}>
          {request.status}
        </span>
        {onDecide && (
          <>
            <button onClick={() => onDecide("APPROVED")} className="text-subtle hover:text-primary" aria-label="Approve">
              <Check className="h-4 w-4" />
            </button>
            <button onClick={() => onDecide("REJECTED")} className="text-subtle hover:text-destructive" aria-label="Reject">
              <X className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function NewLeaveRequestDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [staffId, setStaffId] = useState("");
  const [type, setType] = useState<LeaveType>("ANNUAL");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");

  const staff = useQuery({ queryKey: ["staff"], queryFn: () => listStaff(), enabled: open });

  const create = useMutation({
    mutationFn: () => createLeaveRequest({ staffId, type, startDate, endDate, reason: reason.trim() || undefined }),
    onSuccess: () => {
      toast.success("Leave request submitted");
      onCreated();
      setOpen(false);
      setStaffId("");
      setType("ANNUAL");
      setStartDate("");
      setEndDate("");
      setReason("");
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not submit this request."),
  });

  const submit = () => {
    if (!staffId) {
      toast.error("Select who this leave is for.");
      return;
    }
    if (!startDate || !endDate) {
      toast.error("Set a start and end date.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Request leave
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Request leave</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Staff member</Label>
            <Select value={staffId} onValueChange={setStaffId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Select staff" />
              </SelectTrigger>
              <SelectContent>
                {(staff.data ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.fullName}
                    {s.jobTitle ? ` · ${s.jobTitle}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Type</Label>
            <Select value={type} onValueChange={(v) => setType(v as LeaveType)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TYPE_LABEL) as LeaveType[]).map((t) => (
                  <SelectItem key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Start date</Label>
              <Input type="date" className="mt-1.5" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div>
              <Label>End date</Label>
              <Input type="date" className="mt-1.5" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Reason (optional)</Label>
            <Textarea className="mt-1.5" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Submit request"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
