import type { Reservation, ReservationStatus } from "@/lib/api/types";

// Purely presentational — what to show and say, never what to allow. Real
// authorization is still the backend's 3-tier PortalAccessLevel
// (guestPortalAccess.ts) and, per-endpoint, getActiveReservation — this
// never gates an API call on its own, only which section of the UI reads
// as "yours to look at right now."
export type GuestJourneyStage =
  | "CONFIRMED"
  | "PREPARING_ARRIVAL"
  | "ARRIVAL_DAY"
  | "DURING_STAY"
  | "CHECKOUT_DAY"
  | "CHECKED_OUT"
  | "NO_STAY";

function daysUntil(date: string, now: Date): number {
  const target = new Date(date);
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function guestJourneyStage(
  reservation: Reservation | undefined,
  now: Date = new Date(),
): GuestJourneyStage {
  if (!reservation) return "NO_STAY";
  const status: ReservationStatus = reservation.status;

  if (status === "CANCELLED" || status === "NO_SHOW") return "NO_STAY";
  if (status === "CHECKED_OUT") return "CHECKED_OUT";

  if (status === "CHECKED_IN") {
    // The last day of the stay reads as Checkout Day the moment it starts,
    // not just once the clock's actually close to checkout time — a guest
    // waking up on their departure date should see checkout front and
    // center all day, not just in the final hours.
    return daysUntil(reservation.checkOut, now) <= 1 ? "CHECKOUT_DAY" : "DURING_STAY";
  }

  // CONFIRMED or CHECKING_IN from here — front desk actively starting
  // check-in is always "arrival day" regardless of the calendar date.
  if (status === "CHECKING_IN") return "ARRIVAL_DAY";
  const untilCheckIn = daysUntil(reservation.checkIn, now);
  if (untilCheckIn <= 1) return "ARRIVAL_DAY";
  if (untilCheckIn <= 3) return "PREPARING_ARRIVAL";
  return "CONFIRMED";
}

export const STAGE_COPY: Record<GuestJourneyStage, { eyebrow: string; message: string }> = {
  CONFIRMED: {
    eyebrow: "Booked",
    message: "Your stay is confirmed. We'll be in touch as your arrival date gets closer.",
  },
  PREPARING_ARRIVAL: {
    eyebrow: "Almost time",
    message: "Your stay is coming up soon — everything's on track for your arrival.",
  },
  ARRIVAL_DAY: {
    eyebrow: "Today's the day",
    message: "We're expecting you today. Front desk will have your room ready.",
  },
  DURING_STAY: {
    eyebrow: "You're here",
    message: "Enjoy your stay — everything below is ready for you.",
  },
  CHECKOUT_DAY: {
    eyebrow: "Departure day",
    message: "Today's your last day with us. Settle up and check out whenever you're ready.",
  },
  CHECKED_OUT: { eyebrow: "Thank you", message: "We hope you enjoyed your stay. Come back soon." },
  NO_STAY: { eyebrow: "No active stay", message: "Book your next stay whenever you're ready." },
};
