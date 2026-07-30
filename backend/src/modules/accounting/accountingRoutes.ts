import { Router } from "express";
import { z } from "zod";
import { createExpense, getAccountingSummary, getRevenueByDepartment, listExpenses } from "./accountingService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";

const router = Router();

function propertyIdFilter(req: { query: Record<string, unknown> }): string | undefined {
  return typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
}

router.get(
  "/expenses",
  requireAuth,
  requirePermission("accounting"),
  asyncHandler(async (req, res) => {
    res.json(await listExpenses(req.auth!.tenantId, propertyIdFilter(req)));
  }),
);

const createExpenseSchema = z.object({
  propertyId: z.string(),
  category: z.enum(["SUPPLIES", "UTILITIES", "PAYROLL", "MAINTENANCE", "OTHER"]),
  description: z.string().min(1),
  amount: z.coerce.number().positive(),
});

router.post(
  "/expenses",
  requireAuth,
  requirePermission("accounting"),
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
  requirePermission("accounting"),
  asyncHandler(async (req, res) => {
    res.json(await getAccountingSummary(req.auth!.tenantId, propertyIdFilter(req)));
  }),
);

router.get(
  "/accounting/revenue-by-department",
  requireAuth,
  requirePermission("accounting"),
  asyncHandler(async (req, res) => {
    res.json(await getRevenueByDepartment(req.auth!.tenantId, propertyIdFilter(req)));
  }),
);

export default router;
