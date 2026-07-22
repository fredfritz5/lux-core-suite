import bcrypt from "bcryptjs";
import { withTenant } from "../../shared/db/tenantContext.js";

export class NoGuestRecordError extends Error {
  constructor() {
    super("We don't have a reservation on file for that phone number yet.");
  }
}

export class AccountAlreadyExistsError extends Error {
  constructor() {
    super("An account already exists for this phone number — try logging in instead.");
  }
}

export class EmailAlreadyInUseError extends Error {
  constructor() {
    super("Another account at this property already uses that email.");
  }
}

export class InvalidCredentialsError extends Error {
  constructor() {
    super("Invalid email or password.");
  }
}

// A guest can only ever activate portal access on a Guest row that already
// exists — and a Guest row only ever exists because a real booking created
// one (see guestService.findOrCreateGuest, deduped by phone). This is the
// architectural rule from the guest-website vision: browsing/booking is
// anonymous, an account is something you're issued *after* you've actually
// booked, never something you can create out of thin air.
export async function registerGuestAccount(
  tenantId: string,
  input: { phone: string; email: string; password: string },
) {
  return withTenant(tenantId, async (tx) => {
    const guest = await tx.guest.findFirst({ where: { tenantId, phone: input.phone } });
    if (!guest) throw new NoGuestRecordError();
    if (guest.passwordHash) throw new AccountAlreadyExistsError();

    // Email isn't deduped the way phone is (see guestService.ts), so two
    // different guest rows could otherwise both try to claim the same
    // email as their login — reject the second one rather than let two
    // accounts silently share a sign-in identity.
    const emailTaken = await tx.guest.findFirst({
      where: { tenantId, email: input.email, passwordHash: { not: null }, id: { not: guest.id } },
    });
    if (emailTaken) throw new EmailAlreadyInUseError();

    const passwordHash = await bcrypt.hash(input.password, 10);
    return tx.guest.update({ where: { id: guest.id }, data: { email: input.email, passwordHash } });
  });
}

export async function loginGuest(tenantId: string, input: { email: string; password: string }) {
  return withTenant(tenantId, async (tx) => {
    const guest = await tx.guest.findFirst({
      where: { tenantId, email: input.email, passwordHash: { not: null } },
    });
    const valid = guest?.passwordHash ? await bcrypt.compare(input.password, guest.passwordHash) : false;
    if (!guest || !valid) throw new InvalidCredentialsError();
    return guest;
  });
}

// Same email-collision rule as registration — a guest changing their email
// to one another passworded account already logs in with would silently
// let two accounts share a sign-in identity, so it's rejected the same way.
export async function updateGuestProfile(
  tenantId: string,
  guestId: string,
  input: { name: string; email: string; phone: string },
) {
  return withTenant(tenantId, async (tx) => {
    const emailTaken = await tx.guest.findFirst({
      where: { tenantId, email: input.email, passwordHash: { not: null }, id: { not: guestId } },
    });
    if (emailTaken) throw new EmailAlreadyInUseError();

    return tx.guest.update({ where: { id: guestId }, data: input });
  });
}
