import coffeeShopRoutes from "../../coffeeShop/coffeeShopRoutes.js";
import coffeeShopMenuRoutes from "../../coffeeShop/coffeeShopMenuRoutes.js";
import coffeeShopModifierRoutes from "../../coffeeShop/coffeeShopModifierRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 6 Phase 1 — replicates the Restaurant/Spa/Gym/Conference & Events
// Business Unit pattern. Deliberately standalone-capable: every model in
// coffeeShopService.ts/coffeeShopMenuService.ts/coffeeShopModifierService.ts
// is tenantId-only, no propertyId, no dependency on Accommodation.
//
// Modifiers are the one genuinely new concept this Epic introduces:
// reusable option groups (e.g. "Size", "Milk Type") attachable to many
// menu items via a join table, not per-item duplicated fields — the
// first Business Unit to need this.
//
// No quick-service POS/cashier shifts, order fulfillment, recipes/food-
// cost inventory, or Guest Portal menu exposure yet — all later phases
// (2-6). customerPortal stays empty this phase.
export const coffeeShopBusinessUnit: BusinessUnitDefinition = {
  id: "coffee_shop",
  name: "Coffee Shop / Cafeteria",
  description: "Counters, seating, menu, and modifiers for organizations that run a coffee shop or cafeteria — with or without Accommodation.",
  icon: "Coffee",
  navigation: [
    { label: "Dashboard", to: "/dashboard/coffee-shop", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.dashboard.view" },
    { label: "Counters", to: "/dashboard/coffee-shop/counters", icon: "DoorOpen", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.counters.view" },
    { label: "Seating Areas", to: "/dashboard/coffee-shop/seating-areas", icon: "Building2", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.seatingAreas.view" },
    { label: "Menu", to: "/dashboard/coffee-shop/menu", icon: "Coffee", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.menu.view" },
    { label: "Categories", to: "/dashboard/coffee-shop/menu-categories", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.menu.view" },
    { label: "Modifiers", to: "/dashboard/coffee-shop/modifiers", icon: "ListChecks", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.modifiers.view" },
    { label: "Settings", to: "/dashboard/coffee-shop/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "coffeeShop.dashboard.view", label: "Coffee Shop — dashboard", tier: "view" },
    { key: "coffeeShop.counters.view", label: "Coffee Shop — counters (view)", tier: "view" },
    { key: "coffeeShop.counters.manage", label: "Coffee Shop — counters (manage)", tier: "manage" },
    { key: "coffeeShop.seatingAreas.view", label: "Coffee Shop — seating areas (view)", tier: "view" },
    { key: "coffeeShop.seatingAreas.manage", label: "Coffee Shop — seating areas (manage)", tier: "manage" },
    { key: "coffeeShop.menu.view", label: "Coffee Shop — menu (view)", tier: "view" },
    { key: "coffeeShop.menu.manage", label: "Coffee Shop — menu (manage)", tier: "manage" },
    { key: "coffeeShop.modifiers.view", label: "Coffee Shop — modifiers (view)", tier: "view" },
    { key: "coffeeShop.modifiers.manage", label: "Coffee Shop — modifiers (manage)", tier: "manage" },
  ],
  routers: [
    gateRouter("coffee_shop", coffeeShopRoutes),
    gateRouter("coffee_shop", coffeeShopMenuRoutes),
    gateRouter("coffee_shop", coffeeShopModifierRoutes),
  ],
  customerPortal: [],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 4,
};
