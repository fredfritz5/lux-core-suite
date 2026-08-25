import gymRoutes from "../../gym/gymRoutes.js";
import gymMemberRoutes from "../../gym/gymMemberRoutes.js";
import gymTrainerRoutes from "../../gym/gymTrainerRoutes.js";
import gymFitnessAreaRoutes from "../../gym/gymFitnessAreaRoutes.js";
import gymEquipmentRoutes from "../../gym/gymEquipmentRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 4 Phase 1 — replicates the Restaurant/Spa Business Unit pattern
// almost exactly. Deliberately standalone-capable: every model in
// gymService.ts/gymMemberService.ts/gymTrainerService.ts/
// gymFitnessAreaService.ts/gymEquipmentService.ts is tenantId-only, no
// propertyId, no dependency on Accommodation.
//
// The one genuine departure from Restaurant/Spa's precedent: membership
// status changes go through a real transition guard
// (gymMemberService.changeMembershipStatus), not "any authorized change
// allowed directly" — the spec explicitly calls for "an explicit
// membership state machine" here.
//
// No check-in/attendance engine, classes, or POS yet (later phases).
// customerPortal stays empty this phase — no Guest Portal integration.
//
// Not to be confused with the pre-existing, unrelated FacilityType.GYM /
// Facility / FacilityBooking system (propertyId-scoped, guest-bookable) —
// left untouched by this Business Unit entirely.
export const gymBusinessUnit: BusinessUnitDefinition = {
  id: "gym",
  name: "Gym & Fitness",
  description: "Membership plans, members, trainers, fitness areas, and equipment for organizations that run a gym — with or without Accommodation.",
  icon: "Dumbbell",
  navigation: [
    { label: "Dashboard", to: "/dashboard/gym", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.dashboard.view" },
    { label: "Membership Plans", to: "/dashboard/gym/membership-plans", icon: "CreditCard", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.plans.view" },
    { label: "Members", to: "/dashboard/gym/members", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.members.view" },
    { label: "Trainers", to: "/dashboard/gym/trainers", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.trainers.view" },
    { label: "Fitness Areas", to: "/dashboard/gym/fitness-areas", icon: "DoorOpen", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.fitnessAreas.view" },
    { label: "Equipment", to: "/dashboard/gym/equipment", icon: "Wrench", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.equipment.view" },
    { label: "Settings", to: "/dashboard/gym/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "gym.dashboard.view", label: "Gym — dashboard", tier: "view" },
    { key: "gym.plans.view", label: "Gym — membership plans (view)", tier: "view" },
    { key: "gym.plans.manage", label: "Gym — membership plans (manage)", tier: "manage" },
    { key: "gym.members.view", label: "Gym — members (view)", tier: "view" },
    { key: "gym.members.manage", label: "Gym — members (manage)", tier: "manage" },
    { key: "gym.trainers.view", label: "Gym — trainers (view)", tier: "view" },
    { key: "gym.trainers.manage", label: "Gym — trainers (manage)", tier: "manage" },
    { key: "gym.fitnessAreas.view", label: "Gym — fitness areas (view)", tier: "view" },
    { key: "gym.fitnessAreas.manage", label: "Gym — fitness areas (manage)", tier: "manage" },
    { key: "gym.equipment.view", label: "Gym — equipment (view)", tier: "view" },
    { key: "gym.equipment.manage", label: "Gym — equipment (manage)", tier: "manage" },
  ],
  routers: [
    gateRouter("gym", gymRoutes),
    gateRouter("gym", gymMemberRoutes),
    gateRouter("gym", gymTrainerRoutes),
    gateRouter("gym", gymFitnessAreaRoutes),
    gateRouter("gym", gymEquipmentRoutes),
  ],
  customerPortal: [],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 6,
};
