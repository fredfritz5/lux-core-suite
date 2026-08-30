import restaurantRoutes from "../../restaurant/restaurantRoutes.js";
import restaurantMenuRoutes from "../../restaurant/restaurantMenuRoutes.js";
import restaurantReservationRoutes from "../../restaurant/restaurantReservationRoutes.js";
import promotionRoutes from "../../restaurant/promotionRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 2 Phase 1 — the first real (non-placeholder) Business Unit besides
// Accommodation. Deliberately standalone-capable: every restaurantRoutes.ts/
// restaurantMenuRoutes.ts model is tenantId-only, no propertyId, no
// dependency on Accommodation. See restaurantService.ts/restaurantMenuService.ts
// for the actual domain logic — this file only registers it.
//
// Note restaurantGuestRoutes.ts (GET /guest/restaurant/menu) is NOT listed
// in routers below — that array is staff-requireAuth-shaped via gateRouter.
// The guest-facing route is guest-session-shaped and mounted separately in
// server.ts, alongside guestPortalRoutes itself. customerPortal below is
// what makes it discoverable from the Guest Portal side.
export const restaurantBusinessUnit: BusinessUnitDefinition = {
  id: "restaurant",
  name: "Restaurant",
  description: "Dining areas, tables, and menu management for organizations that run a restaurant — with or without Accommodation.",
  icon: "UtensilsCrossed",
  navigation: [
    { label: "Dashboard", to: "/dashboard/restaurant", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.dashboard.view" },
    // EPIC 1 gap-closure — the POS/order-taking screen used to be a
    // separate, static, platform-level nav entry (role-nav.tsx's own
    // NAV array) rather than living inside Restaurant's own contributed
    // group, so a tenant with Restaurant installed had no visible link
    // to it from here. Reuses the exact same route/resource
    // (/dashboard/kitchen, "kitchen_orders") FRONT_DESK/KITCHEN's
    // existing role defaults already grant — moving where it's
    // *discoverable* from, not changing who can reach it.
    { label: "Orders (POS)", to: "/dashboard/kitchen", icon: "ChefHat", section: "Business Units", roles: ["OWNER", "GM", "KITCHEN", "FRONT_DESK"], resource: "kitchen_orders" },
    { label: "Tables", to: "/dashboard/restaurant/tables", icon: "Table2", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.tables.view" },
    { label: "Dining Areas", to: "/dashboard/restaurant/dining-areas", icon: "LayoutGrid", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.diningAreas.view" },
    { label: "Menu", to: "/dashboard/restaurant/menu", icon: "UtensilsCrossed", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.menu.view" },
    { label: "Categories", to: "/dashboard/restaurant/menu-categories", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.menu.view" },
    // Moved back here from role-nav.tsx's shared static section (user
    // feedback, 2026-08-30 — "recipes need to be under restaurant").
    // Combos & Packages was removed entirely (dashboard.restaurant.
    // combos.tsx deleted, no nav entry anywhere) per the same feedback —
    // a main dish is just sold as itself, no bundled-pricing concept
    // needed. Recipes' own page content still supports linking a recipe
    // for a Bar drink or Coffee Shop item (recipeRoutes.ts's own
    // polymorphic itemType support, unchanged) — see bar.ts/coffeeShop.ts
    // for the matching nav entries that keep it reachable for a
    // Bar-only/Coffee-Shop-only tenant with no Restaurant installed.
    { label: "Recipes", to: "/dashboard/restaurant/recipes", icon: "ClipboardList", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.recipes.view" },
    { label: "Reservations", to: "/dashboard/restaurant/reservations", icon: "CalendarCheck", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.reservations.view" },
    { label: "Promotions", to: "/dashboard/restaurant/promotions", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.promotions.view" },
    { label: "Reports", to: "/dashboard/restaurant/reports", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — Restaurant's own
    // Inventory/Staff+Leave+Permissions/Finance+Suppliers pages, same
    // shared-panel pattern as Accommodation's (see accommodation.ts's
    // own comments on each). Distinct from the cross-BU rollups at
    // /dashboard/inventory, /dashboard/staff, /dashboard/finance,
    // /dashboard/suppliers, /dashboard/permissions (all kept, unchanged).
    { label: "Inventory", to: "/dashboard/restaurant/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "KITCHEN", "ACCOUNTING"], resource: "inventory_report" },
    { label: "Staff", to: "/dashboard/restaurant/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    { label: "Finance", to: "/dashboard/restaurant/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
    { label: "Settings", to: "/dashboard/restaurant/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "restaurant.dashboard.view", label: "Restaurant — dashboard", tier: "view" },
    { key: "restaurant.diningAreas.view", label: "Restaurant — dining areas (view)", tier: "view" },
    { key: "restaurant.diningAreas.manage", label: "Restaurant — dining areas (manage)", tier: "manage" },
    { key: "restaurant.tables.view", label: "Restaurant — tables (view)", tier: "view" },
    { key: "restaurant.tables.manage", label: "Restaurant — tables (manage)", tier: "manage" },
    { key: "restaurant.menu.view", label: "Restaurant — menu (view)", tier: "view" },
    { key: "restaurant.menu.manage", label: "Restaurant — menu (manage)", tier: "manage" },
    { key: "restaurant.recipes.view", label: "Restaurant — recipes (view)", tier: "view" },
    { key: "restaurant.recipes.manage", label: "Restaurant — recipes (manage)", tier: "manage" },
    { key: "restaurant.reservations.view", label: "Restaurant — reservations (view)", tier: "view" },
    { key: "restaurant.reservations.manage", label: "Restaurant — reservations (manage)", tier: "manage" },
    { key: "restaurant.promotions.view", label: "Restaurant — promotions (view)", tier: "view" },
    { key: "restaurant.promotions.manage", label: "Restaurant — promotions (manage)", tier: "manage" },
  ],
  routers: [
    gateRouter("restaurant", restaurantRoutes),
    gateRouter("restaurant", restaurantMenuRoutes),
    // pricingRoutes (item-variants/combos) moved to a platform-level,
    // always-on mount in server.ts — see that file's own comment. It's
    // genuinely shared, polymorphic infrastructure (Bar now adopts it
    // too, Phase 3), not Restaurant-owned, so gating it behind
    // requireBusinessUnit("restaurant") was itself the bug: a Bar-only
    // tenant with no Restaurant installed couldn't reach its own drink
    // variants at all.
    // recipeRoutes moved to a platform-level, always-on mount in
    // server.ts alongside pricingRoutes — same reasoning, see that
    // file's comment.
    gateRouter("restaurant", restaurantReservationRoutes),
    gateRouter("restaurant", promotionRoutes),
  ],
  customerPortal: [
    // Read-only this phase — Restaurant owns the menu data, the Guest
    // Portal only displays it (restaurantMenuService.listGuestVisibleMenu).
    // READONLY is the lowest existing access tier: browsing a menu isn't
    // stay-specific the way "Your Room" or checkout is, so any logged-in
    // guest at an Accommodation+Restaurant organization can see it
    // regardless of check-in status.
    { label: "Dining", to: "/account/dining", icon: "UtensilsCrossed", requiredAccessLevel: "READONLY" },
  ],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 2,
};
