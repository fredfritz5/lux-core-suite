import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { createCurrentSubscriptionInvoice, listSubscriptionInvoices, startSubscriptionCheckout, SubscriptionBillingError } from "./subscriptionBillingService.js";
import {
  listPlans,
  getSubscription,
  changePlan,
  grantEntitlement,
  DowngradeBlockedError,
  SubscriptionPlanNotFoundError,
  SubscriptionNotFoundError,
  PlanEntitlementError,
} from "./subscriptionService.js";

const router = Router();

router.get(
  "/subscriptions/me/invoices",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => res.json(await listSubscriptionInvoices(req.auth!.tenantId))),
);

router.post(
  "/subscriptions/me/invoices",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ planId: z.string().min(1).optional() }).safeParse(req.body ?? {});
    if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
    try { res.status(201).json(await createCurrentSubscriptionInvoice(req.auth!.tenantId, parsed.data.planId)); }
    catch (error) {
      if (error instanceof SubscriptionBillingError) { res.status(400).json({ error: error.message }); return; }
      throw error;
    }
  }),
);

const checkoutSchema = z.object({
  method: z.enum(["MPESA", "CARD"]),
  customerName: z.string().min(1).optional(),
  customerEmail: z.string().email().optional(),
  customerPhone: z.string().min(7).optional(),
}).superRefine((value, ctx) => {
  if (value.method === "MPESA" && !value.customerPhone) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["customerPhone"], message: "Phone number is required for mobile money" });
});

router.post(
  "/subscriptions/me/invoices/:invoiceId/checkout",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
    try { res.status(201).json(await startSubscriptionCheckout(req.auth!.tenantId, req.params.invoiceId, parsed.data)); }
    catch (error) {
      if (error instanceof SubscriptionBillingError) { res.status(400).json({ error: error.message }); return; }
      throw error;
    }
  }),
);

// Always-on, no auth required — the plan catalog is what an onboarding
// wizard (not yet signed in) and an Owner's subscription page both need,
// same reasoning as GET /business-units being unauthenticated.
router.get(
  "/subscription-plans",
  asyncHandler(async (_req, res) => {
    const plans = await listPlans();
    res.json(plans);
  }),
);

router.get(
  "/subscriptions/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const subscription = await getSubscription(req.auth!.tenantId);
    res.json(subscription);
  }),
);

const changePlanSchema = z.object({ planId: z.string().min(1) });

router.patch(
  "/subscriptions/me/plan",
  requireAuth,
  requirePermission("settings"),
  asyncHandler(async (req, res) => {
    const parsed = changePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const result = await changePlan(req.auth!.tenantId, parsed.data.planId);
      res.json(result);
    } catch (error) {
      if (error instanceof DowngradeBlockedError) {
        res.status(409).json({ error: error.message, unitsRequiringDeselection: error.unitsRequiringDeselection });
        return;
      }
      if (error instanceof SubscriptionPlanNotFoundError || error instanceof SubscriptionNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

// The explicit "fill the newly available room" action — kept separate
// from PATCH .../plan so upgrading and choosing what to activate under
// the new plan are two distinct, explicit steps, never bundled/implicit.
router.post(
  "/subscriptions/me/entitlements/:businessUnitId",
  requireAuth,
  requirePermission("settings"),
  asyncHandler(async (req, res) => {
    try {
      await grantEntitlement(req.auth!.tenantId, req.params.businessUnitId);
      res.status(201).json({ granted: true });
    } catch (error) {
      if (error instanceof PlanEntitlementError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof SubscriptionNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

export default router;
