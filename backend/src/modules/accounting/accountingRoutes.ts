import { Router } from "express";
import { z } from "zod";
import { createExpense, getAccountingSummary, listExpenses } from "./accountingService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";

const router = Router();

router.get(
  "/expenses",
  requireAuth,
  requireRole("OWNER", "GM", "ACCOUNTING"),
  asyncHandler(async (req, res) => {
    res.json(await listExpenses(req.auth!.tenantId));
  }),
);

const createExpenseSchema = z.object({
  category: z.enum(["SUPPLIES", "UTILITIES", "PAYROLL", "MAINTENANCE", "OTHER"]),
  description: z.string().min(1),
  amount: z.coerce.number().positive(),
});

router.post(
  "/expenses",
  requireAuth,
  requireRole("OWNER", "GM", "ACCOUNTING"),
  asyncHandler(async (req, res) => {
    const parsed = createExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const expense = await createExpense(req.auth!.tenantId, parsed.data);
    res.status(201).json(expense);
  }),
);

router.get(
  "/accounting/summary",
  requireAuth,
  requireRole("OWNER", "GM", "ACCOUNTING"),
  asyncHandler(async (req, res) => {
    res.json(await getAccountingSummary(req.auth!.tenantId));
  }),
);

export default router;
