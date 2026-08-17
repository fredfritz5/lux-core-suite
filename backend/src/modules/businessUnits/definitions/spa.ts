import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// A placeholder, not a product — proves the registry genuinely accepts a
// Business Unit that has nothing to do with Accommodation (no Property, no
// Room, zero routers) rather than describing that capability without ever
// exercising it. Real Spa functionality (appointments, therapists,
// packages) is a future, dedicated Business Unit Epic — this is
// deliberately empty beyond the minimum needed to install, appear in nav,
// and render a single "not yet implemented" page.
export const spaBusinessUnit: BusinessUnitDefinition = {
  id: "spa",
  name: "Spa & Wellness",
  description: "Appointments, treatments, and therapists. Not yet implemented — registered to prove an organization doesn't need Accommodation to exist.",
  icon: "Sparkles",
  navigation: [
    { label: "Spa", to: "/dashboard/spa", icon: "Sparkles", section: "Operations", roles: ["OWNER", "GM"] },
  ],
  resources: [],
  routers: [],
  customerPortal: [],
  subscription: { tier: "addon", requiresSubscription: true },
};
