import type { ReservationStatus } from "@prisma/client";

// What a guest can do is driven entirely by the reservation's real status —
// never a separate flag to keep in sync by hand. A guest with several
// reservations (a returning guest) gets a different access level per stay,
// computed fresh each time, not stored anywhere.
export type GuestPortalAccessLevel = "LIMITED" | "FULL" | "READONLY";

export function getGuestPortalAccessLevel(status: ReservationStatus): GuestPortalAccessLevel {
  switch (status) {
    case "CONFIRMED":
    case "CHECKING_IN":
      // Booked, but front desk hasn't finished checking them in yet —
      // pre-arrival services only (view booking, online check-in, contact
      // reception), not room service or facility bookings that assume
      // they're already on the property.
      return "LIMITED";
    case "CHECKED_IN":
      return "FULL";
    case "CHECKED_OUT":
    case "CANCELLED":
    case "NO_SHOW":
      // Nothing left to do for this stay — view-only (past folio, profile,
      // hotel contact details). A future reservation gets its own fresh
      // LIMITED/FULL level; this never blocks that.
      return "READONLY";
  }
}

// A guest with several reservations (a returning guest, or one mid-stay
// with another already booked ahead) gets the *most permissive* level any
// single one of their reservations currently grants — FULL beats LIMITED
// beats READONLY. This is what "the portal" as a whole (not one specific
// stay's page) should gate itself on.
const RANK: Record<GuestPortalAccessLevel, number> = { READONLY: 0, LIMITED: 1, FULL: 2 };

export function getOverallPortalAccessLevel(statuses: ReservationStatus[]): GuestPortalAccessLevel {
  if (statuses.length === 0) return "READONLY";
  return statuses
    .map(getGuestPortalAccessLevel)
    .reduce((best, level) => (RANK[level] > RANK[best] ? level : best));
}
