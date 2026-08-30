import type { Prisma } from "@prisma/client";

export class NoActiveStayError extends Error {
  constructor() {
    super("This is only available while you're checked in.");
  }
}

// Room Service, Laundry, Housekeeping requests, and Concierge all assume
// the guest is physically on the property right now — the same gate as
// the portal's own FULL access level (see guestAuth/guestPortalAccess.ts),
// just re-derived here at the point of use rather than trusted from the
// frontend, since a guest could otherwise hit these endpoints directly.
export async function getActiveReservation(
  tx: Prisma.TransactionClient,
  guestId: string,
) {
  const reservation = await tx.reservation.findFirst({
    where: { guestId, status: "CHECKED_IN" },
    orderBy: { checkIn: "desc" },
  });
  if (!reservation) throw new NoActiveStayError();
  return reservation;
}

// EPIC1 Phase 9 gap-closure — broader than getActiveReservation above:
// "which property is this guest's portal about right now" needs an
// answer for a guest who hasn't checked in yet (CONFIRMED/CHECKING_IN —
// browsing the portal before arrival is a real, supported stage, see
// account.index.tsx's own STAGE_COPY) or who just checked out
// (CHECKED_OUT — still reviewing their bill/portal), not only a guest
// physically on property. Returns null (never throws) when the guest
// has no reservation at all yet — callers fall back to their own
// tenant-wide default rather than erroring a portal page that must
// still render for a guest mid-registration.
export async function getRelevantReservation(
  tx: Prisma.TransactionClient,
  guestId: string,
) {
  const upcoming = await tx.reservation.findFirst({
    where: { guestId, status: { in: ["CONFIRMED", "CHECKING_IN", "CHECKED_IN"] } },
    orderBy: { checkIn: "asc" },
  });
  if (upcoming) return upcoming;
  return tx.reservation.findFirst({
    where: { guestId, status: "CHECKED_OUT" },
    orderBy: { checkOut: "desc" },
  });
}
