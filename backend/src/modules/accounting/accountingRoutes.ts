import { Router } from "express";
import { z } from "zod";
import { createExpense, getAccountingSummary, getRevenueByDepartment, listExpenses } from "./accountingService.js";
import { generateRevenueByDepartmentWorkbook } from "./reportExportService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";

const router = Router();

// Branch isolation — every route below used to read propertyId straight
// off req.query, bypassing attachPropertyContext entirely: a
// branch-restricted user could pass any other branch's id and read its
// expenses/accounting summary/revenue report, export included. Now every
// route runs attachPropertyContext first and this just reads the
// enforced value, same shape as before so callers below don't change.
function propertyIdFilter(req: { propertyContext?: { propertyId?: string } }): string | undefined {
  return req.propertyContext?.propertyId;
}

function businessUnitIdFilter(req: { query: Record<string, unknown> }): string | undefined {
  return typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
}

router.get(
  "/expenses",
  requireAuth,
  attachPropertyContext,
  requirePermission("accounting"),
  asyncHandler(async (req, res) => {
    res.json(await listExpenses(req.auth!.tenantId, propertyIdFilter(req), businessUnitIdFilter(req)));
  }),
);

const createExpenseSchema = z.object({
  propertyId: z.string(),
  category: z.enum(["SUPPLIES", "UTILITIES", "PAYROLL", "MAINTENANCE", "OTHER"]),
  description: z.string().min(1),
  amount: z.coerce.number().positive(),
  businessUnitId: z.string().optional(),
});

router.post(
  "/expenses",
  requireAuth,
  attachPropertyContext,
  requirePermission("accounting"),
  asyncHandler(async (req, res) => {
    const parsed = createExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!req.propertyContext?.propertyId) {
      res.status(400).json({ error: "Select a property before logging an expense." });
      return;
    }
    const expense = await createExpense(req.auth!.tenantId, { ...parsed.data, propertyId: req.propertyContext.propertyId });
    res.status(201).json(expense);
  }),
);

router.get(
  "/accounting/summary",
  requireAuth,
  attachPropertyContext,
  requirePermission("accounting"),
  asyncHandler(async (req, res) => {
    res.json(await getAccountingSummary(req.auth!.tenantId, propertyIdFilter(req), businessUnitIdFilter(req)));
  }),
);

router.get(
  "/accounting/revenue-by-department",
  requireAuth,
  attachPropertyContext,
  requirePermission("accounting"),
  asyncHandler(async (req, res) => {
    res.json(await getRevenueByDepartment(req.auth!.tenantId, propertyIdFilter(req)));
  }),
);

router.get(
  "/accounting/revenue-by-department/export",
  requireAuth,
  attachPropertyContext,
  requirePermission("accounting"),
  asyncHandler(async (req, res) => {
    const workbook = await generateRevenueByDepartmentWorkbook(req.auth!.tenantId, propertyIdFilter(req));
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="revenue-by-department.xlsx"');
    res.send(workbook);
  }),
);

export default router;
