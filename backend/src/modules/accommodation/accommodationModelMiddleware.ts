import type { AccommodationOperatingModel } from "@prisma/client";
import type { Request, Response, NextFunction } from "express";
import { resolveEffectiveModels } from "./accommodationModelService.js";
import { withTenant } from "../../shared/db/tenantContext.js";

// A model selector is navigation only. Domain routes use this middleware
// after authentication, tenant resolution and property-context attachment
// so a disabled workflow cannot be reached by calling its API directly.
export function requireAccommodationModel(model: AccommodationOperatingModel) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    try {
      const propertyId = req.propertyContext?.propertyId;
      if (propertyId) {
        const effective = await withTenant(req.auth.tenantId, (tx) => resolveEffectiveModels(tx, propertyId));
        if (!effective.active.includes(model)) {
          res.status(403).json({ error: "This workflow is not enabled for the branch's active Accommodation models.", code: "MODEL_NOT_ACTIVE", model });
          return;
        }
      } else {
        // Tenant-wide routes are safe only when every active branch enables
        // the model; mixed portfolios must select their branch first.
        const allPropertiesSupportModel = await withTenant(req.auth.tenantId, async (tx) => {
          const properties = await tx.property.findMany({ where: { tenantId: req.auth!.tenantId, status: "ACTIVE" }, select: { id: true } });
          if (properties.length === 0) return false;
          const effective = await Promise.all(properties.map((property) => resolveEffectiveModels(tx, property.id)));
          return effective.every((configuration) => configuration.active.includes(model));
        });
        if (!allPropertiesSupportModel) {
          res.status(400).json({ error: "Select a branch before using this Accommodation workflow.", code: "PROPERTY_REQUIRED", model });
          return;
        }
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
