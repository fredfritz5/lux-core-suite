import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { searchGuests, toSafeGuest } from "./guestService.js";

const router = Router();

// Powers the "existing guest found" search-as-you-type on guest-entry
// forms (New Reservation, etc.) — registered before /guests/:id-shaped
// routes would ever be added, same "search" ahead of ":id" convention as
// reservationRoutes.ts. Property-scoped the same way the plain list above
// is (a guest has no propertyId of its own, so "at property X" means "has
// a reservation there") — a branch-restricted user's search stays within
// their own branch's guests, consistent with the rest of Part 1.
router.get(
  "/guests/search",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      res.json([]);
      return;
    }
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const guests = await withTenant(tenantId, async (tx) => {
      const matches = await searchGuests(tx, tenantId, q);
      if (!propertyId) return matches;
      const scoped = await tx.guest.findMany({
        where: { id: { in: matches.map((g) => g.id) }, reservations: { some: { propertyId } } },
        select: { id: true },
      });
      const allowed = new Set(scoped.map((g) => g.id));
      return matches.filter((g) => allowed.has(g.id));
    });
    res.json(guests.map(toSafeGuest));
  }),
);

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
