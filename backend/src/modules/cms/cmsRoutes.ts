import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import {
  CmsEntryNotFoundError,
  createFaq,
  createPolicy,
  deleteFaq,
  deletePolicy,
  getFooter,
  getHero,
  listFaqs,
  listPolicies,
  updateFaq,
  updatePolicy,
  upsertFooter,
  upsertHero,
} from "./cmsService.js";

const router = Router();

// Content editing is an ownership-level action, same permission tier as
// Facilities/Settings — a front-desk or housekeeping account has no reason
// to rewrite the homepage or cancellation policy.
router.use("/cms", requireAuth, requireRole("OWNER", "GM"));

const heroSchema = z.object({
  headline: z.string().max(200).optional(),
  subheadline: z.string().max(400).optional(),
  videoUrl: z.string().url().optional().or(z.literal("")),
});

router.get(
  "/cms/hero",
  asyncHandler(async (req, res) => {
    res.json(await getHero(req.auth!.tenantId));
  }),
);

router.put(
  "/cms/hero",
  asyncHandler(async (req, res) => {
    const parsed = heroSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    res.json(await upsertHero(req.auth!.tenantId, parsed.data));
  }),
);

const policySchema = z.object({
  title: z.string().min(1),
  body: z.string().min(1),
  sortOrder: z.number().int().optional(),
});

router.get(
  "/cms/policies",
  asyncHandler(async (req, res) => {
    res.json(await listPolicies(req.auth!.tenantId));
  }),
);

router.post(
  "/cms/policies",
  asyncHandler(async (req, res) => {
    const parsed = policySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    res.status(201).json(await createPolicy(req.auth!.tenantId, parsed.data));
  }),
);

router.patch(
  "/cms/policies/:id",
  asyncHandler(async (req, res) => {
    const parsed = policySchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await updatePolicy(req.auth!.tenantId, req.params.id, parsed.data));
    } catch (error) {
      if (error instanceof CmsEntryNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/cms/policies/:id",
  asyncHandler(async (req, res) => {
    try {
      await deletePolicy(req.auth!.tenantId, req.params.id);
      res.status(204).send();
    } catch (error) {
      if (error instanceof CmsEntryNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const faqSchema = z.object({
  question: z.string().min(1),
  answer: z.string().min(1),
  sortOrder: z.number().int().optional(),
});

router.get(
  "/cms/faq",
  asyncHandler(async (req, res) => {
    res.json(await listFaqs(req.auth!.tenantId));
  }),
);

router.post(
  "/cms/faq",
  asyncHandler(async (req, res) => {
    const parsed = faqSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    res.status(201).json(await createFaq(req.auth!.tenantId, parsed.data));
  }),
);

router.patch(
  "/cms/faq/:id",
  asyncHandler(async (req, res) => {
    const parsed = faqSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await updateFaq(req.auth!.tenantId, req.params.id, parsed.data));
    } catch (error) {
      if (error instanceof CmsEntryNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/cms/faq/:id",
  asyncHandler(async (req, res) => {
    try {
      await deleteFaq(req.auth!.tenantId, req.params.id);
      res.status(204).send();
    } catch (error) {
      if (error instanceof CmsEntryNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const footerSchema = z.object({
  tagline: z.string().max(300).optional(),
  contactEmail: z.string().email().optional().or(z.literal("")),
  contactPhone: z.string().max(50).optional(),
});

router.get(
  "/cms/footer",
  asyncHandler(async (req, res) => {
    res.json(await getFooter(req.auth!.tenantId));
  }),
);

router.put(
  "/cms/footer",
  asyncHandler(async (req, res) => {
    const parsed = footerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    res.json(await upsertFooter(req.auth!.tenantId, parsed.data));
  }),
);

export default router;
