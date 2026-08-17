import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// Placeholder — see spa.ts's header comment for why this is deliberately
// empty beyond install/nav/placeholder-page.
export const coffeeShopBusinessUnit: BusinessUnitDefinition = {
  id: "coffee_shop",
  name: "Coffee Shop / Cafeteria",
  description: "Menu and orders for a standalone cafe. Not yet implemented — registered to prove an organization doesn't need Accommodation to exist.",
  icon: "Coffee",
  navigation: [
    { label: "Coffee Shop", to: "/dashboard/coffee-shop", icon: "Coffee", section: "Operations", roles: ["OWNER", "GM"] },
  ],
  resources: [],
  routers: [],
  customerPortal: [],
  subscription: { tier: "addon", requiresSubscription: true },
};
