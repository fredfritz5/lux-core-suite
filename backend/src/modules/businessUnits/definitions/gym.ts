import gymRoutes from "../../gym/gymRoutes.js";
import gymMemberRoutes from "../../gym/gymMemberRoutes.js";
import gymTrainerRoutes from "../../gym/gymTrainerRoutes.js";
import gymFitnessAreaRoutes from "../../gym/gymFitnessAreaRoutes.js";
import gymEquipmentRoutes from "../../gym/gymEquipmentRoutes.js";
import gymClassRoutes from "../../gym/gymClassRoutes.js";
import gymAttendanceRoutes from "../../gym/gymAttendanceRoutes.js";
import gymPersonalTrainingRoutes from "../../gym/gymPersonalTrainingRoutes.js";
import gymRetailSaleRoutes from "../../gym/gymRetailSaleRoutes.js";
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
// EPIC 1 gap-closure — check-in/attendance, classes, 1:1 Personal
// Training (with the same real double-booking guarantee as Spa's
// appointments), retail POS, and Guest Portal integration are all real
// now — see gymClassService/gymAttendanceService/
// gymPersonalTrainingService/gymRetailSaleService.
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
    { label: "Classes", to: "/dashboard/gym/classes", icon: "CalendarRange", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.classes.view" },
    { label: "Attendance", to: "/dashboard/gym/attendance", icon: "IdCard", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.attendance.view" },
    { label: "Personal Training", to: "/dashboard/gym/personal-training", icon: "CalendarCheck", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.personalTraining.view" },
    { label: "Retail Sales", to: "/dashboard/gym/retail-sales", icon: "ShoppingBag", section: "Business Units", roles: ["OWNER", "GM"], resource: "gym.retail.view" },
    { label: "Reports", to: "/dashboard/gym/reports", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — same shared-panel
    // pattern as Accommodation/Restaurant (see accommodation.ts's
    // comments). Distinct from the cross-BU rollups (kept, unchanged).
    { label: "Inventory", to: "/dashboard/gym/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "inventory_report" },
    { label: "Staff", to: "/dashboard/gym/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    { label: "Finance", to: "/dashboard/gym/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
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
    { key: "gym.classes.view", label: "Gym — classes (view)", tier: "view" },
    { key: "gym.classes.manage", label: "Gym — classes (manage)", tier: "manage" },
    { key: "gym.attendance.view", label: "Gym — attendance (view)", tier: "view" },
    { key: "gym.attendance.manage", label: "Gym — attendance (manage)", tier: "manage" },
    { key: "gym.personalTraining.view", label: "Gym — personal training (view)", tier: "view" },
    { key: "gym.personalTraining.manage", label: "Gym — personal training (manage)", tier: "manage" },
    { key: "gym.retail.view", label: "Gym — retail sales (view)", tier: "view" },
    { key: "gym.retail.manage", label: "Gym — retail sales (manage)", tier: "manage" },
  ],
  routers: [
    gateRouter("gym", gymRoutes),
    gateRouter("gym", gymMemberRoutes),
    gateRouter("gym", gymTrainerRoutes),
    gateRouter("gym", gymFitnessAreaRoutes),
    gateRouter("gym", gymEquipmentRoutes),
    gateRouter("gym", gymClassRoutes),
    gateRouter("gym", gymAttendanceRoutes),
    gateRouter("gym", gymPersonalTrainingRoutes),
    gateRouter("gym", gymRetailSaleRoutes),
  ],
  // FULL, not READONLY — the guest routes resolve propertyId from
  // getActiveReservation (requires CHECKED_IN), same reasoning as
  // Conference & Events' customerPortal entry.
  customerPortal: [{ label: "Gym", to: "/account/gym", icon: "Dumbbell", requiredAccessLevel: "FULL" }],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 6,
};
