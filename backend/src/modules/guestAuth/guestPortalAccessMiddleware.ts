import { safeMiddleware } from "../../shared/http/asyncHandler.js";
import type { Request, Response, NextFunction } from "express";
import { isBusinessUnitActiveForRequest, isBusinessUnitActiveAnywhere } from "../businessUnits/businessUnitService.js";
import { isBusinessUnitEntitled } from "../subscriptions/subscriptionService.js";
import { withTenant } from "../../shared/db/tenantContext.js";

// Both gates required everywhere below, same reasoning as
// businessUnitMiddleware.ts's requireBusinessUnit: "ENTITLED != ACTIVE."
// A tenant with no Subscription row is grandfathered by
// isBusinessUnitEntitled itself, so this never regresses a tenant that
// predates the entitlement system.
//
// Bug fix: this used to call the strict isBusinessUnitActive with no
// propertyId, which only ever checks for a tenant-wide install row — a
// perfectly normal per-property-only Accommodation install (see
// BusinessUnitInstallation's own unique-per-property support) would 403
// every guest with "doesn't offer a guest self-service portal" even
// though Accommodation was genuinely active at their own branch. Now uses
// the same property-aware isBusinessUnitActiveForRequest the staff-facing
// requireBusinessUnit already had to be fixed to use for exactly this bug
// class (see businessUnitMiddleware.ts's own comment).
async function isReallyActive(tenantId: string, businessUnitId: string, propertyId?: string): Promise<boolean> {
  const [active, entitled] = await Promise.all([
    isBusinessUnitActiveForRequest(tenantId, businessUnitId, propertyId),
    isBusinessUnitEntitled(tenantId, businessUnitId),
  ]);
  return active && entitled;
}

// Live gap-closure — requirePublicPortalAccess (below) still called
// isReallyActive with no propertyId at all, because at that point in the
// request there's no guest session yet, so no reservation to resolve one
// from — the exact case isBusinessUnitActiveForRequest's own contract
// says collapses to the strict tenant-wide-only check (see its `if
// (!propertyId)` branch). A tenant whose Accommodation install is
// property-scoped only (no tenant-wide row) could never log a single
// guest in — POST /guest-auth/login itself 403'd with "doesn't offer a
// guest self-service portal" even though the portal works fine once
// authenticated. This asks the coarser, correct question for a pre-login
// gate: "is this active for ANY branch of this tenant" — the finer
// per-branch question is already asked afterward by isReallyActive
// above, once requireGuestPortalAccess has a real reservation to resolve
// a propertyId from.
async function isReallyActiveAnywhere(tenantId: string, businessUnitId: string): Promise<boolean> {
  const [active, entitled] = await Promise.all([
    isBusinessUnitActiveAnywhere(tenantId, businessUnitId),
    isBusinessUnitEntitled(tenantId, businessUnitId),
  ]);
  return active && entitled;
}

// Which branch a logged-in guest's portal session pertains to — their most
// recent non-cancelled reservation, not the CHECKED_IN-only stricter
// activeReservation.ts helper (a guest legitimately has portal access
// before arrival, e.g. right after Front Desk activates it on a CONFIRMED
// booking, not just once checked in). No reservation at all (shouldn't
// normally happen — portal access is only ever granted from a real
// reservation) falls back to undefined, i.e. the pre-fix tenant-wide-only
// check, so this can never be stricter than before, only more accurate.
async function resolveGuestPropertyId(tenantId: string, guestId: string): Promise<string | undefined> {
  const reservation = await withTenant(tenantId, (tx) =>
    tx.reservation.findFirst({
      where: { guestId, status: { not: "CANCELLED" } },
      orderBy: { checkIn: "desc" },
      select: { propertyId: true },
    }),
  );
  return reservation?.propertyId ?? undefined;
}

const PORTAL_UNAVAILABLE_MESSAGE = "This organization doesn't offer a guest self-service portal.";

// The Guest Self-Service Portal (guestAuthRoutes.ts's register/login/session
// + everything in guestPortalRoutes.ts) is specifically the "your stay"
// experience — it only makes sense for an organization that has
// Accommodation installed and ACTIVE. A Spa-only or Restaurant-only
// organization must never expose this surface, even though the underlying
// Guest/FacilityBooking data model itself doesn't require a Reservation
// (confirmed: a Guest row can exist purely from booking a Facility). This
// is deliberately a *product* boundary enforced here, not a data-model one
// — the already-separate, already-unauthenticated
// POST /public/facility-bookings path is completely untouched by this gate.
//
// Two variants because guest identity is established at two different
// points: requireGuestPortalAccess runs after requireGuestAuth (an
// existing guest session, req.guestAuth.tenantId); requirePublicPortalAccess
// runs after publicTenantMiddleware (no session yet — registering or
// logging in for the first time, req.publicTenantId).
export async function requireGuestPortalAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.guestAuth) {
    res.status(401).json({ error: "Not logged in" });
    return;
  }
  const propertyId = await resolveGuestPropertyId(req.guestAuth.tenantId, req.guestAuth.guestId);
  const active = await isReallyActive(req.guestAuth.tenantId, "accommodation", propertyId);
  if (!active) {
    res.status(403).json({ error: PORTAL_UNAVAILABLE_MESSAGE });
    return;
  }
  next();
}

export async function requirePublicPortalAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.publicTenantId) {
    res.status(404).json({ error: "This site isn't connected to a property yet" });
    return;
  }
  const active = await isReallyActiveAnywhere(req.publicTenantId, "accommodation");
  if (!active) {
    res.status(403).json({ error: PORTAL_UNAVAILABLE_MESSAGE });
    return;
  }
  next();
}

// A parameterized generalization of requireGuestPortalAccess's hardcoded
// "accommodation" check — for a Business Unit's own guest-facing routes
// once the guest is already inside the portal (Restaurant's read-only menu
// today; a future unit's own guest-facing routes reuse this directly
// rather than each hand-rolling the same check). Always used *alongside*
// requireGuestPortalAccess, never instead of it — the portal has to exist
// at all (Accommodation active) before asking whether some other unit's
// guest-facing surface is also active.
export function requireGuestBusinessUnitActive(businessUnitId: string) {
  return safeMiddleware(async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.guestAuth) {
      res.status(401).json({ error: "Not logged in" });
      return;
    }
    const propertyId = await resolveGuestPropertyId(req.guestAuth.tenantId, req.guestAuth.guestId);
    const active = await isReallyActive(req.guestAuth.tenantId, businessUnitId, propertyId);
    if (!active) {
      res.status(403).json({ error: `This organization doesn't have the "${businessUnitId}" business unit installed and active.` });
      return;
    }
    next();
  });
}
