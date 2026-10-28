import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import {
  applyRoleTemplate,
  listTemplatesForTenant,
  RoleAlreadyExistsError,
  TemplateNotApplicableError,
  TemplateNotFoundError,
  TemplateUnitNotInstalledError,
} from "./roleTemplates.js";

const router = Router();

// OWNER-only, for the same reason /roles is: what roles exist is defined above
// any role's own grants. Applying a template only CREATES a role; it grants
// authority to no one until the role is assigned (under the grant ceiling).
router.get(
  "/role-templates",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    res.json(await listTemplatesForTenant(req.auth!.tenantId));
  }),
);

const applySchema = z.object({
  roleKey: z.string().min(1).regex(/^[A-Z0-9_]+$/, "Use uppercase letters, numbers, and underscores only").optional(),
  name: z.string().trim().min(1).max(80).optional(),
});

router.post(
  "/role-templates/:key/apply",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    const parsed = applySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.status(201).json(await applyRoleTemplate(req.auth!.tenantId, req.params.key, parsed.data));
    } catch (error) {
      if (error instanceof TemplateNotFoundError) {
        res.status(404).json({ error: "Template not found" });
        return;
      }
      if (error instanceof TemplateNotApplicableError || error instanceof TemplateUnitNotInstalledError) {
        res.status(409).json({ error: (error as Error).message });
        return;
      }
      if (error instanceof RoleAlreadyExistsError) {
        res.status(409).json({ error: "A role with that key already exists. Choose another key or edit the existing role." });
        return;
      }
      throw error;
    }
  }),
);

export default router;
