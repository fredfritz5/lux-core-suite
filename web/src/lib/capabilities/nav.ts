import type { CapabilitySnapshot } from "./model";
import { evaluateRouteAccess, type AccessContext } from "./route-registry";

// WP-8A2 — navigation visibility, derived from the same decision the route
// gate makes. An entry is shown only when:
//   1. its destination is a registered route the user can open right now
//      (permission + business-unit installation for the current property),
//      evaluated by evaluateRouteAccess — so a visible link can never lead
//      to an access-denied page; and
//   2. when the entry carries its own nav-level `resource` (a static entry,
//      or a Business Unit's contributed NavContribution), that key is also
//      effective. Some of those keys are enforced nowhere else (e.g.
//      `concierge`, `finance`, PF-08) — the Owner's toggle for them still
//      hides the link, exactly as before.
// The `roles` arrays Business Units still ship with their NavContribution
// are ignored: role names are never a visibility rule here.
export interface NavCandidate {
  to: string;
  resource?: string | readonly string[];
}

export function isNavEntryVisible(entry: NavCandidate, snapshot: CapabilitySnapshot, context: AccessContext): boolean {
  if (evaluateRouteAccess(entry.to, snapshot, context).state !== "allowed") return false;
  if (entry.resource === undefined) return true;
  const keys = typeof entry.resource === "string" ? [entry.resource] : entry.resource;
  return keys.some((k) => snapshot.effective.has(k));
}

export function filterNavEntries<T extends NavCandidate>(entries: readonly T[], snapshot: CapabilitySnapshot, context: AccessContext): T[] {
  return entries.filter((e) => isNavEntryVisible(e, snapshot, context));
}
