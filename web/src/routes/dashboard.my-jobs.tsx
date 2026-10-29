import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Wrench } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { blockMyJob, completeMyJob, listMyJobs, startMyJob, unblockMyJob, type MyJob } from "@/lib/api/myWork";

// P3-05 - My Jobs: a technician's own repair jobs. Only jobs assigned to the signed-in person (decided by the server), with what is
// needed to do the work - place, kind, priority, description. No guest, bill or payment information. A technician starts and
// finishes their own job and can say what is blocking it; assigning, cancelling and accepting stay with the supervisor.
export const Route = createFileRoute("/dashboard/my-jobs")({
  head: () => ({ meta: [{ title: "My Jobs" }, { name: "robots", content: "noindex" }] }),
  component: () => <MyJobsPage />,
});

const RANK: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");

function MyJobsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const qc = useQueryClient();
  const jobs = useQuery({ queryKey: ["my-jobs"], queryFn: listMyJobs, enabled: isReady, refetchInterval: 30_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: ["my-jobs"] });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }
  const list = [...(jobs.data ?? [])].sort((a, b) => (RANK[a.priority] ?? 2) - (RANK[b.priority] ?? 2));
  return (
    <OpsShell brand="Hospitality" role={`My Jobs · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Wrench className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">My Jobs</h1>
      </div>
      <p className="mt-1 text-sm text-subtle" data-testid="jobs-summary">{list.length} open job(s) assigned to you</p>
      {jobs.isLoading ? (
        <div className="mt-8 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
      ) : jobs.error ? (
        <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="jobs-error">{errText(jobs.error)}</p>
      ) : list.length === 0 ? (
        <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="no-jobs">No jobs are assigned to you right now.</p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="job-cards">
          {list.map((j) => <JobCard key={j.id} job={j} onChanged={refresh} />)}
        </ul>
      )}
    </OpsShell>
  );
}

function JobCard({ job, onChanged }: { job: MyJob; onChanged: () => void }) {
  const [mode, setMode] = useState<null | "done" | "block">(null);
  const [text, setText] = useState("");
  const m = (fn: () => Promise<unknown>, ok: string) => ({
    mutationFn: fn,
    onSuccess: () => { toast.success(ok); setMode(null); setText(""); onChanged(); },
    onError: (e: unknown) => { toast.error(errText(e)); onChanged(); },
  });
  const start = useMutation(m(() => startMyJob(job.id), "Job started"));
  const done = useMutation(m(() => completeMyJob(job.id, text.trim() || undefined), "Job marked as done"));
  const block = useMutation(m(() => blockMyJob(job.id, text.trim()), "Blocker reported to your supervisor"));
  const unblock = useMutation(m(() => unblockMyJob(job.id), "Blocker cleared"));
  return (
    <li className="rounded-xl border border-hairline bg-card p-4" data-testid="job-card">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-lg font-semibold">{job.room ? `Room ${job.room.label}` : "General area"}{job.room?.floor ? ` · floor ${job.room.floor}` : ""}</div>
          <div className="text-xs text-subtle">{job.category.toLowerCase().replace(/_/g, " ")} · {job.status === "IN_PROGRESS" ? "in progress" : "not started"}</div>
        </div>
        {(job.priority === "URGENT" || job.priority === "HIGH") && <span className="rounded bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">{job.priority === "URGENT" ? "Urgent" : "High priority"}</span>}
      </div>
      <p className="mt-2 text-sm" data-testid="job-description">{job.description}</p>
      {job.blockedReason && (
        <p className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900" data-testid="job-blocked">Blocked: {job.blockedReason}</p>
      )}
      <div className="mt-3 grid gap-2">
        {job.status === "ASSIGNED" && <button type="button" disabled={start.isPending} onClick={() => start.mutate()} className="btn-primary h-12 text-base" data-testid="start-job">Start job</button>}
        {job.status === "IN_PROGRESS" && <button type="button" onClick={() => { setMode(mode === "done" ? null : "done"); setText(""); }} className="btn-primary h-12 text-base" data-testid="done-toggle">Mark as done</button>}
        {job.blockedReason ? (
          <button type="button" disabled={unblock.isPending} onClick={() => unblock.mutate()} className="btn-ghost h-10 text-sm" data-testid="unblock-job">The blocker is cleared</button>
        ) : (
          <button type="button" onClick={() => { setMode(mode === "block" ? null : "block"); setText(""); }} className="btn-ghost h-10 text-sm" data-testid="block-toggle">I am blocked</button>
        )}
      </div>
      {mode && (
        <div className="mt-3 grid gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={300} placeholder={mode === "done" ? "What did you do? (optional)" : "What is stopping you? (for example: waiting for a part)"} className="rounded-md border border-hairline bg-background p-2 text-sm" data-testid="job-text" />
          {mode === "done" ? (
            <button type="button" disabled={done.isPending} onClick={() => done.mutate()} className="btn-primary h-10 text-sm" data-testid="done-confirm">Confirm done</button>
          ) : (
            <button type="button" disabled={block.isPending || text.trim().length < 3} onClick={() => block.mutate()} className="btn-primary h-10 text-sm" data-testid="block-confirm">Tell my supervisor</button>
          )}
        </div>
      )}
    </li>
  );
}
