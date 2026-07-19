import { Prisma } from "@prisma/client";

export interface GuestInput {
  name: string;
  phone?: string;
  email?: string;
}

// Dedupe returning guests by phone number, since that's the one contact
// detail almost every guest actually provides in this market (M-Pesa is
// phone-number-based). No phone match, or no phone at all, just creates a
// new guest record. Shared by every module that books something on a
// guest's behalf (reservations, facility bookings) so a returning guest is
// one row every booking type points to, not a name string duplicated per
// module.
export async function findOrCreateGuest(
  tx: Prisma.TransactionClient,
  tenantId: string,
  guest: GuestInput,
) {
  if (guest.phone) {
    const existing = await tx.guest.findFirst({ where: { tenantId, phone: guest.phone } });
    if (existing) return existing;
  }
  return tx.guest.create({
    data: { tenantId, name: guest.name, phone: guest.phone, email: guest.email },
  });
}
