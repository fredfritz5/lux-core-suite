import { AccommodationOperatingModel, AccommodationRateBasis, AccommodationRatePlanStatus, Prisma } from "@prisma/client";
import { Router, type Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import {
  acceptAccommodationQuote,
  AccommodationModelUnavailableError,
  AccommodationQuoteChangedError,
  AccommodationQuoteExpiredError,
  AccommodationUnitUnavailableError,
  addAccommodationRatePrice,
  createAccommodationQuote,
  createAccommodationRatePlan,
  deleteAccommodationRatePrice,
  InvalidRatePlanError,
  listAccommodationRatePlans,
  RatePlanNotFoundError,
  setAccommodationRatePlanStatus,
  updateAccommodationRatePlan,
  updateAccommodationRatePrice,
  UnitNotEligibleForModelError,
} from "./ratePlanService.js";
import { AccommodationPricingError } from "./accommodationPricing.js";

const router = Router();
const money = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, "Enter a non-negative amount with up to two decimal places.");

function respondPricingError(res: Response, error: unknown): boolean {
  if (error instanceof RatePlanNotFoundError) { res.status(404).json({ error: error.message }); return true; }
  if (error instanceof AccommodationQuoteExpiredError) { res.status(409).json({ error: error.message, code: "QUOTE_EXPIRED" }); return true; }
  if (error instanceof AccommodationQuoteChangedError) { res.status(409).json({ error: error.message, code: "QUOTE_CHANGED" }); return true; }
  if (error instanceof AccommodationUnitUnavailableError) { res.status(409).json({ error: error.message, code: "UNIT_NOT_AVAILABLE" }); return true; }
  if (error instanceof AccommodationModelUnavailableError || error instanceof UnitNotEligibleForModelError) { res.status(409).json({ error: error.message, code: "MODEL_NOT_ELIGIBLE" }); return true; }
  if (error instanceof AccommodationPricingError || error instanceof InvalidRatePlanError) { res.status(400).json({ error: error.message, code: error instanceof AccommodationPricingError ? error.code : "INVALID_RATE_PLAN", details: error instanceof AccommodationPricingError ? error.details : undefined }); return true; }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") { res.status(409).json({ error: "A rate plan with that code already exists at this branch." }); return true; }
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("HC_RATE_RULE_OVERLAP") || message.includes("23P01")) { res.status(409).json({ error: "This date and weekday rule overlaps another rule with the same priority.", code: "RATE_RULE_OVERLAP" }); return true; }
  return false;
}

router.get("/accommodation/rate-plans", requireAuth, attachPropertyContext, requirePermission("accommodation.rates.view"), asyncHandler(async (req, res) => {
  res.json(await listAccommodationRatePlans(req.auth!.tenantId, req.propertyContext?.propertyId));
}));

router.post("/accommodation/rate-plans", requireAuth, attachPropertyContext, requirePermission("accommodation.rates.manage"), asyncHandler(async (req, res) => {
  const parsed = z.object({
    model: z.nativeEnum(AccommodationOperatingModel), code: z.string().min(1).max(40), name: z.string().min(1).max(120),
    basis: z.nativeEnum(AccommodationRateBasis), currency: z.string().regex(/^[A-Za-z]{3}$/),
    roomTypeId: z.string().optional(), roomId: z.string().optional(), validFrom: z.coerce.date().optional(), validTo: z.coerce.date().optional(),
    minStayNights: z.number().int().positive().optional(), maxStayNights: z.number().int().positive().optional(),
    weeklyRemainderNightlyAmount: money.optional(), cancellationTerms: z.record(z.string(), z.unknown()).optional(),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch before creating a rate plan." }); return; }
  try {
    const plan = await createAccommodationRatePlan({ tenantId: req.auth!.tenantId, propertyId: req.propertyContext.propertyId, ...parsed.data, cancellationTerms: parsed.data.cancellationTerms as Prisma.InputJsonValue | undefined, actorStaffId: await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId) });
    res.status(201).json(plan);
  } catch (error) { if (respondPricingError(res, error)) return; throw error; }
}));

router.post("/accommodation/rate-plans/:id/prices", requireAuth, attachPropertyContext, requirePermission("accommodation.rates.manage"), asyncHandler(async (req, res) => {
  const parsed = z.object({ startDate: z.coerce.date(), endDate: z.coerce.date().optional(), daysOfWeek: z.number().int().min(1).max(127).default(127), amount: money, priority: z.number().int().min(-1000).max(1000).default(0) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch before editing rates." }); return; }
  try {
    const price = await addAccommodationRatePrice({ tenantId: req.auth!.tenantId, propertyId: req.propertyContext.propertyId, ratePlanId: req.params.id, ...parsed.data, actorStaffId: await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId) });
    res.status(201).json(price);
  } catch (error) { if (respondPricingError(res, error)) return; throw error; }
}));

router.patch("/accommodation/rate-plans/:id", requireAuth, attachPropertyContext, requirePermission("accommodation.rates.manage"), asyncHandler(async (req, res) => {
  const parsed = z.object({
    name: z.string().min(1).max(120).optional(), validFrom: z.coerce.date().nullable().optional(), validTo: z.coerce.date().nullable().optional(),
    minStayNights: z.number().int().positive().nullable().optional(), maxStayNights: z.number().int().positive().nullable().optional(),
    weeklyRemainderNightlyAmount: money.nullable().optional(), cancellationTerms: z.record(z.string(), z.unknown()).nullable().optional(),
  }).refine((value) => Object.keys(value).length > 0, "Provide at least one field to update.").safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch before editing this rate plan." }); return; }
  try {
    const plan = await updateAccommodationRatePlan({ tenantId: req.auth!.tenantId, propertyId: req.propertyContext.propertyId, id: req.params.id, ...parsed.data, cancellationTerms: parsed.data.cancellationTerms as Prisma.InputJsonValue | null | undefined, actorStaffId: await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId) });
    res.json(plan);
  } catch (error) { if (respondPricingError(res, error)) return; throw error; }
}));

const updatePriceSchema = z.object({ startDate: z.coerce.date().optional(), endDate: z.coerce.date().nullable().optional(), daysOfWeek: z.number().int().min(1).max(127).optional(), amount: money.optional(), priority: z.number().int().min(-1000).max(1000).optional() }).refine((value) => Object.keys(value).length > 0, "Provide at least one field to update.");
router.patch("/accommodation/rate-plans/:id/prices/:priceId", requireAuth, attachPropertyContext, requirePermission("accommodation.rates.manage"), asyncHandler(async (req, res) => {
  const parsed = updatePriceSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch before editing rates." }); return; }
  try {
    const price = await updateAccommodationRatePrice({ tenantId: req.auth!.tenantId, propertyId: req.propertyContext.propertyId, ratePlanId: req.params.id, priceId: req.params.priceId, ...parsed.data, actorStaffId: await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId) });
    res.json(price);
  } catch (error) { if (respondPricingError(res, error)) return; throw error; }
}));

router.delete("/accommodation/rate-plans/:id/prices/:priceId", requireAuth, attachPropertyContext, requirePermission("accommodation.rates.manage"), asyncHandler(async (req, res) => {
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch before editing rates." }); return; }
  try {
    await deleteAccommodationRatePrice(req.auth!.tenantId, req.propertyContext.propertyId, req.params.id, req.params.priceId);
    res.status(204).end();
  } catch (error) { if (respondPricingError(res, error)) return; throw error; }
}));

router.patch("/accommodation/rate-plans/:id/status", requireAuth, attachPropertyContext, requirePermission("accommodation.rates.manage"), asyncHandler(async (req, res) => {
  const parsed = z.object({ status: z.nativeEnum(AccommodationRatePlanStatus) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch before changing rate-plan status." }); return; }
  try {
    const plan = await setAccommodationRatePlanStatus(req.auth!.tenantId, req.propertyContext.propertyId, req.params.id, parsed.data.status, await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId));
    res.json(plan);
  } catch (error) { if (respondPricingError(res, error)) return; throw error; }
}));

router.post("/accommodation/quotes", requireAuth, attachPropertyContext, requirePermission("accommodation.rates.view"), asyncHandler(async (req, res) => {
  const parsed = z.object({ roomId: z.string().min(1), operatingModel: z.nativeEnum(AccommodationOperatingModel), ratePlanId: z.string().min(1), checkIn: z.coerce.date(), checkOut: z.coerce.date() }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch before requesting a quote." }); return; }
  try {
    const quote = await createAccommodationQuote({ tenantId: req.auth!.tenantId, propertyId: req.propertyContext.propertyId, ...parsed.data, actorStaffId: await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId) });
    res.status(201).json(quote);
  } catch (error) { if (respondPricingError(res, error)) return; throw error; }
}));

router.post("/accommodation/quotes/:id/accept", requireAuth, attachPropertyContext, requirePermission("reservations"), asyncHandler(async (req, res) => {
  const parsed = z.object({ guest: z.object({ name: z.string().min(1), email: z.string().email(), phone: z.string().optional() }) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch before accepting a quote." }); return; }
  try {
    const reservation = await acceptAccommodationQuote({ tenantId: req.auth!.tenantId, propertyId: req.propertyContext.propertyId, quoteId: req.params.id, guest: parsed.data.guest });
    res.status(201).json(reservation);
  } catch (error) { if (respondPricingError(res, error)) return; throw error; }
}));

export default router;
