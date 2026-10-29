import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, Loader2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCanAny } from "@/hooks/use-capabilities";
import { useNavForRole } from "@/lib/role-nav";
import { closeBusinessDay, getBusinessDate, getCloseReadiness, setPropertyTimezone, startBusinessDate } from "@/lib/api/businessDate";

// Operating day: shows the property's business date, lets an authorized person set the property's time zone and start the
// calendar, and lets an authorized person advance the date. Closing the day here is an OPERATIONAL rollover only - the page
// says so on purpose: no accounting close, night audit or journal posting exists yet.
export const Route = createFileRoute("/dashboard/operating-day")({
  head: () => ({ meta: [{ title: "Operating day" }, { name: "robots", content: "noindex" }] }),
  component: () => <OperatingDayPage />,
});

// A short, searchable-by-typing list from the browser's own time-zone database (never a hard-coded offset).
function allTimeZones(): string[] {
  const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
  return fn ? fn("timeZone") : ["Africa/Nairobi", "UTC"];
}

function OperatingDayPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const qc = useQueryClient();
  const canManage = useCanAny("operatingDay.manage");
  const canClose = useCanAny("operatingDay.close");
  const [tz, setTz] = useState("");
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const [note, setNote] = useState("");

  const status = useQuery({ queryKey: ["business-date"], queryFn: getBusinessDate, enabled: isReady });
  const active = status.data?.state === "ACTIVE";
  const readiness = useQuery({ queryKey: ["business-date-readiness"], queryFn: getCloseReadiness, enabled: isReady && canClose && active, retry: false });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["business-date"] });
    qc.invalidateQueries({ queryKey: ["business-date-readiness"] });
  };
  const onError = (e: unknown) => toast.error(e instanceof Error ? e.message : "That did not work.");

  const saveTz = useMutation({ mutationFn: () => setPropertyTimezone(tz), onSuccess: () => { toast.success("Time zone saved"); refresh(); }, onError });
  const start = useMutation({ mutationFn: startBusinessDate, onSuccess: (r) => { toast.success(`Business date started: ${r.currentBusinessDate}`); refresh(); }, onError });
  const close = useMutation({
    mutationFn: () => closeBusinessDay({ expectedBusinessDate: readiness.data!.businessDate, expectedVersion: readiness.data!.version, acknowledge: acknowledged, note: note || undefined }),
    onSuccess: (r) => { toast.success(`Business day ${r.closedBusinessDate} closed. Now ${r.currentBusinessDate}.`); setAcknowledged([]); setNote(""); refresh(); },
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }
  const s = status.data;
  const blockers = readiness.data?.checks.filter((c) => c.severity === "BLOCKER") ?? [];
  const allAcknowledged = blockers.every((b) => acknowledged.includes(b.code));
  const needsNote = blockers.length > 0;

  return (
    <OpsShell brand="Hospitality" role={`Operating day · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <CalendarClock className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Operating day</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">The business date only changes when an authorized person closes the day. It does not change at midnight.</p>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title="This branch">
          {status.isLoading || !s ? (
            <div className="grid h-20 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
          ) : (
            <dl className="grid gap-2 p-5 text-sm" data-testid="business-date-status">
              <div className="flex justify-between"><dt className="text-subtle">Time zone</dt><dd data-testid="bd-timezone">{s.timezone ?? "Not set"}</dd></div>
              <div className="flex justify-between"><dt className="text-subtle">Business date</dt><dd data-testid="bd-date">{s.currentBusinessDate ?? "Not started"}</dd></div>
              <div className="flex justify-between"><dt className="text-subtle">Calendar date here</dt><dd>{s.localCalendarDate ?? "-"}</dd></div>
              {s.lagDays !== null && s.lagDays > 0 && <p className="rounded-md bg-primary-wash p-2 text-xs">The business date is {s.lagDays} day(s) behind the calendar. The day needs closing.</p>}
              <p className="text-xs text-subtle">{s.financialClose.note}</p>
            </dl>
          )}
        </Panel>

        {canManage && s && (
          <Panel title="Set up">
            <div className="grid gap-3 p-5 text-sm">
              <label className="grid gap-1">
                <span className="text-subtle">Property time zone (IANA name, e.g. Africa/Nairobi)</span>
                <input list="tz-list" value={tz} onChange={(e) => setTz(e.target.value)} placeholder={s.timezone ?? "Start typing a city or region"} className="h-9 rounded-md border border-hairline bg-background px-2" data-testid="tz-input" />
                <datalist id="tz-list">{allTimeZones().map((z) => <option key={z} value={z} />)}</datalist>
              </label>
              <button type="button" disabled={!tz || saveTz.isPending} onClick={() => saveTz.mutate()} className="btn-primary h-9 px-3 text-xs disabled:opacity-60">Save time zone</button>
              {s.state === "NOT_STARTED" && (
                <button type="button" disabled={start.isPending} onClick={() => start.mutate()} className="btn-primary h-9 px-3 text-xs" data-testid="start-business-date">
                  Start business date (today here)
                </button>
              )}
            </div>
          </Panel>
        )}
      </div>

      {canClose && active && (
        <div className="mt-4">
          <Panel title="Close the day">
            {readiness.isLoading || !readiness.data ? (
              <div className="grid h-20 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
            ) : (
              <div className="grid gap-3 p-5 text-sm" data-testid="close-panel">
                <p>
                  Closing <b>{readiness.data.businessDate}</b> moves the business date to <b>{readiness.data.nextBusinessDate}</b>. This is an operating-date change only.
                </p>
                <ul className="grid gap-2">
                  {readiness.data.checks.map((c) => (
                    <li key={c.code} className={`rounded-md border p-2 ${c.severity === "BLOCKER" ? "border-destructive" : "border-hairline"}`}>
                      <div className="text-xs font-semibold">{c.severity} · {c.code.replace(/_/g, " ").toLowerCase()} ({c.count})</div>
                      <div className="text-xs text-subtle">{c.message}</div>
                      {c.severity === "BLOCKER" && (
                        <label className="mt-1 flex items-center gap-2 text-xs">
                          <input type="checkbox" checked={acknowledged.includes(c.code)} onChange={(e) => setAcknowledged((a) => (e.target.checked ? [...a, c.code] : a.filter((x) => x !== c.code)))} />
                          Carry this over knowingly
                        </label>
                      )}
                    </li>
                  ))}
                </ul>
                {needsNote && (
                  <label className="grid gap-1">
                    <span className="text-subtle">Why are these being carried over?</span>
                    <input value={note} onChange={(e) => setNote(e.target.value)} className="h-9 rounded-md border border-hairline bg-background px-2" />
                  </label>
                )}
                <button type="button" disabled={close.isPending || !allAcknowledged || (needsNote && note.trim().length < 3)} onClick={() => close.mutate()} className="btn-primary h-9 px-3 text-xs disabled:opacity-60" data-testid="close-day">
                  Close business day (operational)
                </button>
              </div>
            )}
          </Panel>
        </div>
      )}
    </OpsShell>
  );
}
