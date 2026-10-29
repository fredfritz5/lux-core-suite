import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { getReceipt, getReceiptForPayment, issueReceipt, listReceipts, previewReceipt, ReceiptError, reprintReceipt } from "./receiptService.js";

// Receipt API. requireAuth + attachPropertyContext on every route; access is decided in the service against the PAYMENT's own
// property and Business Unit (a login that may not see an outlet's receipts gets 404, never a hint that one exists).
const router = Router();

const wrap = (fn: (req: Request, res: Response) => Promise<void>) =>
  asyncHandler(async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof ReceiptError) {
        res.status(error.status).json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) });
        return;
      }
      throw error;
    }
  });
const ctx = (req: Request) => req.propertyContext?.propertyId;
const invalid = (res: Response, error: z.ZodError) => res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: error.flatten() });

// Issue-or-retrieve (idempotent): 201 the first time, 200 afterwards.
router.post("/receipts", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = z.object({ paymentId: z.string().trim().min(1) }).safeParse(req.body);
  if (!p.success) return void invalid(res, p.error);
  const result = await issueReceipt(req.auth!, ctx(req), p.data.paymentId);
  res.status(result.created ? 201 : 200).json(result.receipt);
}));

router.get("/receipts", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const q = z.object({ businessUnitId: z.string().optional(), kind: z.enum(["RECEIPT", "REFUND_NOTE"]).optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(), cursor: z.string().optional(), limit: z.coerce.number().int().optional() }).safeParse(req.query);
  if (!q.success) return void invalid(res, q.error);
  res.json(await listReceipts(req.auth!, ctx(req), q.data));
}));

router.get("/receipts/by-payment/:paymentId", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  res.json(await getReceiptForPayment(req.auth!, req.params.paymentId, ctx(req)));
}));

router.get("/receipts/:id", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  res.json(await getReceipt(req.auth!, req.params.id, ctx(req)));
}));

// Printable HTML (80mm-friendly, also fine on A4). Preview does not count as a print.
router.get("/receipts/:id/print", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const out = await previewReceipt(req.auth!, req.params.id, ctx(req));
  // ?format=json lets the app show the document in its own frame with the property header the server needs.
  if (req.query.format === "json") {
    res.json({ receiptNumber: out.receiptNumber, html: out.html });
    return;
  }
  res.status(200).type("html").send(out.html);
}));

// Records a (re)print or download and returns the printable. The first print is PRINTED, later ones REPRINTED (audited).
router.post("/receipts/:id/reprint", requireAuth, attachPropertyContext, wrap(async (req, res) => {
  const p = z.object({ channel: z.enum(["PRINT", "DOWNLOAD"]).default("PRINT") }).safeParse(req.body ?? {});
  if (!p.success) return void invalid(res, p.error);
  const out = await reprintReceipt(req.auth!, req.params.id, ctx(req), p.data.channel);
  res.json({ receiptNumber: out.receiptNumber, copy: out.copy, action: out.action, html: out.html });
}));

export default router;
