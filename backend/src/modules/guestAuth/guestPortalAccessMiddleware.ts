import type { Request, Response, NextFunction } from "express";
import { isBusinessUnitActive } from "../businessUnits/businessUnitService.js";
import { isBusinessUnitEntitled } from "../subscriptions/subscriptionService.js";

// Both gates required everywhere below, same reasoning as
// businessUnitMiddleware.ts's requireBusinessUnit: "ENTITLED != ACTIVE."
// A tenant with no Subscription row is grandfathered by
// isBusinessUnitEntitled itself, so this never regresses a tenant that
// predates the entitlement system.
async function isReallyActive(tenantId: string, businessUnitId: string): Promise<boolean> {
  const [active, entitled] = await Promise.all([
    isBusinessUnitActive(tenantId, businessUnitId),
    isBusinessUnitEntitled(tenantId, businessUnitId),
  ]);
  return active && entitled;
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
  const active = await isReallyActive(req.guestAuth.tenantId, "accommodation");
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
  const active = await isReallyActive(req.publicTenantId, "accommodation");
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
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.guestAuth) {
      res.status(401).json({ error: "Not logged in" });
      return;
    }
    const active = await isReallyActive(req.guestAuth.tenantId, businessUnitId);
    if (!active) {
      res.status(403).json({ error: `This organization doesn't have the "${businessUnitId}" business unit installed and active.` });
      return;
    }
    next();
  };
}
