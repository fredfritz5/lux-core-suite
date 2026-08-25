import { Router } from "express";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { getActiveReservation, NoActiveStayError } from "../guestAuth/activeReservation.js";
import { listGuestVisibleMenu } from "./restaurantMenuService.js";

const router = Router();

// Read-only — Restaurant owns this data, the Guest Portal only ever
// displays it (see restaurantMenuService.listGuestVisibleMenu for the
// actual visibility rule). No ordering this phase; this is the clean
// extension point a future phase builds on, not a second menu system.
// Gating (requireGuestAuth, requireGuestPortalAccess, and
// requireGuestBusinessUnitActive("restaurant")) is applied where this
// router is mounted in server.ts, not here — see that file's comment.
//
// Phase D2.9 — the menu is now resolved from the guest's own current
// stay's Property, the same pattern guestPortalRoutes.ts's Kitchen/
// Laundry routes already use (getActiveReservation -> reservation.
// propertyId), not the tenant alone. A guest checked in at Property A
// never receives Property B's menu, even though both belong to the same
// organization.
router.get(
  "/guest/restaurant/menu",
  asyncHandler(async (req, res) => {
    try {
      const menu = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listGuestVisibleMenu(req.guestAuth!.tenantId, reservation.propertyId);
      });
      res.json(menu);
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

export default router;
