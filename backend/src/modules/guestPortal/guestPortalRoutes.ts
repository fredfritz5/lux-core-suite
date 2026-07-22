import { Router } from "express";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireGuestAuth } from "../guestAuth/guestAuthMiddleware.js";
import { getReservationFolio } from "../reservations/folioService.js";

const router = Router();

// Every route below is scoped to req.guestAuth.guestId, never just
// tenantId — a logged-in guest can see their own stays, never another
// guest's, even one at the same property.
router.get(
  "/guest/reservations",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const reservations = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.reservation.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: { room: { include: { roomType: true } }, property: true },
        orderBy: { checkIn: "desc" },
      }),
    );
    res.json(reservations);
  }),
);

router.get(
  "/guest/reservations/:id/folio",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    // Ownership check first, before folioService ever runs — a guest
    // guessing another reservation's id at this same property must get
    // the same 404 as a nonexistent one, not a peek at someone else's bill.
    const reservation = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.reservation.findUnique({ where: { id: req.params.id }, select: { guestId: true } }),
    );
    if (!reservation || reservation.guestId !== req.guestAuth!.guestId) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    const folio = await getReservationFolio(req.guestAuth!.tenantId, req.params.id);
    res.json(folio);
  }),
);

export default router;
