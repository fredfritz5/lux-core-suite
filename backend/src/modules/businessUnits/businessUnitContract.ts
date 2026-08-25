import type { Router } from "express";

// A sidebar link this unit contributes. Shaped to match role-nav.tsx's
// existing NavEntry exactly (minus `icon` being a real component, which a
// backend module can't ship) so merging a unit's nav into the static
// array on the frontend is a drop-in, not a translation. `icon` is a
// lucide-react component name string — the frontend looks it up in a
// small name -> component map (see src/lib/api/businessUnits.ts).
// `roles` is a plain string array matching Role.key for the tenant (was
// the UserRole enum before roles became data-driven — see modules/roles/).
export interface NavContribution {
  label: string;
  to: string;
  icon: string;
  section: string;
  roles: string[];
  resource?: string;
  // Explicit, deliberate ordering within its section — omitted (or equal)
  // falls back to declaration order as a stable tiebreaker (see
  // role-nav.tsx's getNavForRole). Additive: no existing entry's position
  // changes unless a definition file sets one.
  order?: number;
}

// Self-describing metadata only — which permission resources this unit's
// routes gate behind. Not merged into permissionCatalog.ts's Resource
// union at runtime (see registry.ts's header comment for why); a future
// unit introducing a genuinely new resource string still has to add it
// to permissionCatalog.ts by hand, same as every module has always done.
export interface ResourceContribution {
  key: string;
  label: string;
  tier: "manage" | "view";
}

// Mirrors the guest portal's existing tri-state access model
// (getGuestPortalAccessLevel / PortalAccessLevel in the frontend) — a
// unit's customer-portal section only shows once a guest's own access
// level meets this bar.
export type PortalAccessLevel = "LIMITED" | "FULL" | "READONLY";

export interface PortalSectionContribution {
  label: string;
  to: string;
  icon: string;
  requiredAccessLevel: PortalAccessLevel;
}

// The standard shape every Business Unit implements. A future unit
// (Restaurant, Spa, Gym...) is one new file implementing this interface
// plus one line in registry.ts — no other platform file needs to change
// for it to gain routes, nav, and a customer portal presence.
//
// Deliberately no `analytics`/`aiCapabilities` fields yet: nothing in
// this phase reads them, and adding fields later is additive, not a
// redesign — better than shipping unused shape now.
export interface BusinessUnitDefinition {
  id: string;
  name: string;
  description: string;
  icon: string;
  navigation: NavContribution[];
  resources: ResourceContribution[];
  routers: Router[];
  customerPortal: PortalSectionContribution[];
  dependencies?: string[];
  // Architecture only — no billing logic reads this yet. Lets a future
  // Subscription Engine phase know which units require a paid plan
  // without every unit needing a schema change to declare it then.
  subscription?: { tier: string; requiresSubscription: boolean };
  // Deliberate position within the sidebar's "Business Units" section —
  // Phase C's fix for ordering that used to be pure registry-array/
  // install order. Omitted (or equal) falls back to declaration order.
  order?: number;
}
