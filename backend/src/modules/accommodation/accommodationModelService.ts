import type { Prisma, AccommodationOperatingModel, AccommodationModelActivation } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { ALL_MODELS, LEGACY_DEFAULT_MODEL, MODEL_CATALOG } from "./accommodationModels.js";

// AC-S2 (2026-10-26) — the five-model Accommodation concept is retired.
//
// Every property behaves as ONE implicit hospitality stay type (the former HOTEL_LODGE semantics), always active, whatever
// activation rows happen to be stored. Those rows (accommodation_model_activations) stay in the database as dormant data
// for compatibility and for a later, rehearsed cleanup migration; nothing reads or writes them for behaviour any more.
// Because every gate (middleware, booking, availability, rate plans) resolves through resolveEffectiveModels, collapsing
// it here removes the model concept from all of them at once and means a stale row can never block a booking.

export type ModelSource = "PROPERTY" | "TENANT_DEFAULT" | "LEGACY_DEFAULT";

export interface EffectiveModelRow {
  model: AccommodationOperatingModel;
  status: "ACTIVE" | "DISABLED";
  settings: Record<string, unknown>;
}

export interface EffectiveModels {
  propertyId: string | null;
  source: ModelSource;
  active: AccommodationOperatingModel[];
  rows: EffectiveModelRow[];
}

function toRows(rows: AccommodationModelActivation[]): EffectiveModelRow[] {
  return [...rows]
    .sort((a, b) => ALL_MODELS.indexOf(a.model) - ALL_MODELS.indexOf(b.model))
    .map((r) => ({ model: r.model, status: r.status, settings: (r.settings as Record<string, unknown> | null) ?? {} }));
}

function summarise(propertyId: string | null, source: ModelSource, rows: EffectiveModelRow[]): EffectiveModels {
  return { propertyId, source, rows, active: rows.filter((r) => r.status === "ACTIVE").map((r) => r.model) };
}

const LEGACY_ROWS: EffectiveModelRow[] = [{ model: LEGACY_DEFAULT_MODEL, status: "ACTIVE", settings: {} }];

// The single implicit stay type. The parameters are kept so existing callers do not change.
export async function resolveEffectiveModels(
  _tx: Prisma.TransactionClient,
  propertyId: string | null | undefined,
): Promise<EffectiveModels> {
  return summarise(propertyId ?? null, "LEGACY_DEFAULT", LEGACY_ROWS);
}

export async function getActiveModels(tx: Prisma.TransactionClient, propertyId: string): Promise<Set<AccommodationOperatingModel>> {
  return new Set((await resolveEffectiveModels(tx, propertyId)).active);
}

// Retired write path. Both model write endpoints answer with this and nothing else.
export const MODELS_RETIRED_RESPONSE = {
  error: "Accommodation operating models are no longer configurable. Every property sells rooms the same way, so there is nothing to set up.",
  code: "MODELS_RETIRED",
} as const;

export async function getModelConfiguration(tenantId: string, propertyId: string | undefined) {
  return withTenant(tenantId, async (tx) => {
    const effective = await resolveEffectiveModels(tx, propertyId);
    const tenantDefaults = toRows(await tx.accommodationModelActivation.findMany({ where: { propertyId: null } }));
    const propertyOverrides = propertyId ? toRows(await tx.accommodationModelActivation.findMany({ where: { propertyId } })) : [];
    return {
      propertyId: propertyId ?? null,
      effective,
      tenantDefaults,
      propertyOverrides,
      catalog: ALL_MODELS.map((model) => ({ model, ...MODEL_CATALOG[model] })),
      resolutionRule:
        "Property rows, when any exist, replace the organization default; otherwise the organization default applies; with no configuration at all, Hotel / Lodge is active.",
    };
  });
}
