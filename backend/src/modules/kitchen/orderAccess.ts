import type { Request } from "express";
import { withTenant } from "../../shared/db/tenantContext.js";
import { requestHasPermission } from "../permissions/permissionMiddleware.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { NotYourWorkError, resolveActingStaffId } from "../workAssignments/ownWork.js";

// Phase 1(b) — record-level authority for restaurant/kitchen orders, on top of
// the key gate each route already has. The key says WHAT a login may do; these
// helpers say WHICH orders. Like every own-work rule (WP-8C): the acting Staff
// is resolved from the session, never from the request; "not yours" and "does
// not exist" are the same 404; and the branch comes from the validated
// request context (the services additionally refuse a record of another
// branch).

// "Any order" authority is held through the supervisory keys passed in
// `anyKeys` (e.g. kitchen_manage). A login holding only the narrow key (the
// Waiter template: restaurant.orders.take) may act only on orders it took.
export async function assertOrderAccess(req: Request, orderId: string, anyKeys: readonly Resource[]): Promise<void> {
  for (const key of anyKeys) if (await requestHasPermission(req, key)) return;
  const staffId = await resolveActingStaffId(req.auth!);
  const order = await withTenant(req.auth!.tenantId, (tx) =>
    tx.kitchenOrder.findFirst({ where: { id: orderId }, select: { takenByStaffId: true } }),
  );
  if (!order || order.takenByStaffId !== staffId) throw new NotYourWorkError();
}

// Kitchen workers act on the orders of the stations they are assigned to.
// A login with supervisory authority (`anyKeys`) is not station-limited. A
// worker assigned to NO station is not limited either: until a kitchen has
// configured its stations there is nothing to limit by (documented
// compatibility choice; it never widens what the key allows).
export async function assertStationAccess(req: Request, orderId: string, anyKeys: readonly Resource[]): Promise<void> {
  for (const key of anyKeys) if (await requestHasPermission(req, key)) return;
  const staffId = await resolveActingStaffId(req.auth!);
  await withTenant(req.auth!.tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findFirst({ where: { id: orderId }, select: { propertyId: true, items: { select: { stationId: true } } } });
    if (!order) throw new NotYourWorkError();
    const mine = await tx.kitchenStation.findMany({ where: { assignedStaffId: staffId, propertyId: order.propertyId }, select: { id: true } });
    if (mine.length === 0) return;
    const mineIds = new Set(mine.map((s) => s.id));
    if (!order.items.some((i) => i.stationId && mineIds.has(i.stationId))) throw new NotYourWorkError();
  });
}

// ---- Express middleware wrappers (404 on "not yours", never 403) -------------
import type { NextFunction, Response } from "express";

function guard(check: (req: Request) => Promise<void>) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await check(req);
      next();
    } catch (error) {
      if (error instanceof NotYourWorkError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      next(error);
    }
  };
}

/** The order must be one the login took, unless it holds one of `anyKeys`. */
export const requireOrderAccess = (anyKeys: readonly Resource[]) => guard((req) => assertOrderAccess(req, req.params.id, anyKeys));

/** The order must belong to a station the login is assigned to, unless it holds one of `anyKeys`. */
export const requireStationAccess = (anyKeys: readonly Resource[]) => guard((req) => assertStationAccess(req, req.params.id, anyKeys));

/**
 * Marking an order delivered: kitchen workers (station rule) and the waiter who took the order
 * (own-order rule) may both do it; a supervisor (`anyKeys`) may do it for any order.
 */
export const requireDeliveryAccess = (anyKeys: readonly Resource[], progressKey: Resource) =>
  guard(async (req) => {
    for (const key of anyKeys) if (await requestHasPermission(req, key)) return;
    if (await requestHasPermission(req, progressKey)) return assertStationAccess(req, req.params.id, anyKeys);
    return assertOrderAccess(req, req.params.id, anyKeys);
  });
