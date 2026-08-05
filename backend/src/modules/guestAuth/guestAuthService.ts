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

export class InvalidOrExpiredTokenError extends Error {
  constructor() {
    super("This link is invalid or has expired — ask front desk to resend your portal invite.");
  }
}

export class IncorrectCurrentPasswordError extends Error {
  constructor() {
    super("Current password is incorrect.");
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

// Consumes the activation/reset token from guestPortalActivationService —
// scoped by tenantId same as everything else (resolved from the ?preview=
// slug carried on the link, via the same x-tenant-slug header mechanism
// every other public guest route uses), so a token can only ever be
// redeemed against the one tenant it was actually issued for.
export async function setGuestPasswordFromToken(
  tenantId: string,
  input: { token: string; password: string },
) {
  return withTenant(tenantId, async (tx) => {
    const guest = await tx.guest.findFirst({
      where: { tenantId, passwordResetToken: input.token },
    });
    if (!guest || !guest.passwordResetExpiresAt || guest.passwordResetExpiresAt < new Date()) {
      throw new InvalidOrExpiredTokenError();
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    return tx.guest.update({
      where: { id: guest.id },
      data: {
        passwordHash,
        passwordResetToken: null,
        passwordResetExpiresAt: null,
        portalActivatedAt: guest.portalActivatedAt ?? new Date(),
      },
    });
  });
}

// Clears the guest's password the moment their stay ends — an immediate,
// full lockout rather than the earlier READONLY-only downgrade. A session
// token issued before checkout is still cryptographically valid, so this
// alone doesn't kill an already-open session; requireGuestAuth checks
// passwordHash live on every request specifically so clearing it here
// actually takes effect immediately, not just on the next login attempt.
// Their NEXT stay reactivates the portal exactly like a first-time guest —
// activateGuestPortal already only issues a new password-setup email when
// !guest.passwordHash, so this reuses that path with no new mechanism.
export async function expireGuestPassword(tenantId: string, guestId: string) {
  return withTenant(tenantId, (tx) =>
    tx.guest.update({ where: { id: guestId }, data: { passwordHash: null } }),
  );
}

// A logged-in guest changing their own password, current-password
// verified — distinct from setGuestPasswordFromToken above (which trusts
// a one-time emailed token instead, for someone who can't log in at all
// yet). Always clears passwordIsTemporary: whatever password they land on
// through this path, it's one they chose themselves, not the one emailed
// to them at activation.
export async function changeGuestPassword(
  tenantId: string,
  guestId: string,
  input: { currentPassword: string; newPassword: string },
) {
  return withTenant(tenantId, async (tx) => {
    const guest = await tx.guest.findUniqueOrThrow({ where: { id: guestId } });
    const valid = guest.passwordHash ? await bcrypt.compare(input.currentPassword, guest.passwordHash) : false;
    if (!valid) throw new IncorrectCurrentPasswordError();

    const passwordHash = await bcrypt.hash(input.newPassword, 10);
    return tx.guest.update({
      where: { id: guestId },
      data: { passwordHash, passwordIsTemporary: false },
    });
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
