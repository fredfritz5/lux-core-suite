import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { attachPropertyContext, AmbiguousPropertySelectionError, NoPropertySelectedError, resolveCreatePropertyId } from "../../shared/http/propertyContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import {
  CashierSessionError,
  closeSession,
  getMyActiveSession,
  listAuthorizedOutlets,
  getSession,
  listSessions,
  listSessionTransactions,
  openSession,
  reconciliationPreview,
  reviewDiscrepancy,
  sessionBusinessDates,
  supervisorCloseSession,
} from "./cashierSessionService.js";

// P2-01 — cashier-session API (/cashier-sessions). Conventions: requireAuth + attachPropertyContext on every route
// (so a branch is always validated, and a multi-branch login must name it for writes), Zod validation, stable
// machine-readable errors `{ error, code, details? }`. Authorization is decided per record by the service through the
// scope-aware resolver (property + business unit + key); a session the caller may not see is a 404.
const router = Router();

function respond(res: Response, error: unknown): boolean {
  if (error instanceof CashierSessionError) {
    res.status(error.status).json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) });
    return true;
  }
  return false;
}

const wrap = (fn: (req: Request, res: Response) => Promise<void>) =>
  asyncHandler(async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (respond(res, error)) return;
      throw error;
    }
  });

const openSchema = z.object({
  businessUnitId: z.string().trim().min(1),
  collectionPoint: z.string().trim().min(1).max(60).optional(),
  openingFloat: z.union([z.string(), z.number()]).optional(),
});
const closeSchema = z.object({
  countedCash: z.union([z.string(), z.number()]),
  expectedVersion: z.number().int(),
  note: z.string().trim().max(500).optional(),
});
const reviewSchema = z.object({ note: z.string().trim().min(3).max(500) });

router.post(
  "/cashier-sessions",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    const parsed = openSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    let propertyId: string;
    try {
      propertyId = await resolveCreatePropertyId(req.auth!.tenantId, req.propertyContext?.propertyId);
    } catch (error) {
      if (error instanceof NoPropertySelectedError || error instanceof AmbiguousPropertySelectionError) {
        res.status(400).json({ error: "Select a branch before opening a session.", code: "PROPERTY_REQUIRED" });
        return;
      }
      throw error;
    }
    res.status(201).json(await openSession(req.auth!, { propertyId, ...parsed.data }));
  }),
);

router.get(
  "/cashier-sessions/outlets",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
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
    res.json({ propertyId, outlets: await listAuthorizedOutlets(req.auth!, propertyId) });
  }),
);

router.get(
  "/cashier-sessions/mine",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    res.json({ session: await getMyActiveSession(req.auth!, req.propertyContext?.propertyId) });
  }),
);

router.get(
  "/cashier-sessions",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    const q = z
      .object({
        businessUnitId: z.string().optional(),
        status: z.enum(["OPEN", "CLOSED"]).optional(),
        discrepancy: z.enum(["NONE", "PENDING_REVIEW", "REVIEWED"]).optional(),
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
        cursor: z.string().optional(),
        limit: z.coerce.number().int().optional(),
      })
      .safeParse(req.query);
    if (!q.success) {
      res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: q.error.flatten() });
      return;
    }
    res.json(await listSessions(req.auth!, req.propertyContext?.propertyId, q.data));
  }),
);

router.get(
  "/cashier-sessions/:id",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    res.json(await getSession(req.auth!, req.params.id, req.propertyContext?.propertyId));
  }),
);

router.get(
  "/cashier-sessions/:id/transactions",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    const q = z.object({ cursor: z.string().optional(), limit: z.coerce.number().int().optional() }).safeParse(req.query);
    res.json(await listSessionTransactions(req.auth!, req.params.id, req.propertyContext?.propertyId, q.success ? q.data : {}));
  }),
);

router.get(
  "/cashier-sessions/:id/business-dates",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    res.json(await sessionBusinessDates(req.auth!, req.params.id, req.propertyContext?.propertyId));
  }),
);

router.get(
  "/cashier-sessions/:id/reconciliation",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    const counted = typeof req.query.countedCash === "string" ? req.query.countedCash : undefined;
    res.json(await reconciliationPreview(req.auth!, req.params.id, req.propertyContext?.propertyId, counted));
  }),
);

router.post(
  "/cashier-sessions/:id/close",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    const parsed = closeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    res.json(await closeSession(req.auth!, req.params.id, req.propertyContext?.propertyId, parsed.data));
  }),
);

router.post(
  "/cashier-sessions/:id/supervisor-close",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    const parsed = closeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    res.json(await supervisorCloseSession(req.auth!, req.params.id, req.propertyContext?.propertyId, parsed.data));
  }),
);

router.post(
  "/cashier-sessions/:id/review",
  requireAuth,
  attachPropertyContext,
  wrap(async (req, res) => {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "A review note is required", code: "REASON_REQUIRED", details: parsed.error.flatten() });
      return;
    }
    res.json(await reviewDiscrepancy(req.auth!, req.params.id, req.propertyContext?.propertyId, parsed.data.note));
  }),
);

export default router;
