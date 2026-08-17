import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import { listRolesForTenant, createCustomRole, RoleAlreadyExistsError } from "./roleService.js";

const router = Router();

router.get(
  "/roles",
  requireAuth,
  asyncHandler(async (req, res) => {
    const roles = await listRolesForTenant(req.auth!.tenantId);
    res.json(roles);
  }),
);

const createRoleSchema = z.object({
  key: z.string().min(1).regex(/^[A-Z0-9_]+$/, "Use uppercase letters, numbers, and underscores only"),
  name: z.string().min(1),
  scope: z.enum(["ORGANIZATION", "BUSINESS_UNIT"]),
  businessUnitId: z.string().optional(),
});

// OWNER-only via requireRole, not requirePermission, for the same reason
// permissionRoutes.ts's own config endpoints are: the thing that defines
// what roles exist can't itself be gated by one of those roles' grants, or
// an Owner could lock themselves out. Proves custom Business-Unit-scoped
// roles ("Spa Therapist") are real — no management UI yet, since no real
// Business Unit exists this phase to need one.
router.post(
  "/roles",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    const parsed = createRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const role = await createCustomRole(req.auth!.tenantId, parsed.data);
      res.status(201).json(role);
    } catch (error) {
      if (error instanceof RoleAlreadyExistsError) {
        res.status(409).json({ error: `A role with key "${parsed.data.key}" already exists` });
        return;
      }
      throw error;
    }
  }),
);

export default router;
