import type { CapabilitySnapshot } from "./model";
import { canAny } from "./model";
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
  // Phase 4 Restaurant workspaces: listed so they appear in the workspace list. They are the LANDING page only for the narrow
  // keys below (see NARROW_LANDINGS); every broader role keeps the landing page it already had.
  "/dashboard/order-pad",
  "/dashboard/kds",
  "/dashboard/floor",
  "/dashboard/bills",
  "/dashboard/restaurant-ops",
  "/dashboard/bar-pad",
  "/dashboard/bar-display",
  "/dashboard/bar-bills",
  "/dashboard/bar-ops",
];

// Phase 4 - a person whose Restaurant access is ONE narrow task lands on that task's own screen instead of the shared POS page.
// Decided purely by keys held (never by role names): `has` = any of these opens it; `lacks` = holding any of these means the person
// already has a broader workspace, so their landing page does not change. First match wins.
export const NARROW_LANDINGS: readonly { path: string; has: readonly string[]; lacks: readonly string[] }[] = [
  { path: "/dashboard/order-pad", has: ["restaurant.orders.take"], lacks: ["kitchen_orders", "kitchen_manage", "kitchen.orders.progress", "restaurant.orders.settle", "restaurant.dashboard.view"] },
  { path: "/dashboard/kds", has: ["kitchen.orders.progress"], lacks: ["kitchen_manage", "restaurant.orders.settle", "restaurant.dashboard.view"] },
  { path: "/dashboard/bills", has: ["restaurant.orders.settle"], lacks: ["kitchen_orders", "kitchen_manage", "restaurant.dashboard.view"] },
  // Phase 5 - Bar. bar.orders.take (the historical broad key) implies takeOwn and progress, so every existing Bar role has a broader key and
  // keeps the landing page it had; only a NEW role holding just one narrow key lands on that task's screen.
  { path: "/dashboard/bar-pad", has: ["bar.orders.takeOwn"], lacks: ["bar.orders.take", "bar.orders.progress", "bar.orders.settle", "bar.orders.view", "bar.dashboard.view", "bar.orders.manage"] },
  { path: "/dashboard/bar-display", has: ["bar.orders.progress"], lacks: ["bar.orders.take", "bar.orders.settle", "bar.dashboard.view", "bar.orders.manage"] },
  { path: "/dashboard/bar-bills", has: ["bar.orders.settle"], lacks: ["bar.orders.take", "bar.dashboard.view", "bar.orders.manage"] },
  { path: "/dashboard/floor", has: ["restaurant.reservations.manage"], lacks: ["kitchen_orders", "kitchen_manage", "restaurant.dashboard.view", "restaurant.orders.settle"] },
];

// Never chosen as a landing page even if allowed: they are utility
// screens, not workspaces.
const NOT_A_LANDING = new Set(["/dashboard/access-unavailable", "/dashboard/branches", "/dashboard/data-import", "/dashboard/help", "/dashboard/notifications"]);

export const RESTRICTED_LANDING = "/dashboard/access-unavailable";

export function resolveLanding(snapshot: CapabilitySnapshot, context: AccessContext): string {
  if (snapshot.status !== "ready") return RESTRICTED_LANDING;
  for (const n of NARROW_LANDINGS) {
    if (!canAny(snapshot, n.has) || canAny(snapshot, n.lacks)) continue;
    if (evaluateRouteAccess(n.path, snapshot, context).state === "allowed") return n.path;
  }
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
