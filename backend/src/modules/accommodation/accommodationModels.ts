import { z } from "zod";
import { AccommodationOperatingModel } from "@prisma/client";

// P2 Package 1 (A1) — the catalogue of accommodation operating models and
// their per-model settings. One Accommodation Business Unit; a property
// activates one or more of these (Doc A §3.2, approved decision 2.1).

export const ALL_MODELS = Object.values(AccommodationOperatingModel) as AccommodationOperatingModel[];

// Models A–D produce a hospitality stay (Reservation + folio); model E
// produces a residential tenancy (A5). The distinction matters for the
// "never leave committed stays without a hospitality model" rule in
// accommodationModelService.
export const HOSPITALITY_MODELS: ReadonlySet<AccommodationOperatingModel> = new Set([
  "HOTEL_LODGE",
  "SHORT_STAY_RENTAL",
  "SERVICED_APARTMENT",
  "EXTENDED_STAY",
] as AccommodationOperatingModel[]);

// What every installation created before this package behaves as.
export const LEGACY_DEFAULT_MODEL: AccommodationOperatingModel = "HOTEL_LODGE";

export const MODEL_CATALOG: Record<AccommodationOperatingModel, { label: string; description: string; agreement: "HOSPITALITY_STAY" | "RESIDENTIAL_TENANCY" }> = {
  HOTEL_LODGE: {
    label: "Hotel & Lodge",
    description: "Rooms sold by the night with a staffed front desk and daily housekeeping.",
    agreement: "HOSPITALITY_STAY",
  },
  SHORT_STAY_RENTAL: {
    label: "Short-Stay / Holiday Rental",
    description: "Furnished apartments or homes sold for short stays, often with self check-in and turnover cleaning.",
    agreement: "HOSPITALITY_STAY",
  },
  SERVICED_APARTMENT: {
    label: "Serviced Apartment",
    description: "Furnished apartments with light reception and scheduled housekeeping, sold nightly, weekly or monthly.",
    agreement: "HOSPITALITY_STAY",
  },
  EXTENDED_STAY: {
    label: "Extended Hospitality Stay",
    description: "Long hospitality stays priced weekly or monthly. Still a hospitality stay with a guest folio, not a tenancy.",
    agreement: "HOSPITALITY_STAY",
  },
  RESIDENTIAL_RENTAL: {
    label: "Residential Rental",
    description: "Units let under a residential tenancy agreement with recurring rent. Tenancy workflows arrive in a later package.",
    agreement: "RESIDENTIAL_TENANCY",
  },
};

// Per-model settings. Deliberately small and strict (unknown keys are
// rejected) — these are defaults the later packages read (check-in style,
// housekeeping cadence, notice period); nothing in this package changes
// behaviour based on them yet. Pricing lives in rate plans (A3b), never
// here.
const housekeepingCadence = z.enum(["DAILY", "TURNOVER_ONLY", "WEEKLY", "NONE"]);
const checkInStyle = z.enum(["FRONT_DESK", "SELF_CHECK_IN", "EITHER"]);

const hospitalitySettings = z
  .object({
    checkInStyle: checkInStyle.optional(),
    housekeepingCadence: housekeepingCadence.optional(),
    // Advisory only in this package (no enforcement until A3b rate plans).
    defaultMinStayNights: z.number().int().min(1).max(365).optional(),
  })
  .strict();

const residentialSettings = z
  .object({
    defaultNoticePeriodDays: z.number().int().min(0).max(365).optional(),
    defaultRentDueDay: z.number().int().min(1).max(28).optional(),
    defaultBillingFrequency: z.enum(["MONTHLY", "WEEKLY", "QUARTERLY"]).optional(),
  })
  .strict();

export const MODEL_SETTINGS_SCHEMAS: Record<AccommodationOperatingModel, z.ZodTypeAny> = {
  HOTEL_LODGE: hospitalitySettings,
  SHORT_STAY_RENTAL: hospitalitySettings,
  SERVICED_APARTMENT: hospitalitySettings,
  EXTENDED_STAY: hospitalitySettings,
  RESIDENTIAL_RENTAL: residentialSettings,
};

export class InvalidModelSettingsError extends Error {
  constructor(
    public readonly model: AccommodationOperatingModel,
    public readonly issues: unknown,
  ) {
    super(`Invalid settings for ${model}`);
  }
}

export function validateModelSettings(model: AccommodationOperatingModel, settings: unknown): Record<string, unknown> {
  const parsed = MODEL_SETTINGS_SCHEMAS[model].safeParse(settings ?? {});
  if (!parsed.success) throw new InvalidModelSettingsError(model, parsed.error.flatten());
  return parsed.data as Record<string, unknown>;
}
