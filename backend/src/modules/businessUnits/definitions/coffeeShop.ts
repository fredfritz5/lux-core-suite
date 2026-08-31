import coffeeShopRoutes from "../../coffeeShop/coffeeShopRoutes.js";
import coffeeShopMenuRoutes from "../../coffeeShop/coffeeShopMenuRoutes.js";
import coffeeShopModifierRoutes from "../../coffeeShop/coffeeShopModifierRoutes.js";
import coffeeShopOrderRoutes from "../../coffeeShop/coffeeShopOrderRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 6 Phase 1 — replicates the Restaurant/Spa/Gym/Conference & Events
// Business Unit pattern. Every model in coffeeShopService.ts/
// coffeeShopMenuService.ts/coffeeShopModifierService.ts/
// coffeeShopOrderService.ts is propertyId-scoped (not tenantId-only —
// updated Phase D3, when Orders/POS were added), no dependency on
// Accommodation.
//
// Modifiers are the one genuinely new concept this Epic introduces:
// reusable option groups (e.g. "Size", "Milk Type") attachable to many
// menu items via a join table, not per-item duplicated fields — the
// first Business Unit to need this.
//
// Phase D3 added real Orders/POS (coffeeShopOrderRoutes) — the second
// Business Unit (after Bar) to prove standalone POS via the generalized
// Payment model. Cashier shifts and recipes/food-cost inventory remain
// later phases.
//
// Phase 6 (Guest Portal completion, 2026-08-31) — customerPortal now
// exposes account.coffee-shop.tsx, backed by the already-existing
// GET /guest/coffee-shop/menu + POST/GET /guest/coffee-shop/orders
// routes (gated by requireGuestBusinessUnitActive("coffee_shop")
// independently of this nav entry).
export const coffeeShopBusinessUnit: BusinessUnitDefinition = {
  id: "coffee_shop",
  name: "Coffee Shop / Cafeteria",
  description: "Counters, seating, menu, modifiers, and orders for organizations that run a coffee shop or cafeteria — with or without Accommodation.",
  icon: "Coffee",
  navigation: [
    { label: "Dashboard", to: "/dashboard/coffee-shop", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.dashboard.view" },
    { label: "Orders", to: "/dashboard/coffee-shop/orders", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.orders.view" },
    { label: "Counters", to: "/dashboard/coffee-shop/counters", icon: "DoorOpen", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.counters.view" },
    { label: "Seating Areas", to: "/dashboard/coffee-shop/seating-areas", icon: "Building2", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.seatingAreas.view" },
    { label: "Menu", to: "/dashboard/coffee-shop/menu", icon: "Coffee", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.menu.view" },
    { label: "Categories", to: "/dashboard/coffee-shop/menu-categories", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.menu.view" },
    { label: "Modifiers", to: "/dashboard/coffee-shop/modifiers", icon: "ListChecks", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.modifiers.view" },
    // Shared with Restaurant/Bar (recipeRoutes.ts's own polymorphic
    // itemType support) — reachable here too so a Coffee-Shop-only
    // tenant with no Restaurant installed can still link a recipe for
    // its own items. See restaurant.ts's matching entry.
    { label: "Recipes", to: "/dashboard/restaurant/recipes", icon: "ClipboardList", section: "Business Units", roles: ["OWNER", "GM"], resource: "coffeeShop.menu.view" },
    { label: "Reports", to: "/dashboard/coffee-shop/reports", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — same shared-panel
    // pattern as Accommodation/Restaurant (see accommodation.ts's
    // comments). Distinct from the cross-BU rollups (kept, unchanged).
    { label: "Inventory", to: "/dashboard/coffee-shop/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "inventory_report" },
    { label: "Staff", to: "/dashboard/coffee-shop/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    { label: "Finance", to: "/dashboard/coffee-shop/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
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
    { key: "coffeeShop.orders.view", label: "Coffee Shop — orders (view)", tier: "view" },
    { key: "coffeeShop.orders.manage", label: "Coffee Shop — orders (manage)", tier: "manage" },
  ],
  routers: [
    gateRouter("coffee_shop", coffeeShopRoutes),
    gateRouter("coffee_shop", coffeeShopMenuRoutes),
    gateRouter("coffee_shop", coffeeShopModifierRoutes),
    gateRouter("coffee_shop", coffeeShopOrderRoutes),
  ],
  customerPortal: [{ label: "Coffee Shop", to: "/account/coffee-shop", icon: "Coffee", requiredAccessLevel: "FULL" }],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 4,
};
