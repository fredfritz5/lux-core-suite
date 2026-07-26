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
