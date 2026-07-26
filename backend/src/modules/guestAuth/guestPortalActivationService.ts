import crypto from "node:crypto";
import { withTenant } from "../../shared/db/tenantContext.js";
import { sendEmail } from "../../shared/email/email.js";
import { renderActivationEmail } from "./activationEmailTemplate.js";

export class ReservationNotFoundError extends Error {
  constructor() {
    super("Reservation not found");
  }
}

export class GuestHasNoEmailError extends Error {
  constructor() {
    super("This guest has no email on file — add one before activating the portal.");
  }
}

const RESET_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// Front desk's one action to turn a booking into portal access. Never
// creates a second account for a returning guest — Reservation.guestId
// already links this stay to whichever Guest row findOrCreateGuest
// resolved at booking time (deduped by phone), so "attach the reservation"
// is already true before this even runs. What this actually does:
// - First-ever activation (no passwordHash yet): issue a password-setup
//   token and email a "set your password" link.
// - Returning guest (already has a password from a previous stay): no
//   token needed, just email them that this new stay is ready to view.
export async function activateGuestPortal(tenantId: string, reservationId: string, siteOrigin: string) {
  return withTenant(tenantId, async (tx) => {
    const [reservation, tenant] = await Promise.all([
      tx.reservation.findUnique({
        where: { id: reservationId },
        include: { guest: true, room: true, property: true },
      }),
      tx.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
    ]);
    if (!reservation) throw new ReservationNotFoundError();
    if (!reservation.guest.email) throw new GuestHasNoEmailError();

    const needsPasswordSetup = !reservation.guest.passwordHash;
    let setPasswordUrl: string | null = null;

    if (needsPasswordSetup) {
      const token = crypto.randomBytes(32).toString("hex");
      await tx.guest.update({
        where: { id: reservation.guestId },
        data: {
          passwordResetToken: token,
          passwordResetExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
          portalActivatedAt: reservation.guest.portalActivatedAt ?? new Date(),
        },
      });
      // /account isn't path-scoped by tenant slug (unlike /{slug}/guest) —
      // a fresh browser opening this link from an email has no session
      // context at all, so the slug rides along as ?preview=, the exact
      // same query param client.ts already captures globally on any page
      // load (not just the guest-site routes) and carries forward via the
      // x-tenant-slug header for the rest of the session.
      setPasswordUrl = `${siteOrigin}/account/activate?token=${token}&preview=${tenant.slug}`;
    } else if (!reservation.guest.portalActivatedAt) {
      // Had a password already (e.g. set outside this flow) but never
      // formally marked activated — record it now without touching the
      // password itself.
      await tx.guest.update({ where: { id: reservation.guestId }, data: { portalActivatedAt: new Date() } });
    }

    const html = renderActivationEmail({
      guestName: reservation.guest.name,
      hotelName: tenant.name,
      reservationId: reservation.id,
      roomLabel: reservation.room.label,
      checkIn: reservation.checkIn,
      checkOut: reservation.checkOut,
      loginUrl: `${siteOrigin}/account/login?preview=${tenant.slug}`,
      setPasswordUrl,
    });

    const emailResult = await sendEmail({
      to: reservation.guest.email,
      subject: needsPasswordSetup
        ? `Set up your ${tenant.name} guest portal`
        : `Your upcoming stay at ${tenant.name}`,
      html,
    });

    return { guestId: reservation.guestId, emailSent: emailResult.delivered, emailError: emailResult.error };
  });
}
