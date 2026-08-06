import { Router } from "express";
import { z } from "zod";
import {
  listAutomationRules,
  createAutomationRule,
  setAutomationRuleEnabled,
  deleteAutomationRule,
} from "./automationRuleService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";

const router = Router();

router.get(
  "/automation-rules",
  requireAuth,
  requirePermission("automation"),
  asyncHandler(async (req, res) => {
    const rules = await listAutomationRules(req.auth!.tenantId);
    res.json(rules);
  }),
);

const createSchema = z.object({
  name: z.string().min(1),
  triggerEvent: z.string().min(1),
  notificationTitle: z.string().min(1),
  notificationBody: z.string().min(1),
});

router.post(
  "/automation-rules",
  requireAuth,
  requirePermission("automation"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const rule = await createAutomationRule(req.auth!.tenantId, parsed.data);
    res.status(201).json(rule);
  }),
);

router.patch(
  "/automation-rules/:id/enabled",
  requireAuth,
  requirePermission("automation"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const rule = await setAutomationRuleEnabled(req.auth!.tenantId, req.params.id, parsed.data.enabled);
    res.json(rule);
  }),
);

router.delete(
  "/automation-rules/:id",
  requireAuth,
  requirePermission("automation"),
  asyncHandler(async (req, res) => {
    await deleteAutomationRule(req.auth!.tenantId, req.params.id);
    res.status(204).end();
  }),
);

export default router;
