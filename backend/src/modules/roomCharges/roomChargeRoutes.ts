import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { listRoomCharges, lookupChargeableRoom, postChargeToRoom, reverseRoomCharge, RoomChargeError } from "./roomChargeService.js";

// Shared charge-to-room API. Authorization is decided in the service against the SALE's own property and Business Unit with
// the scope-aware resolver - the caller needs no Accommodation permission, and Accommodation need not be installed for any
// other unit to work (the calls simply answer "not available").
const router = Router();

const wrap = (fn: (req: Request, res: Response) => Promise<void>) =>
  asyncHandler(async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof RoomChargeError) {
        res.status(error.status).json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) });
        return;
      }
      throw error;
    }
  });
const ctx = (req: Request) => req.propertyContext?.propertyId;
const invalid = (res: Response, error: z.ZodError) => res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: error.flatten() });

// Charge an existing sale to a guest stay. 201 first time, 200 for a repeat of the same request.
router.post("/room-charges", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = z.object({ sourceType: z.string().min(1), sourceId: z.string().min(1), reservationId: z.string().min(1).optional(), roomId: z.string().min(1).optional(), idempotencyKey: z.string() }).safeParse(req.body);
  if (!p.success) return void invalid(res, p.error);
  const out = await postChargeToRoom(req.auth!, ctx(req), p.data);
  res.status(out.created ? 201 : 200).json(out.posting);
}));

router.post("/room-charges/:id/reverse", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = z.object({ reason: z.string() }).safeParse(req.body);
  if (!p.success) return void invalid(res, p.error);
  res.json(await reverseRoomCharge(req.auth!, ctx(req), req.params.id, p.data.reason));
}));

router.get("/room-charges", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const q = z.object({ reservationId: z.string().optional(), businessUnitId: z.string().optional(), status: z.enum(["POSTED", "REVERSED"]).optional(), limit: z.coerce.number().int().optional() }).safeParse(req.query);
  if (!q.success) return void invalid(res, q.error);
  res.json(await listRoomCharges(req.auth!, ctx(req), q.data));
}));

// Before charging: is there a checked-in guest in this room, and who (so a wrong-room charge is caught by a human).
router.get("/room-charges/lookup", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const q = z.object({ roomId: z.string().min(1), sourceType: z.string().min(1) }).safeParse(req.query);
  if (!q.success) return void invalid(res, q.error);
  res.json(await lookupChargeableRoom(req.auth!, ctx(req), q.data));
}));

export default router;
