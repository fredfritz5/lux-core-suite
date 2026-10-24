import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Bell, Info, Loader2, ScrollText, ShieldCheck } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { Badge } from "@/components/ui/badge";
import { useAccessContext, useCanAny, useCapabilities } from "@/hooks/use-capabilities";
import { evaluateRouteAccess } from "@/lib/capabilities/route-registry";
import { listAuditLogs } from "@/lib/api/audit";
import { listNotifications } from "@/lib/api/notifications";
import type { ManagementSummary, ManagementSummaryUnitRow, MoneyWindow } from "@/lib/api/reports";
import type { Property, Staff } from "@/lib/api/types";
import { businessUnitName } from "@/lib/business-unit-names";
import { currency, roleLabel } from "@/lib/format";
import { auditEntryTitle } from "@/lib/audit-label";

// P1 — shared building blocks of the three management workspaces (Owner
// portfolio, General Manager overview, Branch/Property overview).
//
// Rules every piece here follows:
//   * data comes from the backend only — nothing is computed from mock or
//     catalogue values;
//   * every link is shown only when the route registry says the signed-in
//     user can open it right now (same decision as the sidebar), so a link
//     never leads to an access-denied screen;
//   * these checks are UX only: every request is still authorized by the
//     server (requireAuth → attachPropertyContext → requireBusinessUnit →
//     requirePermission), and a refused request renders an explicit error.

// ---------------------------------------------------------------- routing

// Returns a predicate: "can this user open this /dashboard path now?"
export function useCanOpen(): (path: string) => boolean {
  const snapshot = useCapabilities();
  const context = useAccessContext();
  return (path: string) => evaluateRouteAccess(path, snapshot, context).state === "allowed";
}

export function GuardedLink({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  const canOpen = useCanOpen();
  if (!canOpen(to)) return null;
  return (
    <Link to={to} className={className ?? "inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"}>
      {children}
    </Link>
  );
}

// ---------------------------------------------------------------- section

interface QueryLike {
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  refetch?: () => unknown;
}

function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error && typeof (error as { message: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return "Check your connection and try again.";
}

// A Panel with honest loading / error / empty states. `isEmpty` decides
// when the empty state shows; `children` renders only with data.
export function ManagementSection({
  title,
  query,
  isEmpty,
  emptyTitle,
  emptyDescription,
  action,
  children,
}: {
  title: string;
  query: QueryLike;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Panel title={title} action={action}>
      {query.isLoading ? (
        <div className="grid h-32 place-items-center" aria-busy="true">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
          <span className="sr-only">Loading {title}</span>
        </div>
      ) : query.isError ? (
        <ErrorState title={`Couldn't load ${title.toLowerCase()}`} description={errorText(query.error)} onRetry={query.refetch ? () => void query.refetch!() : undefined} />
      ) : isEmpty ? (
        <EmptyState title={emptyTitle ?? "Nothing to show yet"} description={emptyDescription} />
      ) : (
        children
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- money

export function moneyLabel(window: MoneyWindow, compact = false): string {
  return currency(window.total, { compact });
}

// The one explanation of the "Collected" figure, shown next to every
// place it appears. The product has other revenue numbers that do not
// reconcile with it; this note says so instead of hiding it.
export function CollectedBasisNote({ summary, showUnreconciled = true }: { summary?: ManagementSummary; showUnreconciled?: boolean }) {
  return (
    <div className="rounded-lg border border-hairline bg-stone/40 p-4 text-xs leading-5 text-subtle">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <Info className="h-3.5 w-3.5" aria-hidden="true" /> How “Collected” is calculated
      </div>
      <p className="mt-1.5">
        {summary?.basis.description ??
          "Sum of completed payments recorded at the branch, all Business Units, by payment record date (UTC). Cash basis: not accrual revenue; refunded payments are excluded and listed separately."}
      </p>
      {showUnreconciled && (
        <p className="mt-1.5">
          <strong className="text-foreground">Not reconciled with:</strong> the Accommodation dashboard’s ADR and RevPAR (they divide every unit’s
          collections by rooms) and the Accommodation sales report (stay-based). Those figures are labelled as unreconciled until the revenue
          calculation is unified.
        </p>
      )}
    </div>
  );
}

export function RevenueByUnitTable({ rows }: { rows: ManagementSummaryUnitRow[] }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Collected by Business Unit</caption>
        <thead>
          <tr className="border-b border-hairline text-left text-[10px] uppercase tracking-widest text-subtle">
            <th scope="col" className="px-5 py-3">Business Unit</th>
            <th scope="col" className="px-5 py-3 text-right">Today</th>
            <th scope="col" className="px-5 py-3 text-right">7 days</th>
            <th scope="col" className="px-5 py-3 text-right">30 days</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {rows.map((row) => (
            <tr key={row.businessUnitId}>
              <th scope="row" className="px-5 py-3 text-left font-medium">{businessUnitName(row.businessUnitId)}</th>
              <td className="px-5 py-3 text-right tabular-nums">{moneyLabel(row.today)}</td>
              <td className="px-5 py-3 text-right tabular-nums">{moneyLabel(row.last7Days)}</td>
              <td className="px-5 py-3 text-right font-semibold tabular-nums">{moneyLabel(row.last30Days)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- attention

export interface AttentionItem {
  key: string;
  tone: "critical" | "warning" | "info";
  title: string;
  detail?: string;
  to?: string;
  linkLabel?: string;
}

export function AttentionList({ items, emptyText }: { items: AttentionItem[]; emptyText: string }) {
  const canOpen = useCanOpen();
  if (items.length === 0) {
    return (
      <div className="flex items-center gap-3 px-5 py-5 text-sm text-subtle">
        <ShieldCheck className="h-5 w-5 text-success" aria-hidden="true" /> {emptyText}
      </div>
    );
  }
  return (
    <ul className="divide-y divide-hairline">
      {items.map((item) => (
        <li key={item.key} className="flex items-start gap-3 px-5 py-3.5">
          <AlertTriangle
            aria-hidden="true"
            className={`mt-0.5 h-4 w-4 shrink-0 ${item.tone === "critical" ? "text-destructive" : item.tone === "warning" ? "text-warning" : "text-info"}`}
          />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{item.title}</div>
            {item.detail && <div className="mt-0.5 text-xs text-subtle">{item.detail}</div>}
          </div>
          {item.to && canOpen(item.to) && (
            <Link to={item.to} className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary hover:underline">
              {item.linkLabel ?? "Open"} <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- notifications

// GET /notifications — scope and type filtering are decided server-side
// (WP-8A1 PF-13: property context + the caller's own permissions).
export function RecentNotificationsPanel({ limit = 6 }: { limit?: number }) {
  const notifications = useQuery({ queryKey: ["notifications", "management"], queryFn: listNotifications });
  const items = (notifications.data ?? []).slice(0, limit);
  const unread = (notifications.data ?? []).filter((n) => !n.readAt).length;
  return (
    <ManagementSection
      title={`Notifications${unread > 0 ? ` · ${unread} unread` : ""}`}
      query={notifications}
      isEmpty={items.length === 0}
      emptyTitle="No notifications"
      emptyDescription="Operational alerts for this scope will appear here."
    >
      <ul className="divide-y divide-hairline">
        {items.map((n) => (
          <li key={n.id} className="flex items-start gap-3 px-5 py-3">
            <Bell className={`mt-0.5 h-4 w-4 shrink-0 ${n.readAt ? "text-subtle" : "text-primary"}`} aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-sm font-medium">{n.title}</div>
              <div className="mt-0.5 line-clamp-2 text-xs text-subtle">{n.body}</div>
              <div className="mt-0.5 text-[11px] text-subtle">{new Date(n.createdAt).toLocaleString()}</div>
            </div>
          </li>
        ))}
      </ul>
    </ManagementSection>
  );
}

// ---------------------------------------------------------------- audit

// Rendered only for holders of `audit.view` (the server decides tenant vs
// branch scope; a GM sees only their own branch's rows).
export function RecentAuditPanel({ limit = 6 }: { limit?: number }) {
  const canView = useCanAny("audit.view");
  const audit = useQuery({ queryKey: ["audit-logs", "management", limit], queryFn: () => listAuditLogs({ limit }), enabled: canView });
  if (!canView) return null;
  return (
    <ManagementSection
      title="Recent administrative activity"
      query={audit}
      isEmpty={(audit.data?.items.length ?? 0) === 0}
      emptyTitle="No audited activity yet"
      action={<GuardedLink to="/dashboard/audit">Audit log <ArrowRight className="h-3 w-3" /></GuardedLink>}
    >
      <ul className="divide-y divide-hairline">
        {(audit.data?.items ?? []).map((entry) => (
          <li key={entry.id} className="flex items-start gap-3 px-5 py-3">
            <ScrollText className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-sm font-medium">
                {auditEntryTitle(entry)}
                {entry.outcome !== "SUCCESS" && (
                  <Badge variant="error" className="ml-2">
                    {entry.outcome}
                  </Badge>
                )}
              </div>
              <div className="mt-0.5 text-xs text-subtle">
                {entry.actor.name ?? entry.actor.label ?? entry.actor.type}
                {entry.propertyName ? ` · ${entry.propertyName}` : ""} · {new Date(entry.createdAt).toLocaleString()}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </ManagementSection>
  );
}

// ---------------------------------------------------------------- staff

export const EMPLOYMENT_LABEL: Record<Staff["employmentStatus"], string> = { ACTIVE: "Active", ON_LEAVE: "On leave", TERMINATED: "Terminated" };
export const EMPLOYMENT_VARIANT: Record<Staff["employmentStatus"], "success" | "warning" | "error"> = {
  ACTIVE: "success",
  ON_LEAVE: "warning",
  TERMINATED: "error",
};

// One staff table for every management workspace. `actions` renders the
// per-row controls the caller is allowed to offer (each still enforced by
// the server).
export function StaffRosterTable({
  staff,
  properties,
  showBranch,
  actions,
}: {
  staff: Staff[];
  properties?: Property[];
  showBranch?: boolean;
  actions?: (member: Staff) => ReactNode;
}) {
  const branchName = (id: string | null) => (id ? (properties?.find((p) => p.id === id)?.name ?? "Unknown branch") : "No branch assigned");
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Staff</caption>
        <thead>
          <tr className="border-b border-hairline text-left text-[10px] uppercase tracking-widest text-subtle">
            <th scope="col" className="px-5 py-3">Name</th>
            {showBranch && <th scope="col" className="px-5 py-3">Branch</th>}
            <th scope="col" className="px-5 py-3">Business Unit</th>
            <th scope="col" className="px-5 py-3">System access</th>
            <th scope="col" className="px-5 py-3">Status</th>
            {actions && <th scope="col" className="px-5 py-3"><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {staff.map((s) => (
            <tr key={s.id} className="transition hover:bg-stone/60">
              <th scope="row" className="px-5 py-3 text-left font-normal">
                <div className="font-medium">{s.fullName}</div>
                <div className="text-[11px] text-subtle">{s.jobTitle ?? "No job title"}</div>
              </th>
              {showBranch && (
                <td className={`px-5 py-3 ${s.primaryPropertyId ? "text-subtle" : "font-medium text-warning"}`}>{branchName(s.primaryPropertyId)}</td>
              )}
              <td className="px-5 py-3 text-subtle">{s.primaryBusinessUnitId ? businessUnitName(s.primaryBusinessUnitId) : "–"}</td>
              <td className="px-5 py-3">
                {s.user ? (
                  <div>
                    <span className="inline-block bg-stone px-2 py-1 text-[10px] font-medium uppercase tracking-wide">{roleLabel(s.user.role)}</span>
                    <div className="mt-0.5 text-[11px] text-subtle">{s.user.email}</div>
                  </div>
                ) : (
                  <span className="text-xs text-subtle">No login</span>
                )}
              </td>
              <td className="px-5 py-3">
                <Badge variant={EMPLOYMENT_VARIANT[s.employmentStatus]}>{EMPLOYMENT_LABEL[s.employmentStatus]}</Badge>
              </td>
              {actions && <td className="px-5 py-3 text-right">{actions(s)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- scope

// States, from the server-reported capability snapshot, what this user's
// property scope actually is — and what it is not.
export function AccessScopeNote() {
  const snapshot = useCapabilities();
  if (snapshot.status !== "ready") return null;
  const scope = snapshot.branchScope;
  return (
    <div className="rounded-lg border border-hairline bg-card p-4 text-xs leading-5 text-subtle">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Your access scope
      </div>
      {scope === "UNRESTRICTED" ? (
        <p className="mt-1.5">Organization-wide: you can open any branch. Selecting a branch narrows every page to it.</p>
      ) : scope === "OWN_BRANCH" ? (
        <p className="mt-1.5">
          One branch: the server confines every request you make to your assigned branch, whatever is selected on screen. Your role{" "}
          <strong className="text-foreground">{snapshot.roleName ?? snapshot.role}</strong> applies to every Business Unit at that branch —
          restricting a role to a single Business Unit is not enforced yet.
        </p>
      ) : (
        <p className="mt-1.5">No branch is assigned to your account. Ask the Owner to assign one.</p>
      )}
    </div>
  );
}
