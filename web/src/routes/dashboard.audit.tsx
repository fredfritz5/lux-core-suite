import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Loader2, ScrollText } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useNavForRole } from "@/lib/role-nav";
import { auditEntryTitle } from "@/lib/audit-label";
import {
  getAuditCatalog,
  listAuditLogs,
  type AuditActorType,
  type AuditChange,
  type AuditLogEntry,
  type AuditOutcome,
} from "@/lib/api/audit";

// WP-8B — minimal audit viewer. Access is decided by the route registry
// (`audit.view`) and, authoritatively, by the backend, which also decides
// the scope: the Owner sees the organization (or the branch selected in the
// switcher); a branch manager sees only their own branch's records. Read
// only — there is nothing on this page that can change an audit record.
export const Route = createFileRoute("/dashboard/audit")({
  head: () => ({ meta: [{ title: "Audit Log | Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => <AuditPage />,
});

const OUTCOME_VARIANT: Record<AuditOutcome, "success" | "warning" | "error" | "neutral"> = {
  SUCCESS: "success",
  DENIED: "error",
  FAILED: "warning",
};

const ACTOR_TYPE_LABEL: Record<AuditActorType, string> = {
  STAFF_USER: "Staff",
  GUEST: "Guest (self-service)",
  PUBLIC: "Public booking site",
  SYSTEM: "System",
  PAYMENT_PROVIDER: "Payment provider",
};

const CATEGORY_LABEL: Record<string, string> = {
  staff_access: "Staff & access",
  payments: "Payments & refunds",
  guests: "Guests",
  organization: "Branches & Business Units",
  accommodation: "Accommodation setup & inventory",
};

const selectClass =
  "h-9 w-full rounded-md border border-hairline bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function describeChange(change: AuditChange): string {
  if (change.redacted) return `${change.field} changed (value not recorded)`;
  if (change.from === undefined) return `${change.field}: ${formatValue(change.to)}`;
  return `${change.field}: ${formatValue(change.from)} → ${formatValue(change.to)}`;
}

function describeActor(entry: AuditLogEntry): string {
  const { actor } = entry;
  if (actor.type === "STAFF_USER") {
    const who = actor.name ?? "Staff member (no staff record)";
    return actor.role ? `${who} · ${actor.role}` : who;
  }
  return actor.label ? `${ACTOR_TYPE_LABEL[actor.type]} · ${actor.label}` : ACTOR_TYPE_LABEL[actor.type];
}

// Day boundaries in the viewer's local time, sent as ISO instants.
function startOfDayIso(date: string): string | undefined {
  return date ? new Date(`${date}T00:00:00`).toISOString() : undefined;
}
function endOfDayIso(date: string): string | undefined {
  return date ? new Date(`${date}T23:59:59.999`).toISOString() : undefined;
}

function AuditPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { filterPropertyId } = usePropertyContext();
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [category, setCategory] = useState("");
  const [action, setAction] = useState("");
  const [resourceType, setResourceType] = useState("");
  const [actorType, setActorType] = useState("");
  const [outcome, setOutcome] = useState("");

  const catalog = useQuery({ queryKey: ["audit-catalog"], queryFn: getAuditCatalog, enabled: isReady });

  const query = useMemo(
    () => ({
      from: startOfDayIso(fromDate),
      to: endOfDayIso(toDate),
      category: category || undefined,
      action: action || undefined,
      resourceType: resourceType || undefined,
      actorType: (actorType || undefined) as AuditActorType | undefined,
      outcome: (outcome || undefined) as AuditOutcome | undefined,
      limit: 50,
    }),
    [fromDate, toDate, category, action, resourceType, actorType, outcome],
  );

  const logs = useInfiniteQuery({
    queryKey: ["audit-logs", filterPropertyId, query],
    queryFn: ({ pageParam }) => listAuditLogs({ ...query, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const entries = logs.data?.pages.flatMap((p) => p.items) ?? [];
  const scope = logs.data?.pages[0]?.scope;
  const actions = (catalog.data?.actions ?? []).filter((a) => !category || a.category === category);

  return (
    <OpsShell brand="Hospitality" role={`Audit · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <ScrollText className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Audit Log</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Who changed staff access, recorded or refunded payments, and edited guest records.{" "}
        {scope === "PROPERTY"
          ? "You are seeing your branch's records only."
          : scope === "TENANT"
            ? "You are seeing organization-wide records (or the branch selected above)."
            : null}{" "}
        Contact details are masked and records cannot be edited.
      </p>

      <div className="mt-6">
        <Panel title="Filters">
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="audit-from">From</Label>
              <Input id="audit-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-to">To</Label>
              <Input id="audit-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-category">Area</Label>
              <select
                id="audit-category"
                className={selectClass}
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setAction("");
                }}
              >
                <option value="">All areas</option>
                {(catalog.data?.categories ?? []).map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c] ?? c}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-action">Action</Label>
              <select id="audit-action" className={selectClass} value={action} onChange={(e) => setAction(e.target.value)}>
                <option value="">All actions</option>
                {actions.map((a) => (
                  <option key={a.action} value={a.action}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-resource">Record type</Label>
              <select id="audit-resource" className={selectClass} value={resourceType} onChange={(e) => setResourceType(e.target.value)}>
                <option value="">All record types</option>
                {(catalog.data?.resourceTypes ?? []).map((r) => (
                  <option key={r} value={r}>
                    {r.charAt(0).toUpperCase() + r.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-actor">Performed by</Label>
              <select id="audit-actor" className={selectClass} value={actorType} onChange={(e) => setActorType(e.target.value)}>
                <option value="">Anyone</option>
                {(catalog.data?.actorTypes ?? []).map((t) => (
                  <option key={t} value={t}>
                    {ACTOR_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-outcome">Outcome</Label>
              <select id="audit-outcome" className={selectClass} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                <option value="">Any outcome</option>
                <option value="SUCCESS">Succeeded</option>
                <option value="DENIED">Refused</option>
                <option value="FAILED">Failed</option>
              </select>
            </div>
          </div>
        </Panel>
      </div>

      <div className="mt-6">
        <Panel title={`Records · ${entries.length}${logs.hasNextPage ? "+" : ""}`}>
          {logs.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : logs.isError ? (
            <p className="p-8 text-center text-sm text-error">{(logs.error as Error).message}</p>
          ) : entries.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No audit records match these filters.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {entries.map((entry) => (
                <li key={entry.id} className="space-y-1.5 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{auditEntryTitle(entry)}</span>
                    <Badge variant={OUTCOME_VARIANT[entry.outcome]}>{entry.outcome}</Badge>
                    <time className="ml-auto text-xs tabular-nums text-subtle" dateTime={entry.createdAt}>
                      {new Date(entry.createdAt).toLocaleString()}
                    </time>
                  </div>
                  <div className="text-sm text-subtle">
                    {describeActor(entry)}
                    {entry.propertyName ? ` · ${entry.propertyName}` : entry.propertyId ? "" : " · Organization-wide"}
                    {` · ${entry.resourceType}${entry.resourceId ? ` ${entry.resourceId.slice(-8)}` : ""}`}
                  </div>
                  {entry.changes && entry.changes.length > 0 ? (
                    <ul className="text-xs text-ink/80">
                      {entry.changes.map((c, i) => (
                        <li key={`${entry.id}-${i}`}>{describeChange(c)}</li>
                      ))}
                    </ul>
                  ) : null}
                  {entry.reason ? <p className="text-xs text-subtle">Reason: {entry.reason}</p> : null}
                </li>
              ))}
            </ul>
          )}
          {logs.hasNextPage ? (
            <div className="border-t border-hairline p-4 text-center">
              <button className="btn-ghost text-sm" onClick={() => logs.fetchNextPage()} disabled={logs.isFetchingNextPage}>
                {logs.isFetchingNextPage ? "Loading…" : "Load older records"}
              </button>
            </div>
          ) : null}
        </Panel>
      </div>
    </OpsShell>
  );
}
