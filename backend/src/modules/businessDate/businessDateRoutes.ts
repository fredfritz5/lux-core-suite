import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { attachPropertyContext, AmbiguousPropertySelectionError, NoPropertySelectedError, resolveCreatePropertyId } from "../../shared/http/propertyContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import {
  BusinessDateError,
  businessDateForInstant,
  closeBusinessDay,
  closeReadiness,
  getBusinessDateStatus,
  initializeBusinessDate,
  listClosures,
  setPropertyTimezone,
} from "./businessDateService.js";

// Business-date API (/business-date). Every route: requireAuth + attachPropertyContext, and a branch must be identified
// (named by x-property-id, or implied when the organization has exactly one) because the operating day belongs to a
// property. Authorization is decided in the service by the scope-aware resolver (organization, property, role
// assignments) - never by what the client selected. Stable errors: `{ error, code, details? }`.
const router = Router();

const wrap = (fn: (req: Request, res: Response, propertyId: string) => Promise<void>) =>
  asyncHandler(async (req, res) => {
    let propertyId: string;
    try {
      propertyId = await resolveCreatePropertyId(req.auth!.tenantId, req.propertyContext?.propertyId);
    } catch (error) {
      if (error instanceof NoPropertySelectedError || error instanceof AmbiguousPropertySelectionError) {
        res.status(400).json({ error: "Select a branch first.", code: "PROPERTY_REQUIRED" });
        return;
      }
      throw error;
    }
    try {
      await fn(req, res, propertyId);
    } catch (error) {
      if (error instanceof BusinessDateError) {
        res.status(error.status).json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) });
        return;
      }
      throw error;
    }
  });

const invalid = (res: Response, error: z.ZodError) => res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: error.flatten() });

router.get("/business-date", requireAuth, attachPropertyContext, wrap(async (req, res, propertyId) => {
  res.json(await getBusinessDateStatus(req.auth!, propertyId));
}));

router.get("/business-date/history", requireAuth, attachPropertyContext, wrap(async (req, res, propertyId) => {
  const q = z.object({ limit: z.coerce.number().int().optional(), cursor: z.string().optional() }).safeParse(req.query);
  if (!q.success) return void invalid(res, q.error);
  res.json(await listClosures(req.auth!, propertyId, q.data));
}));

router.get("/business-date/resolve", requireAuth, attachPropertyContext, wrap(async (req, res, propertyId) => {
  const q = z.object({ at: z.coerce.date() }).safeParse(req.query);
  if (!q.success) return void invalid(res, q.error);
  res.json(await businessDateForInstant(req.auth!, propertyId, q.data.at));
}));

router.get("/business-date/close-readiness", requireAuth, attachPropertyContext, wrap(async (req, res, propertyId) => {
  res.json(await closeReadiness(req.auth!, propertyId));
}));

router.put("/business-date/timezone", requireAuth, attachPropertyContext, wrap(async (req, res, propertyId) => {
  const p = z.object({ timezone: z.string() }).safeParse(req.body);
  if (!p.success) return void invalid(res, p.error);
  res.json(await setPropertyTimezone(req.auth!, propertyId, p.data.timezone));
}));

router.post("/business-date/initialize", requireAuth, attachPropertyContext, wrap(async (req, res, propertyId) => {
  const p = z.object({ businessDate: z.string().optional() }).safeParse(req.body ?? {});
  if (!p.success) return void invalid(res, p.error);
  res.status(201).json(await initializeBusinessDate(req.auth!, propertyId, p.data));
}));

router.post("/business-date/close", requireAuth, attachPropertyContext, wrap(async (req, res, propertyId) => {
  const p = z
    .object({ expectedBusinessDate: z.string(), expectedVersion: z.number().int(), acknowledge: z.array(z.string()).max(10).optional(), note: z.string().max(500).optional() })
    .safeParse(req.body);
  if (!p.success) return void invalid(res, p.error);
  res.json(await closeBusinessDay(req.auth!, propertyId, p.data));
}));

export default router;
