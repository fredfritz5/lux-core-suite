import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import {
  listRolesForTenant,
  createCustomRole,
  renameCustomRole,
  deleteCustomRole,
  RoleAlreadyExistsError,
  RoleNotFoundError,
  SystemRoleImmutableError,
  RoleInUseError,
} from "./roleService.js";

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

// P1 (Owner workspace) — rename / delete a CUSTOM role. Same Owner-only
// guard as creation (requireRole, not a permission key, for the lock-out
// reason above). System roles are refused (400); a role still held by any
// login cannot be deleted (409). Both actions are audited inside the same
// transaction as the change (role.updated / role.deleted).
const renameRoleSchema = z.object({ name: z.string().trim().min(1).max(80) }).strict();

router.patch(
  "/roles/:key",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    const parsed = renameRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const role = await renameCustomRole(req.auth!.tenantId, req.params.key, parsed.data.name);
      res.json(role);
    } catch (error) {
      if (error instanceof RoleNotFoundError) {
        res.status(404).json({ error: "Role not found" });
        return;
      }
      if (error instanceof SystemRoleImmutableError) {
        res.status(400).json({ error: "Built-in roles can't be renamed or deleted." });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/roles/:key",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    try {
      await deleteCustomRole(req.auth!.tenantId, req.params.key);
      res.status(204).end();
    } catch (error) {
      if (error instanceof RoleNotFoundError) {
        res.status(404).json({ error: "Role not found" });
        return;
      }
      if (error instanceof SystemRoleImmutableError) {
        res.status(400).json({ error: "Built-in roles can't be renamed or deleted." });
        return;
      }
      if (error instanceof RoleInUseError) {
        res.status(409).json({ error: error.message, holders: error.holders });
        return;
      }
      throw error;
    }
  }),
);

export default router;
