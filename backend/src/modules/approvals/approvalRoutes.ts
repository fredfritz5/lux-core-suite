import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import {
  ApprovalError,
  approveRequest,
  cancelRequest,
  createPolicy,
  executeApproval,
  getApproval,
  listHistory,
  listMine,
  listPending,
  listPolicies,
  reconcileApproval,
  rejectRequest,
  requestApproval,
  updatePolicy,
} from "./approvalService.js";

// P2-02 — approval API. Same conventions as the rest of the backend: requireAuth + attachPropertyContext on every route,
// Zod validation, stable machine-readable errors `{ error, code, details? }`. Authorization is decided per request by the
// service against the request's OWN recorded property/unit scope (the per-assignment resolver) — never against anything the
// client selected. Someone who may not see a request gets 404, so an id cannot be used to probe for existence.
const router = Router();

const wrap = (fn: (req: Request, res: Response) => Promise<void>) =>
  asyncHandler(async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof ApprovalError) {
        res.status(error.status).json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) });
        return;
      }
      throw error;
    }
  });

const invalid = (res: Response, error: z.ZodError) => res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: error.flatten() });
const ctx = (req: Request) => req.propertyContext?.propertyId;

const requestSchema = z.object({ operationType: z.string().trim().min(1), subjectId: z.string().trim().min(1), reason: z.string() });
const noteSchema = z.object({ note: z.string().max(500).optional() });
const policySchema = z.object({
  operationType: z.string().trim().min(1),
  propertyId: z.string().trim().min(1).nullable().optional(),
  businessUnitId: z.string().trim().min(1).max(60).nullable().optional(),
  minAmount: z.union([z.string(), z.number()]).nullable().optional(),
  maxAmount: z.union([z.string(), z.number()]).nullable().optional(),
  directExecution: z.enum(["ALLOW", "REQUIRE_APPROVAL"]).optional(),
  expiresAfterHours: z.number().int().nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});
const policyPatchSchema = policySchema.omit({ operationType: true, propertyId: true, businessUnitId: true }).extend({ expectedVersion: z.number().int() });

router.post("/approvals", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = requestSchema.safeParse(req.body);
  if (!p.success) return void invalid(res, p.error);
  res.status(201).json(await requestApproval(req.auth!, ctx(req), p.data));
}));

router.get("/approvals/mine", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  res.json(await listMine(req.auth!, ctx(req)));
}));

router.get("/approvals/pending", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  res.json(await listPending(req.auth!, ctx(req)));
}));

router.get("/approvals", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const q = z.object({ status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED", "EXPIRED"]).optional(), operationType: z.string().optional(), cursor: z.string().optional(), limit: z.coerce.number().int().optional() }).safeParse(req.query);
  if (!q.success) return void invalid(res, q.error);
  res.json(await listHistory(req.auth!, ctx(req), q.data));
}));

// Policy administration (declared before /approvals/:id so "policies" is never read as an id).
router.get("/approval-policies", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  res.json(await listPolicies(req.auth!, ctx(req)));
}));
router.post("/approval-policies", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = policySchema.safeParse(req.body);
  if (!p.success) return void invalid(res, p.error);
  res.status(201).json(await createPolicy(req.auth!, p.data));
}));
router.patch("/approval-policies/:id", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = policyPatchSchema.safeParse(req.body);
  if (!p.success) return void invalid(res, p.error);
  res.json(await updatePolicy(req.auth!, req.params.id, p.data));
}));

router.get("/approvals/:id", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  res.json(await getApproval(req.auth!, req.params.id, ctx(req)));
}));
router.post("/approvals/:id/approve", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = noteSchema.safeParse(req.body ?? {});
  if (!p.success) return void invalid(res, p.error);
  res.json(await approveRequest(req.auth!, ctx(req), req.params.id, p.data.note));
}));
router.post("/approvals/:id/reject", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = noteSchema.safeParse(req.body ?? {});
  if (!p.success) return void invalid(res, p.error);
  res.json(await rejectRequest(req.auth!, ctx(req), req.params.id, p.data.note));
}));
router.post("/approvals/:id/cancel", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = noteSchema.safeParse(req.body ?? {});
  if (!p.success) return void invalid(res, p.error);
  res.json(await cancelRequest(req.auth!, ctx(req), req.params.id, p.data.note));
}));
router.post("/approvals/:id/execute", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const result = await executeApproval(req.auth!, ctx(req), req.params.id);
  // A failed attempt is a recorded outcome, not a transport error: 200 would hide it, so it is a 502 with the approval attached.
  if (result.outcome === "FAILED") {
    res.status(502).json({ error: "The approved operation could not be completed.", code: "EXECUTION_FAILED", details: { approval: result.approval } });
    return;
  }
  res.json(result.approval);
}));

router.post("/approvals/:id/reconcile", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const result = await reconcileApproval(req.auth!, ctx(req), req.params.id);
  // An inconclusive reconciliation is a 409: nothing was resolved and a person must investigate.
  if (result.outcome === "UNKNOWN") {
    res.status(409).json({ error: result.detail, code: "OUTCOME_UNKNOWN", details: { approval: result.approval } });
    return;
  }
  res.json({ outcome: result.outcome, detail: result.detail, approval: result.approval });
}));

export default router;
