// Display names for the ten Business Units (backend registry ids). Display
// only — never an authorization input. Shared by the management
// workspaces (P1) and the permission grid.
export const BUSINESS_UNIT_NAMES: Record<string, string> = {
  accommodation: "Accommodation",
  restaurant: "Restaurant",
  bar: "Bar & Lounge",
  coffee_shop: "Coffee Shop",
  spa: "Spa & Wellness",
  gym: "Gym & Fitness",
  conference_events: "Conference & Events",
  laundry_services: "Laundry Services",
  pool_recreation: "Pool & Recreation",
  transportation: "Transportation",
};

export function businessUnitName(id: string | null | undefined): string {
  if (!id) return "Unassigned";
  return BUSINESS_UNIT_NAMES[id] ?? id;
}

// Each unit's own dashboard route (the page an operator opens to work in
// that unit). Accommodation's operational dashboard is /dashboard.
export const BUSINESS_UNIT_HOME: Record<string, string> = {
  accommodation: "/dashboard",
  restaurant: "/dashboard/restaurant",
  bar: "/dashboard/bar",
  coffee_shop: "/dashboard/coffee-shop",
  spa: "/dashboard/spa",
  gym: "/dashboard/gym",
  conference_events: "/dashboard/conference-events",
  laundry_services: "/dashboard/laundry-services",
  pool_recreation: "/dashboard/pool-recreation",
  transportation: "/dashboard/transportation",
};

// Each unit's own sales report page (all gated by `reports` + the unit).
export const BUSINESS_UNIT_REPORTS: Record<string, string> = {
  accommodation: "/dashboard/accommodation/reports",
  restaurant: "/dashboard/restaurant/reports",
  bar: "/dashboard/bar/reports",
  coffee_shop: "/dashboard/coffee-shop/reports",
  spa: "/dashboard/spa/reports",
  gym: "/dashboard/gym/reports",
  conference_events: "/dashboard/conference-events/reports",
  laundry_services: "/dashboard/laundry-services/reports",
  pool_recreation: "/dashboard/pool-recreation/reports",
  transportation: "/dashboard/transportation/reports",
};
