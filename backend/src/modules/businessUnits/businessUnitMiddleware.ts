import { safeMiddleware } from "../../shared/http/asyncHandler.js";
import type { Router, Request, Response, NextFunction } from "express";
import { isBusinessUnitActiveForRequest } from "./businessUnitService.js";
import { isBusinessUnitEntitled } from "../subscriptions/subscriptionService.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { gateRouterPaths } from "../../shared/http/scopedGate.js";
import { requireAccommodationModel } from "../accommodation/accommodationModelMiddleware.js";

declare global {
  namespace Express {
    interface Request {
      // Set by requireBusinessUnit once the check passes — a small,
      // reliable "which business unit is this request operating within"
      // context downstream handlers can read instead of re-deriving it,
      // rather than each route hardcoding the unit id it was mounted under.
      businessUnit?: { id: string; status: "ACTIVE" };
    }
  }
}

// Express routers are mounted once per process at boot (see the registry
// loop in server.ts) — mounting can say "these routes exist for
// Accommodation," it can't say "...but not for tenant X." This middleware
// is what actually makes install state real per request: without it, a
// tenant with Accommodation uninstalled (or SUSPENDED/DISABLED) would still
// be able to hit /properties or /reservations, and the whole registry would
// be decorative rather than a genuine gate. Mirrors requirePermission's
// shape exactly — same auth precondition, same 401/403 split.
// Two independent gates, both required: installed-and-ACTIVE
// (isBusinessUnitActiveForRequest, property-aware as of Phase D1) and
// entitled under the organization's subscription (isBusinessUnitEntitled,
// Subscription/Entitlement foundation) — "ENTITLED != ACTIVE," neither
// implies the other. A tenant with no Subscription row at all is
// grandfathered by isBusinessUnitEntitled itself (see
// subscriptionService.ts), so this never regresses any tenant that
// predates the entitlement system.
//
// Reads req.propertyContext (set by attachPropertyContext, which must run
// ahead of this in gateRouter below) rather than re-parsing the request
// itself — one canonical place a request's current property is resolved,
// per Phase D1's Property Context contract. Fixes the bug where a unit
// installed only at one specific property (not tenant-wide) 403'd on
// every one of its own real routes despite showing correctly in nav: the
// old check only ever asked "is there a tenant-wide row," never "is there
// a row for the property this request is actually about."
export function requireBusinessUnit(businessUnitId: string) {
  return safeMiddleware(async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    const propertyId = req.propertyContext?.propertyId;
    const [active, entitled] = await Promise.all([
      isBusinessUnitActiveForRequest(req.auth.tenantId, businessUnitId, propertyId),
      isBusinessUnitEntitled(req.auth.tenantId, businessUnitId),
    ]);
    if (!entitled) {
      res.status(403).json({ error: `This organization's subscription doesn't include the "${businessUnitId}" business unit.` });
      return;
    }
    if (!active) {
      res.status(403).json({ error: `This organization doesn't have the "${businessUnitId}" business unit installed and active.` });
      return;
    }
    req.businessUnit = { id: businessUnitId, status: "ACTIVE" };
    next();
  });
}

// Wraps an already-existing router (reservationRoutes, roomStatusRoutes,
// channelRoutes — none of which know anything about business units) with
// the install-state gate, without editing a single line inside them. Uses
// gateRouterPaths (shared/http/scopedGate.ts) rather than a bare
// `.use(requireBusinessUnit(...))` — see that file's header comment for
// why the obvious version is actually broken (it gates every router
// mounted after this one in server.ts, not just this one's own routes).
//
// requireAuth is included ahead of requireBusinessUnit — every route in
// every wrapped router already calls requireAuth itself downstream, so
// running it here too is a harmless, redundant JWT verify, not a
// behavior change. attachPropertyContext runs between the two (Phase D1)
// so requireBusinessUnit can read req.propertyContext; every wrapped
// route also gets req.propertyContext for free, which is what the
// object-level fixes elsewhere in this phase rely on.
export function gateRouter(businessUnitId: string, router: Router): Router {
  return gateRouterPaths(router, requireAuth, attachPropertyContext, requireBusinessUnit(businessUnitId));
}

// Reservation transactions currently implement the Hotel / Lodge contract.
// They must not be reachable merely because Accommodation is installed when
// the selected branch has configured a different operating model. This is
// deliberately applied only to reservation routes; shared units and
// housekeeping inventory retain their existing branch-level behavior.
export function gateHotelRouter(router: Router): Router {
  return gateRouterPaths(
    router,
    requireAuth,
    attachPropertyContext,
    requireBusinessUnit("accommodation"),
    requireAccommodationModel("HOTEL_LODGE"),
  );
}
