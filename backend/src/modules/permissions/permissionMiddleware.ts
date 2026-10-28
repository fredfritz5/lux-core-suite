import type { Request, Response, NextFunction } from "express";
import { hasPermissionInContext } from "./accessControl.js";
import type { Resource } from "./permissionCatalog.js";

// WP-8C — the request-scoped permission question every gate and in-handler
// check asks. It evaluates the signed-in login's role assignments TOGETHER
// with the request's validated branch (req.propertyContext, set by
// attachPropertyContext) — never "does any role of this user hold the key"
// followed by a separate branch check. A login with only a primary role
// behaves exactly as it did before WP-8C.
export function requestHasPermission(req: Request, resource: Resource): Promise<boolean> {
  return hasPermissionInContext(req.auth!, req.propertyContext?.propertyId, resource);
}

// The data-driven replacement for requireRole(...) — instead of a
// hardcoded list of roles baked into the route itself, this checks
// whatever the tenant's Owner has currently configured for this resource.
// Still requires requireAuth to have run first (same as requireRole did).
export function requirePermission(resource: Resource) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    let allowed: boolean;
    try {
      allowed = await requestHasPermission(req, resource);
    } catch (error) {
      next(error); // a transient database error must reach the error handler, never become an unhandled rejection
      return;
    }
    if (!allowed) {
      res.status(403).json({ error: "Your role doesn't have access to this. Ask an Owner to grant it." });
      return;
    }
    next();
  };
}

// For a route genuinely shared across several Business Units'
// permission namespaces — e.g. pricingRoutes.ts's /item-variants and
// /combos, generic tables any BU's catalog can adopt (see ItemVariant's
// own schema comment) — where the specific record being updated/deleted
// isn't known until the handler runs, so a single exact resource can't
// be picked ahead of time the way requirePermission's create-time
// callers can (they see itemType in the body). Passes if the caller has
// ANY of the listed resources, matching the widest reasonable interim
// gate: still requires some catalog-manage permission, not just any
// authenticated user, while every object itself stays tenant-isolated
// by RLS regardless of which of these resources granted access.
export function requireAnyPermission(...resources: Resource[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    try {
      for (const resource of resources) {
        if (await requestHasPermission(req, resource)) {
          next();
          return;
        }
      }
    } catch (error) {
      next(error);
      return;
    }
    res.status(403).json({ error: "Your role doesn't have access to this. Ask an Owner to grant it." });
  };
}
