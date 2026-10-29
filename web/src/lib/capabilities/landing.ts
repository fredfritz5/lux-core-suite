import type { CapabilitySnapshot } from "./model";
import { ROUTE_RULES, evaluateRouteAccess, type AccessContext } from "./route-registry";

// WP-8A2 — capability-based landing. Replaces ROLE_HOME (a fixed
// role-key -> path map that only knew the 9 system roles, sent LAUNDRY to
// a route that does not exist, and sent every custom role nowhere).
//
// The landing page is the FIRST workspace in this priority list that the
// user can actually open — judged by exactly the same evaluateRouteAccess
// the route gate uses (permission + business-unit installation for the
// current property). No role names. A custom role lands wherever its own
// grants lead; a role with nothing usable lands on a clear restricted
// screen, never on a page that would immediately deny it, and never in a
// redirect loop (the restricted screen itself only requires a session).
//
// Ordering principle: cross-property oversight, then the property's
// management view, then the guest-facing desk, then department
// workspaces (rooms, F&B, units), then shared operations, finance,
// workforce and stock.
export const LANDING_PRIORITY: readonly string[] = [
  // Portfolio (Owner-level cross-property scope)
  "/dashboard/owner",
  // P1-B — branch management overview across every active unit (reports +
  // staff; not unit-gated). Before the Accommodation dashboard so a GM of
  // any branch shape lands on the same management workspace.
  "/dashboard/manage",
  // Property management overview (reports + Accommodation)
  "/dashboard",
  // Front office
  "/dashboard/frontdesk",
  "/dashboard/reservations",
  // Rooms division
  "/dashboard/housekeeping",
  // Phase 3: an attendant holding only the own-room key has no board, so this is their landing.
  "/dashboard/my-rooms",
  // Business-unit dashboards, in the sidebar's unit order
  "/dashboard/restaurant",
  "/dashboard/bar",
  "/dashboard/coffee-shop",
  "/dashboard/spa",
  "/dashboard/gym",
  "/dashboard/conference-events",
  "/dashboard/laundry-services",
  "/dashboard/pool-recreation",
  "/dashboard/transportation",
  // Business-unit operational queues (staff without the unit dashboard key)
  "/dashboard/kitchen",
  "/dashboard/restaurant/reservations",
  "/dashboard/bar/orders",
  "/dashboard/coffee-shop/orders",
  "/dashboard/spa/appointments",
  "/dashboard/gym/attendance",
  "/dashboard/gym/members",
  "/dashboard/conference-events/bookings",
  "/dashboard/laundry-services/orders",
  "/dashboard/pool-recreation/bookings",
  "/dashboard/transportation/bookings",
  // Shared operations
  "/dashboard/security",
  "/dashboard/maintenance",
  "/dashboard/my-jobs",
  "/dashboard/guest-requests",
  "/dashboard/concierge",
  "/dashboard/lost-found",
  // Finance
  "/dashboard/finance",
  "/dashboard/accounting",
  "/dashboard/payments",
  "/dashboard/reports",
  // Guest directory: after finance, because finance roles hold guests.view
  // (implied by `payments`) without it being their workspace.
  "/dashboard/guests",
  // Workforce
  "/dashboard/staff",
  // Stock (a unit's own stock room first, then the shared inventory)
  "/dashboard/laundry-services/inventory",
  "/dashboard/inventory",
  // Phase 3 shared workspaces: listed so they appear in the workspace list, but LAST so no existing role changes where it lands.
  "/dashboard/cashier",
  "/dashboard/approvals",
];

// Never chosen as a landing page even if allowed: they are utility
// screens, not workspaces.
const NOT_A_LANDING = new Set(["/dashboard/access-unavailable", "/dashboard/branches", "/dashboard/data-import", "/dashboard/help", "/dashboard/notifications"]);

export const RESTRICTED_LANDING = "/dashboard/access-unavailable";

export function resolveLanding(snapshot: CapabilitySnapshot, context: AccessContext): string {
  if (snapshot.status !== "ready") return RESTRICTED_LANDING;
  for (const path of LANDING_PRIORITY) {
    if (context.propertySelected && path.startsWith("/dashboard/owner")) continue;
    if (evaluateRouteAccess(path, snapshot, context).state === "allowed") return path;
  }
  // A custom role whose grants match none of the named workspaces still
  // lands somewhere it can work, rather than on a generic page that denies it.
  for (const rule of ROUTE_RULES) {
    if (NOT_A_LANDING.has(rule.path)) continue;
    if (context.propertySelected && rule.path.startsWith("/dashboard/owner")) continue;
    if (evaluateRouteAccess(rule.path, snapshot, context).state === "allowed") return rule.path;
  }
  return RESTRICTED_LANDING;
}
