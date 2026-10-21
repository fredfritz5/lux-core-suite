import type { Request, Response, NextFunction, RequestHandler } from "express";
import { withTenant } from "../../shared/db/tenantContext.js";

/**
 * Strategic organization setup must be performed by the tenant's actual
 * Owner account, not by a role that happens to hold a configurable grant.
 *
 * The role in the signed session is checked against the current User row so
 * that a token issued before a role change cannot retain Owner authority.
 * The tenant's seeded system Role is also checked, which prevents a custom
 * role from imitating the reserved OWNER key. `withTenant` keeps both reads
 * inside the tenant's RLS boundary.
 */
export const requireVerifiedBusinessOwner: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (!req.auth) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  if (req.auth.role !== "OWNER") {
    res.status(403).json({ error: "Only the business Owner can change Accommodation setup." });
    return;
  }

  const { tenantId, userId } = req.auth;
  void withTenant(tenantId, async (tx) => {
    const [user, ownerRole] = await Promise.all([
      tx.user.findFirst({
        where: { id: userId, tenantId, role: "OWNER" },
        select: { id: true },
      }),
      tx.role.findUnique({
        where: { tenantId_key: { tenantId, key: "OWNER" } },
        select: { isSystem: true, bypassesPermissionChecks: true },
      }),
    ]);

    return Boolean(user && ownerRole?.isSystem && ownerRole.bypassesPermissionChecks);
  })
    .then((verified) => {
      if (!verified) {
        res.status(403).json({ error: "Only the verified business Owner can change Accommodation setup." });
        return;
      }
      next();
    })
    .catch(next);
};
