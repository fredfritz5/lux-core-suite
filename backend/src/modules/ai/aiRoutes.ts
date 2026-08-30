import { Router } from "express";
import { generateDailyOpsSummary, generateHousekeepingPriority } from "./aiService.js";
import { LlmProviderError } from "./llmAdapter.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";

const router = Router();

// Both endpoints are POST, not GET, on purpose — generating a real
// completion costs real time and (on most providers) real money, so it
// should only ever happen on a deliberate click, never as a side effect
// of a page simply loading or being refreshed.

router.post(
  "/ai/daily-summary",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const propertyId = req.propertyContext?.propertyId;
    try {
      const summary = await generateDailyOpsSummary(req.auth!.tenantId, propertyId);
      res.json({ summary });
    } catch (error) {
      if (error instanceof LlmProviderError || (error instanceof Error && error.message.includes("LLM_PROVIDER"))) {
        res.status(503).json({ error: "The AI summary isn't available right now. Ask an Owner to check the AI provider configuration." });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/ai/housekeeping-priority",
  requireAuth,
  attachPropertyContext,
  requirePermission("housekeeping"),
  asyncHandler(async (req, res) => {
    const propertyId = req.propertyContext?.propertyId;
    try {
      const suggestion = await generateHousekeepingPriority(req.auth!.tenantId, propertyId);
      res.json({ suggestion });
    } catch (error) {
      if (error instanceof LlmProviderError || (error instanceof Error && error.message.includes("LLM_PROVIDER"))) {
        res.status(503).json({ error: "The AI suggestion isn't available right now. Ask an Owner to check the AI provider configuration." });
        return;
      }
      throw error;
    }
  }),
);

export default router;
