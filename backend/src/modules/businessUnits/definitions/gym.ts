import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// Placeholder — see spa.ts's header comment for why this is deliberately
// empty beyond install/nav/placeholder-page.
export const gymBusinessUnit: BusinessUnitDefinition = {
  id: "gym",
  name: "Gym & Fitness",
  description: "Memberships, classes, and trainers. Not yet implemented — registered to prove an organization doesn't need Accommodation to exist.",
  icon: "Dumbbell",
  navigation: [
    { label: "Gym", to: "/dashboard/gym", icon: "Dumbbell", section: "Operations", roles: ["OWNER", "GM"] },
  ],
  resources: [],
  routers: [],
  customerPortal: [],
  subscription: { tier: "addon", requiresSubscription: true },
};
