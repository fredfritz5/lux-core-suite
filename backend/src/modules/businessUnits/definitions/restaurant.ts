import restaurantRoutes from "../../restaurant/restaurantRoutes.js";
import restaurantMenuRoutes from "../../restaurant/restaurantMenuRoutes.js";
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
    { label: "Tables", to: "/dashboard/restaurant/tables", icon: "Table2", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.tables.view" },
    { label: "Dining Areas", to: "/dashboard/restaurant/dining-areas", icon: "LayoutGrid", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.diningAreas.view" },
    { label: "Menu", to: "/dashboard/restaurant/menu", icon: "UtensilsCrossed", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.menu.view" },
    { label: "Categories", to: "/dashboard/restaurant/menu-categories", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "restaurant.menu.view" },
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
  ],
  routers: [gateRouter("restaurant", restaurantRoutes), gateRouter("restaurant", restaurantMenuRoutes)],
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
