import type { Router, Request, Response, NextFunction } from "express";
import { isBusinessUnitActive } from "./businessUnitService.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { gateRouterPaths } from "../../shared/http/scopedGate.js";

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
export function requireBusinessUnit(businessUnitId: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    const active = await isBusinessUnitActive(req.auth.tenantId, businessUnitId);
    if (!active) {
      res.status(403).json({ error: `This organization doesn't have the "${businessUnitId}" business unit installed and active.` });
      return;
    }
    req.businessUnit = { id: businessUnitId, status: "ACTIVE" };
    next();
  };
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
// behavior change.
export function gateRouter(businessUnitId: string, router: Router): Router {
  return gateRouterPaths(router, requireAuth, requireBusinessUnit(businessUnitId));
}
