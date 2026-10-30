import type { NextFunction, Request, Response } from "express";
import { withTenant } from "../../shared/db/tenantContext.js";
import { requestHasPermission } from "../permissions/permissionMiddleware.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { NotYourWorkError, resolveActingStaffId } from "../workAssignments/ownWork.js";

// Phase 5 - record-level authority for Bar orders, on top of the key gate each route already has (the same shape as the Restaurant's
// kitchen/orderAccess.ts). The key says WHAT a login may do; this says WHICH orders. A login holding a broad key in `anyKeys`
// (the historical bar.orders.take) may act on any order, exactly as before; a login holding only the narrow bar.orders.takeOwn may act
// only on orders it took. The acting staff is resolved from the session, never from the request; "not yours" and "does not exist"
// are the same 404.
export async function assertBarOrderAccess(req: Request, orderId: string, anyKeys: readonly Resource[]): Promise<void> {
  for (const key of anyKeys) if (await requestHasPermission(req, key)) return;
  const staffId = await resolveActingStaffId(req.auth!);
  const order = await withTenant(req.auth!.tenantId, (tx) => tx.barOrder.findFirst({ where: { id: orderId }, select: { staffId: true } }));
  if (!order || order.staffId !== staffId) throw new NotYourWorkError();
}

export const requireBarOrderAccess = (anyKeys: readonly Resource[]) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await assertBarOrderAccess(req, req.params.id, anyKeys);
      next();
    } catch (error) {
      if (error instanceof NotYourWorkError) {
        res.status(404).json({ error: "Bar order not found" });
        return;
      }
      next(error);
    }
  };

/**
 * Marking a drink served: the bartender (progress key) for any order, or the waiter who took it (own-order rule). Anyone else is
 * refused by the key gate before this runs.
 */
export const requireServedAccess = (anyKeys: readonly Resource[]) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (await requestHasPermission(req, "bar.orders.progress")) return next();
      await assertBarOrderAccess(req, req.params.id, anyKeys);
      next();
    } catch (error) {
      if (error instanceof NotYourWorkError) {
        res.status(404).json({ error: "Bar order not found" });
        return;
      }
      next(error);
    }
  };
