import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { env } from "../../config/env.js";
import {
  createPublicReservation,
  findAvailableRoomIds,
  NoRoomsAvailableError,
} from "../reservations/reservationService.js";
import { RoomLockError } from "../../shared/redis/roomLock.js";
import { initiateMpesaPayment } from "../payments/paymentService.js";

declare global {
  namespace Express {
    interface Request {
      publicTenantId?: string;
    }
  }
}

const router = Router();

// This whole router is unauthenticated by design — a guest browsing or
// booking has no session. Every write here is bounded by a tight rate
// limit per IP, on top of the room-lock + exclusion-constraint protection
// that createReservation already guarantees regardless of caller.
const browseLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 300 });
const writeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });

// Every tenant gets a working public site the instant they sign up, at
// {slug}.{platform domain} — no env var, no per-tenant deployment, no
// developer step. The frontend for every hotel is the exact same build;
// this is what tells the backend which hotel's data to serve on any given
// request. The frontend and backend are different origins (the browser is
// on e.g. baraka-suites.localhost:8080, the API is on localhost:4001), so
// the backend can't get this from its own Host header — it reads the
// browser's own Origin/Referer instead, which does carry the real page
// origin on a cross-origin request.
async function resolvePublicTenant(req: Request) {
  // Dev/testing convenience only: lets a developer target a specific
  // tenant without owning a real distinct domain locally. Harmless even in
  // production — it can only select a tenant's already-public booking
  // data, never bypass any authorization that isn't already public.
  const explicit = req.header("x-tenant-id");
  if (explicit) return prisma.tenant.findUnique({ where: { id: explicit } });

  const originHeader = req.header("origin") ?? req.header("referer");
  if (!originHeader) return null;

  let hostname: string;
  try {
    hostname = new URL(originHeader).hostname;
  } catch {
    return null;
  }

  const byDomain = await prisma.tenant.findUnique({ where: { domain: hostname } });
  if (byDomain) return byDomain;

  const slug = hostname.split(".")[0];
  return prisma.tenant.findUnique({ where: { slug } });
}

router.use("/public", async (req: Request, res: Response, next: NextFunction) => {
  const tenant = await resolvePublicTenant(req);
  if (!tenant) {
    res.status(404).json({ error: "This site isn't connected to a property yet" });
    return;
  }
  // A suspended tenant's guests can't book or pay either — suspension means
  // the account isn't operational, not just "staff can't log in."
  if (tenant.suspendedAt) {
    res.status(403).json({ error: "This property is temporarily unavailable." });
    return;
  }
  req.publicTenantId = tenant.id;
  next();
});

router.get(
  "/public/properties",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const properties = await withTenant(req.publicTenantId!, (tx) =>
      tx.property.findMany({ orderBy: { createdAt: "asc" } }),
    );
    res.json(properties);
  }),
);

router.get(
  "/public/room-types",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const roomTypes = await withTenant(req.publicTenantId!, (tx) =>
      tx.roomType.findMany({ orderBy: { basePrice: "asc" } }),
    );
    res.json(roomTypes);
  }),
);

const availabilitySchema = z.object({
  roomTypeId: z.string(),
  checkIn: z.coerce.date(),
  checkOut: z.coerce.date(),
});

router.get(
  "/public/availability",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const parsed = availabilitySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const availableRoomIds = await findAvailableRoomIds(
      req.publicTenantId!,
      parsed.data.roomTypeId,
      parsed.data.checkIn,
      parsed.data.checkOut,
    );
    res.json({ available: availableRoomIds.length > 0, roomsAvailable: availableRoomIds.length });
  }),
);

const createPublicReservationSchema = z.object({
  propertyId: z.string(),
  roomTypeId: z.string(),
  guest: z.object({
    name: z.string().min(1),
    phone: z.string().min(1).optional(),
    email: z.string().email().optional(),
  }),
  checkIn: z.coerce.date(),
  checkOut: z.coerce.date(),
});

router.post(
  "/public/reservations",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const parsed = createPublicReservationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const reservation = await createPublicReservation({
        tenantId: req.publicTenantId!,
        ...parsed.data,
      });
      res.status(201).json(reservation);
    } catch (error) {
      if (error instanceof NoRoomsAvailableError || error instanceof RoomLockError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/public/reservations/:id",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const reservation = await withTenant(req.publicTenantId!, (tx) =>
      tx.reservation.findUnique({
        where: { id: req.params.id },
        include: { guest: true, room: { include: { roomType: true } }, property: true },
      }),
    );
    if (!reservation) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    res.json(reservation);
  }),
);

const publicMpesaSchema = z.object({
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX"),
  amount: z.coerce.number().positive(),
});

router.post(
  "/public/reservations/:id/pay/mpesa",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const parsed = publicMpesaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const payment = await initiateMpesaPayment({
      tenantId: req.publicTenantId!,
      reservationId: req.params.id,
      phoneNumber: parsed.data.phoneNumber,
      amount: parsed.data.amount,
      callbackBaseUrl: env.mpesa.callbackBaseUrl,
    });

    res.status(202).json(payment);
  }),
);

export default router;
