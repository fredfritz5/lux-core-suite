import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listPlans, createPlan, updatePlan, deletePlan, PlanHasMembersError, getDashboardStats } from "./gymService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Dashboard ---

router.get(
  "/gym/dashboard",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.dashboard.view"),
  asyncHandler(async (req, res) => {
    const stats = await getDashboardStats(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(stats);
  }),
);

// --- Membership Plans ---

router.get(
  "/gym/membership-plans",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.plans.view"),
  asyncHandler(async (req, res) => {
    const plans = await listPlans(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(plans);
  }),
);

const createPlanSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  price: z.coerce.number().positive(),
  durationDays: z.coerce.number().int().positive(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/gym/membership-plans",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.plans.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const plan = await createPlan(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(plan);
  }),
);

const updatePlanSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  price: z.coerce.number().positive().optional(),
  durationDays: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/gym/membership-plans/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.plans.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updatePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const plan = await updatePlan(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(plan);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Plan not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/gym/membership-plans/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.plans.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deletePlan(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof PlanHasMembersError) {
        res.status(409).json({ error: "Move or remove this plan's members first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Plan not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
