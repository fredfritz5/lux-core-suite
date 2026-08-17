import { Router } from "express";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { listGuestVisibleMenu } from "./restaurantMenuService.js";

const router = Router();

// Read-only — Restaurant owns this data, the Guest Portal only ever
// displays it (see restaurantMenuService.listGuestVisibleMenu for the
// actual visibility rule). No ordering this phase; this is the clean
// extension point a future phase builds on, not a second menu system.
// Gating (requireGuestAuth, requireGuestPortalAccess, and
// requireGuestBusinessUnitActive("restaurant")) is applied where this
// router is mounted in server.ts, not here — see that file's comment.
router.get(
  "/guest/restaurant/menu",
  asyncHandler(async (req, res) => {
    const menu = await listGuestVisibleMenu(req.guestAuth!.tenantId);
    res.json(menu);
  }),
);

export default router;
