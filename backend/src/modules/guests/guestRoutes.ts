import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";

const router = Router();

router.get(
  "/guests",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const guests = await withTenant(tenantId, (tx) =>
      tx.guest.findMany({
        include: {
          reservations: {
            orderBy: { checkIn: "desc" },
            take: 1,
          },
        },
        orderBy: { createdAt: "desc" },
      }),
    );
    res.json(guests);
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
    res.status(201).json(guest);
  }),
);

export default router;
