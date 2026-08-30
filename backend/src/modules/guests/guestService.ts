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

// Dedupe returning guests by phone number first — that's the one contact
// detail almost every guest actually provides in this market (M-Pesa is
// phone-number-based) — falling back to email when phone doesn't match or
// wasn't given (e.g. a guest who booked online with just an email the
// first time, then gives a phone number at the desk the second time).
// No match on either just creates a new guest record. Shared by every
// module that books something on a guest's behalf (reservations, facility
// bookings) so a returning guest is one row every booking type points to,
// not a name string duplicated per module.
export async function findOrCreateGuest(
  tx: Prisma.TransactionClient,
  tenantId: string,
  guest: GuestInput,
) {
  if (guest.phone) {
    const existing = await tx.guest.findFirst({ where: { tenantId, phone: guest.phone } });
    if (existing) return existing;
  }
  if (guest.email) {
    const existing = await tx.guest.findFirst({ where: { tenantId, email: guest.email } });
    if (existing) return existing;
  }
  return tx.guest.create({
    data: { tenantId, name: guest.name, phone: guest.phone, email: guest.email },
  });
}

// Staff-facing "does this guest already exist" lookup — powers a
// search-as-you-type affordance on guest-entry forms (New Reservation,
// etc.) so staff can pick a returning guest instead of re-typing details
// that create a near-duplicate record findOrCreateGuest's exact-match
// wouldn't catch (a typo'd phone digit, a guest who gives their email
// this time instead of their phone). Partial, case-insensitive match
// across name/phone/email; capped since this is an autocomplete, not a
// report.
export async function searchGuests(tx: Prisma.TransactionClient, tenantId: string, query: string) {
  return tx.guest.findMany({
    where: {
      tenantId,
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { phone: { contains: query } },
        { email: { contains: query, mode: "insensitive" } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
}
