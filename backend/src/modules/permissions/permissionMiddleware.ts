import type { Request, Response, NextFunction } from "express";
import { hasPermission } from "./permissionService.js";
import type { Resource } from "./permissionCatalog.js";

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
    const allowed = await hasPermission(req.auth.tenantId, req.auth.role, resource);
    if (!allowed) {
      res.status(403).json({ error: "Your role doesn't have access to this — ask an Owner to grant it." });
      return;
    }
    next();
  };
}
