import barRoutes from "../../bar/barRoutes.js";
import barDrinkRoutes from "../../bar/barDrinkRoutes.js";
import barOrderRoutes from "../../bar/barOrderRoutes.js";
import barOpsRoutes from "../../barOps/barOpsRoutes.js";
import barModifierRoutes from "../../bar/barModifierRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 7 Phase 1 — the first Business Unit built with no pre-existing
// placeholder to convert (unlike Restaurant/Spa/Gym/Conference & Events/
// Coffee Shop, all of which started as a self-labeled "not yet
// implemented" entry already sitting in registry.ts). This file is new,
// and registry.ts itself needed a real edit to register it — the
// registry's own design already anticipated this exact situation.
//
// Deliberately standalone-capable: every model in barService.ts/
// barDrinkService.ts is tenantId-only, no propertyId, no dependency on
// Accommodation. No FacilityType collision exists for bar/lounge in the
// pre-existing generic Facility system.
//
// Tables and seats are two distinct seating concepts a bar genuinely
// needs (sitting at a table vs. sitting at the bar counter itself) —
// see barService.ts's header comment for why both block area deletion.
// BarDrink.isAlcoholic is Phase 1's minimal, concrete response to the
// "implement jurisdiction-appropriate legal/compliance controls"
// instruction — a real data flag for later phases to act on, not
// enforcement logic itself (nothing to enforce against yet — no ordering
// flow exists this phase).
//
// Phase D3 — Orders is the Master POS pattern-setter (see
// barOrderService.ts's header comment): a real transaction/payment
// capability, not just catalog management.
//
// Phase 6 (Guest Portal completion, 2026-08-31) — customerPortal now
// exposes account.bar.tsx, backed by the already-existing
// GET /guest/bar/drinks + POST/GET /guest/bar/orders routes (both
// gated by requireGuestBusinessUnitActive("bar") independently of this
// nav entry). FULL, not READONLY — same reasoning as Gym/Conference &
// Events' entries: ordering is a real transactional action.
export const barBusinessUnit: BusinessUnitDefinition = {
  id: "bar",
  name: "Bar & Lounge",
  description: "Areas, tables, seats, drinks, and orders for organizations that run a bar or lounge, with or without Accommodation.",
  icon: "Martini",
  navigation: [
    { label: "Dashboard", to: "/dashboard/bar", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "bar.dashboard.view" },
    { label: "Orders", to: "/dashboard/bar/orders", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM"], resource: "bar.orders.view" },
    { label: "Areas", to: "/dashboard/bar/areas", icon: "DoorOpen", section: "Business Units", roles: ["OWNER", "GM"], resource: "bar.areas.view" },
    { label: "Seating", to: "/dashboard/bar/seating", icon: "Armchair", section: "Business Units", roles: ["OWNER", "GM"], resource: "bar.seating.view" },
    { label: "Drinks", to: "/dashboard/bar/drinks", icon: "Martini", section: "Business Units", roles: ["OWNER", "GM"], resource: "bar.drinks.view" },
    { label: "Drink Categories", to: "/dashboard/bar/drink-categories", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "bar.drinks.view" },
    { label: "Modifiers", to: "/dashboard/bar/modifiers", icon: "ListChecks", section: "Business Units", roles: ["OWNER", "GM"], resource: "bar.modifiers.view" },
    // Shared with Restaurant/Coffee Shop (recipeRoutes.ts's own
    // polymorphic itemType support) — reachable here too so a Bar-only
    // tenant with no Restaurant installed can still link a recipe for
    // its own drinks. See restaurant.ts's matching entry.
    { label: "Recipes", to: "/dashboard/restaurant/recipes", icon: "ClipboardList", section: "Business Units", roles: ["OWNER", "GM"], resource: "bar.drinks.view" },
    { label: "Reports", to: "/dashboard/bar/reports", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — same shared-panel
    // pattern as Accommodation/Restaurant (see accommodation.ts's
    // comments). Distinct from the cross-BU rollups (kept, unchanged).
    { label: "Inventory", to: "/dashboard/bar/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "inventory_report" },
    { label: "Staff", to: "/dashboard/bar/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    { label: "Finance", to: "/dashboard/bar/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
    { label: "Settings", to: "/dashboard/bar/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "bar.dashboard.view", label: "Bar — dashboard", tier: "view" },
    { key: "bar.areas.view", label: "Bar — areas (view)", tier: "view" },
    { key: "bar.areas.manage", label: "Bar — areas (manage)", tier: "manage" },
    { key: "bar.seating.view", label: "Bar — seating (view)", tier: "view" },
    { key: "bar.seating.manage", label: "Bar — seating (manage)", tier: "manage" },
    { key: "bar.drinks.view", label: "Bar — drinks (view)", tier: "view" },
    { key: "bar.drinks.manage", label: "Bar — drinks (manage)", tier: "manage" },
    { key: "bar.modifiers.view", label: "Bar — modifiers (view)", tier: "view" },
    { key: "bar.modifiers.manage", label: "Bar — modifiers (manage)", tier: "manage" },
    { key: "bar.orders.view", label: "Bar — orders (view)", tier: "view" },
    { key: "bar.orders.manage", label: "Bar — orders (manage)", tier: "manage" },
  ],
  routers: [gateRouter("bar", barRoutes), gateRouter("bar", barDrinkRoutes), gateRouter("bar", barOrderRoutes), gateRouter("bar", barModifierRoutes), gateRouter("bar", barOpsRoutes)],
  customerPortal: [{ label: "Bar & Lounge", to: "/account/bar", icon: "Martini", requiredAccessLevel: "FULL" }],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 3,
};
