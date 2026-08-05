import { Prisma, type Guest } from "@prisma/client";

export interface GuestInput {
  name: string;
  phone?: string;
  email?: string;
}

export interface SafeGuest {
  id: string;
  tenantId: string;
  name: string;
  phone: string | null;
  email: string | null;
  createdAt: Date;
  portalActivatedAt: Date | null;
  // Derived, never the raw hash — lets the staff dashboard show
  // Activate/Reactivate/Deactivate correctly without ever seeing a
  // credential. True the moment a guest has a working password, whether
  // that came from activation, self-registration, or a password change.
  portalActive: boolean;
}

// Every reservation/booking endpoint that includes a Guest relation must
// route it through here before it reaches res.json — Guest carries real
// login credentials (passwordHash, passwordResetToken) that a reservation
// response has no business exposing, staff-facing or (worse) public.
export function toSafeGuest(guest: Guest): SafeGuest {
  return {
    id: guest.id,
    tenantId: guest.tenantId,
    name: guest.name,
    phone: guest.phone,
    email: guest.email,
    createdAt: guest.createdAt,
    portalActivatedAt: guest.portalActivatedAt,
    portalActive: guest.passwordHash !== null,
  };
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
