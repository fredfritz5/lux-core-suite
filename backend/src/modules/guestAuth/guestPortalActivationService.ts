import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { sendEmail } from "../../shared/email/email.js";
import { generateTemporaryPassword } from "../../shared/security/tempPassword.js";
import { renderTemporaryPasswordEmail } from "./temporaryPasswordEmailTemplate.js";
import { renderPasswordResetEmail } from "./passwordResetEmailTemplate.js";
import { maskEmail, recordAuditEvent } from "../../shared/audit/auditLog.js";

export class ReservationNotFoundError extends Error {
  constructor() {
    super("Reservation not found");
  }
}

export class GuestHasNoEmailError extends Error {
  constructor() {
    super("This guest has no email on file. Add one before activating the portal.");
  }
}

const RESET_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// Front desk's one action to turn a booking into portal access. Never
// creates a second account for a returning guest — Reservation.guestId
// already links this stay to whichever Guest row findOrCreateGuest
// resolved at booking time (deduped by phone), so "attach the reservation"
// is already true before this even runs. Always issues a fresh,
// system-generated temporary password and emails it directly (rather than
// a "set your own password" link) — simpler for a guest reading this on
// their phone, and the same action works unchanged as "reactivate" for a
// guest whose access was previously switched off (see
// deactivateGuestPortal): passwordHash being null is passwordHash being
// null, whether this is truly the first time or not.
export async function activateGuestPortal(tenantId: string, reservationId: string, siteOrigin: string) {
  // sendEmail is a real call to an external API — deliberately done AFTER
  // this transaction closes, not inside it. Prisma's interactive
  // transactions have a hard timeout (5s by default); an email provider
  // running slow could exceed it and roll back the password write out
  // from under an email that already went out, leaving the guest holding
  // a temporary password that was never actually saved.
  const { reservation, tenant, isReactivation, temporaryPassword } = await withTenant(tenantId, async (tx) => {
    const [reservation, tenant] = await Promise.all([
      tx.reservation.findUnique({
        where: { id: reservationId },
        include: { guest: true, room: true, property: true },
      }),
      tx.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
    ]);
    if (!reservation) throw new ReservationNotFoundError();
    if (!reservation.guest.email) throw new GuestHasNoEmailError();

    const isReactivation = reservation.guest.portalActivatedAt !== null;
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);

    await tx.guest.update({
      where: { id: reservation.guestId },
      data: {
        passwordHash,
        passwordIsTemporary: true,
        portalActivatedAt: reservation.guest.portalActivatedAt ?? new Date(),
        // Supersedes any outstanding forgot-password token — no reason to
        // leave one live once the password's just been reset this way.
        passwordResetToken: null,
        passwordResetExpiresAt: null,
      },
    });

    // WP-8B — same transaction as the credential write. The temporary
    // password (and its hash) never enter the audit record.
    await recordAuditEvent(tx, tenantId, {
      action: "guest.portal.activated",
      resourceType: "guest",
      resourceId: reservation.guestId,
      propertyId: reservation.propertyId,
      businessUnitId: "accommodation",
      metadata: { reservationId: reservation.id, reactivation: isReactivation, loginEmail: maskEmail(reservation.guest.email) },
    });

    return { reservation, tenant, isReactivation, temporaryPassword };
  });

  const html = renderTemporaryPasswordEmail({
    guestName: reservation.guest.name,
    hotelName: tenant.name,
    reservationId: reservation.id,
    roomLabel: reservation.room.label,
    checkIn: reservation.checkIn,
    checkOut: reservation.checkOut,
    temporaryPassword,
    // /account isn't path-scoped by tenant slug (unlike /{slug}/guest) —
    // a fresh browser opening this from an email has no session context
    // at all, so the slug rides along as ?preview=, the exact same query
    // param client.ts already captures globally on any page load (not
    // just the guest-site routes) and carries forward via the
    // x-tenant-slug header for the rest of the session.
    loginUrl: `${siteOrigin}/account/login?preview=${tenant.slug}`,
    isReactivation,
  });

  const emailResult = await sendEmail({
    to: reservation.guest.email!,
    subject: isReactivation
      ? `Your ${tenant.name} guest portal access has been reactivated`
      : `Your ${tenant.name} guest portal is ready`,
    html,
  });

  // Returned alongside the email result, not just logged — email delivery
  // is genuinely unreliable right now (see the Gmail-SMTP-on-a-free-tier-
  // host situation), so front desk needs a way to read the guest their
  // login off the screen and hand it over directly (in person, WhatsApp,
  // a note) regardless of whether the email actually lands. Shown once,
  // here, right after generation — never stored anywhere beyond this
  // response, since only the bcrypt hash persists.
  return {
    guestId: reservation.guestId,
    username: reservation.guest.email!,
    temporaryPassword,
    emailSent: emailResult.delivered,
    emailError: emailResult.error,
  };
}

// Staff-triggered from the reservation page — revokes portal access
// immediately, the same mechanism checkout already applies automatically
// (see checkoutPasswordExpirySubscriber.ts), just available on demand
// rather than only at checkout: a booking issue, a security concern, or
// simply a guest asking for it. portalActivatedAt is deliberately left
// untouched — it still answers "has this guest ever had portal access,"
// not "do they have it right now"; that distinction is exactly what lets
// the reservations page tell "Activate" (never activated) apart from
// "Reactivate" (deactivated, needs a fresh temporary password).
//
// WP-8A1 (PF-10c) — contextPropertyId is the caller's resolved property
// context; a mismatch throws PropertyMismatchError before any write, so a
// branch-restricted user can't revoke another branch's guest login.
export async function deactivateGuestPortal(tenantId: string, reservationId: string, contextPropertyId: string | undefined) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await tx.reservation.findUnique({ where: { id: reservationId } });
    if (!reservation) throw new ReservationNotFoundError();
    assertPropertyContextMatch(reservation.propertyId, contextPropertyId);
    await tx.guest.update({
      where: { id: reservation.guestId },
      data: { passwordHash: null, passwordIsTemporary: false },
    });
    await recordAuditEvent(tx, tenantId, {
      action: "guest.portal.deactivated",
      resourceType: "guest",
      resourceId: reservation.guestId,
      propertyId: reservation.propertyId,
      businessUnitId: "accommodation",
      metadata: { reservationId: reservation.id },
    });
    return { guestId: reservation.guestId };
  });
}

// Guest-initiated (unauthenticated, from /account/login's "Forgot password?"
// link) — reuses the exact same passwordResetToken/passwordResetExpiresAt
// fields and /account/activate redemption flow as activateGuestPortal
// above, since "consume a token, set a new password" is identical either
// way; only how the token gets issued differs. Deliberately silent on no
// match (never throws, never signals which branch ran) — the route always
// returns the same generic response, so this can't be used to probe which
// emails have a portal account.
export async function requestGuestPasswordReset(tenantId: string, email: string, siteOrigin: string): Promise<void> {
  // Same reasoning as activateGuestPortal above — sendEmail happens after
  // this transaction closes, not inside it.
  const result = await withTenant(tenantId, async (tx) => {
    const guest = await tx.guest.findFirst({ where: { tenantId, email, passwordHash: { not: null } } });
    if (!guest) return null;

    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const token = crypto.randomBytes(32).toString("hex");
    await tx.guest.update({
      where: { id: guest.id },
      data: { passwordResetToken: token, passwordResetExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
    });

    return { guest, tenant, token };
  });
  if (!result) return;

  const { guest, tenant, token } = result;
  const resetUrl = `${siteOrigin}/account/activate?token=${token}&preview=${tenant.slug}`;
  const html = renderPasswordResetEmail({ guestName: guest.name, hotelName: tenant.name, resetUrl });
  await sendEmail({ to: guest.email!, subject: `Reset your ${tenant.name} guest portal password`, html });
}
