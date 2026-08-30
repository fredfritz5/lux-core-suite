import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { toSafeGuest } from "./guestService.js";

const router = Router();

router.get(
  "/guests",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    // Guest has no propertyId of its own — a guest belongs to the tenant,
    // not to a single property — so "guests at property X" means "guests
    // with at least one reservation there," filtered via the relation
    // rather than a column on Guest itself.
    const guests = await withTenant(tenantId, (tx) =>
      tx.guest.findMany({
        where: propertyId ? { reservations: { some: { propertyId } } } : undefined,
        include: {
          reservations: {
            orderBy: { checkIn: "desc" },
            take: 1,
          },
        },
        orderBy: { createdAt: "desc" },
      }),
    );
    // This is the tenant's full guest list, loaded on every visit to the
    // Guests page — the single most-fetched place a passwordHash/reset
    // token could otherwise have leaked from.
    res.json(guests.map(({ reservations, ...guest }) => ({ ...toSafeGuest(guest), reservations })));
  }),
);

const createGuestSchema = z.object({
  name: z.string().min(1),
  phone: z.string().min(1).optional(),
  email: z.string().email().optional(),
});

router.post(
  "/guests",
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = createGuestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    const guest = await withTenant(tenantId, (tx) =>
      tx.guest.create({ data: { tenantId, ...parsed.data } }),
    );
    res.status(201).json(toSafeGuest(guest));
  }),
);

export default router;
