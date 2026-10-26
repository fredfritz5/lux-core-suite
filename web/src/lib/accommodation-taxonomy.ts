import type { AccommodationOperatingModel, OccupancyKind } from "@/lib/api/types";

// AC-S2 — the five Accommodation operating models are retired from the product: every property sells rooms one way.
// This file used to hold the whole model, setup and building vocabulary. What remains is small and deliberate:
//   * MODEL_LABEL names a model ONLY so audit-log entries written before the simplification still read properly;
//   * the occupancy labels and the stay-date formatter used by the conflict list.
// Pure data and pure functions (no React, no fetch), unit-tested in tests/accommodation/taxonomy.test.ts.

// Historical audit entries ("accommodation_model" resources) only. Never offered as a choice anywhere.
export const MODEL_LABEL: Record<AccommodationOperatingModel, string> = {
  HOTEL_LODGE: "Hotel / Lodge",
  SHORT_STAY_RENTAL: "Short-Stay Rental",
  SERVICED_APARTMENT: "Serviced Apartment",
  EXTENDED_STAY: "Extended Stay",
  RESIDENTIAL_RENTAL: "Residential Rental",
};

// What is occupying a room on given dates, in the words a front-desk user expects.
export const OCCUPANCY_KIND_LABEL: Record<OccupancyKind, string> = {
  RESERVATION_STAY: "Stay",
  HOLD: "Hold",
  MAINTENANCE_BLOCK: "Maintenance",
  OWNER_BLOCK: "Owner / closed",
  TENANCY: "Tenancy",
};

export function occupancyKindLabel(kind: string): string {
  return OCCUPANCY_KIND_LABEL[kind as OccupancyKind] ?? kind.toLowerCase().replace(/_/g, " ");
}

// "2026-11-03" or an ISO timestamp -> "3 Nov 2026" (UTC, so a date-only value never shifts a day).
export function formatStayDate(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
