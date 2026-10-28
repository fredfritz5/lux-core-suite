import type { CapabilitySnapshot } from "./model";
import { LANDING_PRIORITY } from "./landing";
import {
  evaluateRouteAccess,
  findRouteRule,
  type AccessContext,
  type WorkspaceKind,
} from "./route-registry";

// WP-8C — the workspaces THIS login is authorized to open in the CURRENT
// branch context. A workspace here is a derived view, never an identity:
//
//   assigned roles + scope + installed business units + branch = workspace
//
// It is computed only from the capability snapshot (which the server built
// from the login's role assignments at the selected branch) and the active
// business units — no role names, no job titles. A login that wears several
// hats (waiter + cashier, receptionist + reservations agent) simply gets the
// union of what its roles allow AT THIS BRANCH, in one list, without a second
// account. Switching between these entries — or between branches — is
// navigation only: every request is re-authorized by the server.
//
// Preserves the existing landing order (LANDING_PRIORITY), so the first
// entry is exactly what resolveLanding picks.

export interface Workspace {
  path: string;
  label: string;
  kind: WorkspaceKind | null;
  /** Business units the page belongs to (empty = a shared, unit-independent workspace). */
  businessUnits: readonly string[];
}

export function listWorkspaces(snapshot: CapabilitySnapshot, context: AccessContext): Workspace[] {
  if (snapshot.status !== "ready") return [];
  const out: Workspace[] = [];
  for (const path of LANDING_PRIORITY) {
    if (context.propertySelected && path.startsWith("/dashboard/owner")) continue;
    const rule = findRouteRule(path);
    if (!rule) continue;
    if (evaluateRouteAccess(path, snapshot, context).state !== "allowed") continue;
    out.push({
      path,
      label: rule.label,
      kind: rule.workspace ?? null,
      businessUnits: rule.businessUnits ?? [],
    });
  }
  return out;
}
