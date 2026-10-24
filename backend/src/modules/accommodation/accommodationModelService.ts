import { Prisma, type AccommodationOperatingModel, type AccommodationModelActivation } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import { ALL_MODELS, HOSPITALITY_MODELS, LEGACY_DEFAULT_MODEL, MODEL_CATALOG, validateModelSettings } from "./accommodationModels.js";
import { findFutureCommitments, type FutureCommitment } from "./commitments.js";
import { formatDate } from "./stayDates.js";

// P2 Package 1 (A1) — AccommodationModelActivation.
//
// RESOLUTION RULE (deterministic, documented on the Prisma model too):
//   1. If the property has ANY activation row (ACTIVE or DISABLED), the
//      property's own rows decide. They REPLACE the tenant default; they are
//      never merged with it. (A property that disabled SHORT_STAY must stay
//      that way even if the tenant default later enables it.)
//   2. Otherwise, if tenant-wide rows exist, they decide.
//   3. Otherwise HOTEL_LODGE is active (LEGACY_DEFAULT) — every installation
//      created before this package, and every new installation until
//      someone configures models, behaves exactly as before.
//
// WRITE RULE: PUT replaces the active set at one scope. The first property-
// scope write materialises the inherited configuration as property rows, so
// the property's configuration is complete and self-contained from then on.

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

// propertyId undefined/null = the tenant-wide view (defaults or legacy).
export async function resolveEffectiveModels(
  tx: Prisma.TransactionClient,
  propertyId: string | null | undefined,
): Promise<EffectiveModels> {
  if (propertyId) {
    const propertyRows = await tx.accommodationModelActivation.findMany({ where: { propertyId } });
    if (propertyRows.length > 0) return summarise(propertyId, "PROPERTY", toRows(propertyRows));
  }
  const tenantRows = await tx.accommodationModelActivation.findMany({ where: { propertyId: null } });
  if (tenantRows.length > 0) return summarise(propertyId ?? null, "TENANT_DEFAULT", toRows(tenantRows));
  return summarise(propertyId ?? null, "LEGACY_DEFAULT", LEGACY_ROWS);
}

export async function getActiveModels(tx: Prisma.TransactionClient, propertyId: string): Promise<Set<AccommodationOperatingModel>> {
  return new Set((await resolveEffectiveModels(tx, propertyId)).active);
}

export class NoActiveModelError extends Error {
  constructor() {
    super("At least one accommodation operating model must stay active.");
  }
}

export class ModelDeactivationBlockedError extends Error {
  constructor(
    public readonly propertyId: string,
    public readonly models: AccommodationOperatingModel[],
    public readonly commitments: FutureCommitment[],
  ) {
    const first = commitments[0];
    super(
      `Cannot disable ${models.map((m) => MODEL_CATALOG[m].label).join(", ")}: ${commitments.length} future commitment(s) at this property depend on it` +
        (first ? ` (first: ${first.kind} from ${formatDate(first.startDate)}${first.endDate ? ` to ${formatDate(first.endDate)}` : ", open-ended"}).` : "."),
    );
  }
}

export class TenantScopeNotAllowedError extends Error {
  constructor() {
    super("Only an organization-wide administrator can change the organization's default accommodation models.");
  }
}

// Deactivation must never invalidate an existing commitment.
//   (a) a commitment recorded under model M blocks disabling M;
//   (b) a hospitality stay whose model is not recorded (every reservation
//       until A3b adds Reservation.operatingModel) blocks disabling the
//       LAST active hospitality model — the stay must always remain under
//       some active hospitality model.
async function assertDeactivationAllowed(
  tx: Prisma.TransactionClient,
  propertyId: string,
  disabling: AccommodationOperatingModel[],
  remainingActive: AccommodationOperatingModel[],
): Promise<void> {
  if (disabling.length === 0) return;
  const commitments = await findFutureCommitments(tx, { propertyId });
  const blocking = commitments.filter((c) => {
    if (c.operatingModel) return disabling.includes(c.operatingModel);
    if (c.kind === "RESERVATION_STAY") {
      const hospitalityLeft = remainingActive.some((m) => HOSPITALITY_MODELS.has(m));
      return !hospitalityLeft && disabling.some((m) => HOSPITALITY_MODELS.has(m));
    }
    return false;
  });
  if (blocking.length > 0) throw new ModelDeactivationBlockedError(propertyId, disabling, blocking);
}

export interface SetModelsInput {
  tenantId: string;
  scope: "PROPERTY" | "TENANT_DEFAULT";
  propertyId?: string;
  activeModels: AccommodationOperatingModel[];
  settings?: Partial<Record<AccommodationOperatingModel, unknown>>;
  actorStaffId?: string;
}

export async function setAccommodationModels(input: SetModelsInput): Promise<EffectiveModels> {
  const desired = [...new Set(input.activeModels)];
  if (desired.length === 0) throw new NoActiveModelError();
  // Settings are validated for every model they are supplied for, before
  // anything is written.
  const validatedSettings = new Map<AccommodationOperatingModel, Record<string, unknown>>();
  for (const [model, value] of Object.entries(input.settings ?? {}) as [AccommodationOperatingModel, unknown][]) {
    if (value === undefined) continue;
    validatedSettings.set(model, validateModelSettings(model, value));
  }
  const scopePropertyId = input.scope === "PROPERTY" ? input.propertyId ?? null : null;
  if (input.scope === "PROPERTY" && !scopePropertyId) throw new Error("propertyId is required for PROPERTY scope");

  return withTenant(input.tenantId, async (tx) => {
    // Serialise configuration writes per tenant: two concurrent PUTs must
    // not interleave their read-diff-write cycles.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"hc:acc-models:" + input.tenantId}, 0))`;

    const current = await resolveEffectiveModels(tx, scopePropertyId);
    // At tenant scope the "current" configuration is the tenant rows (or
    // legacy), regardless of property overrides.
    const currentActive = current.active;
    const disabling = currentActive.filter((m) => !desired.includes(m));

    // Which properties' effective configuration changes with this write?
    if (input.scope === "PROPERTY") {
      await assertDeactivationAllowed(tx, scopePropertyId!, disabling, desired);
    } else {
      const overridden = new Set(
        (await tx.accommodationModelActivation.findMany({ where: { propertyId: { not: null } }, select: { propertyId: true } }))
          .map((r) => r.propertyId!),
      );
      const properties = await tx.property.findMany({ select: { id: true } });
      for (const p of properties) {
        if (overridden.has(p.id)) continue; // its own rows decide; unaffected
        await assertDeactivationAllowed(tx, p.id, disabling, desired);
      }
    }

    const existingRows = await tx.accommodationModelActivation.findMany({ where: { propertyId: scopePropertyId } });
    const byModel = new Map(existingRows.map((r) => [r.model, r]));
    // Models inherited but not yet stored at this scope (first property-
    // scope write materialises them).
    const inherited = new Map(current.rows.map((r) => [r.model, r]));
    const now = new Date();

    for (const model of ALL_MODELS) {
      const row = byModel.get(model);
      const wantActive = desired.includes(model);
      const wasActive = currentActive.includes(model);
      const newSettings = validatedSettings.get(model);
      const priorSettings = row ? ((row.settings as Record<string, unknown> | null) ?? {}) : inherited.get(model)?.settings ?? {};

      if (!row && !wantActive && !inherited.has(model)) continue; // never configured, stays off

      const settings = newSettings ?? priorSettings;
      const status = wantActive ? "ACTIVE" : "DISABLED";

      if (row) {
        const statusChanged = row.status !== status;
        const settingsChanged = newSettings !== undefined && JSON.stringify(priorSettings) !== JSON.stringify(newSettings);
        if (!statusChanged && !settingsChanged) continue;
        await tx.accommodationModelActivation.update({
          where: { id: row.id },
          data: {
            status,
            settings: settings as Prisma.InputJsonValue,
            ...(statusChanged && wantActive ? { activatedAt: now, activatedByStaffId: input.actorStaffId ?? null, disabledAt: null, disabledByStaffId: null } : {}),
            ...(statusChanged && !wantActive ? { disabledAt: now, disabledByStaffId: input.actorStaffId ?? null } : {}),
          },
        });
      } else {
        await tx.accommodationModelActivation.create({
          data: {
            tenantId: input.tenantId,
            propertyId: scopePropertyId,
            model,
            status,
            settings: settings as Prisma.InputJsonValue,
            activatedAt: now,
            activatedByStaffId: input.actorStaffId ?? null,
            ...(wantActive ? {} : { disabledAt: now, disabledByStaffId: input.actorStaffId ?? null }),
          },
        });
      }

      const auditBase = {
        resourceType: "accommodation_model" as const,
        resourceId: model,
        propertyId: scopePropertyId,
        businessUnitId: "accommodation",
        metadata: { scope: input.scope, inheritedFrom: row ? undefined : current.source },
      };
      if (wantActive && !wasActive) {
        await recordAuditEvent(tx, input.tenantId, { ...auditBase, action: "accommodation.model.activated", changes: [{ field: "status", from: "DISABLED", to: "ACTIVE" }] });
      } else if (!wantActive && wasActive) {
        await recordAuditEvent(tx, input.tenantId, { ...auditBase, action: "accommodation.model.disabled", changes: [{ field: "status", from: "ACTIVE", to: "DISABLED" }] });
      }
      if (newSettings !== undefined && JSON.stringify(priorSettings) !== JSON.stringify(newSettings)) {
        await recordAuditEvent(tx, input.tenantId, { ...auditBase, action: "accommodation.model.settings_changed", changes: [{ field: "settings", from: priorSettings, to: newSettings }] });
      }
    }

    return resolveEffectiveModels(tx, scopePropertyId);
  });
}

/**
 * Remove a property's complete override so it inherits the tenant default
 * again. This intentionally deletes the override rows rather than merging
 * them with tenant rows, preserving the model-resolution contract.
 */
export async function clearAccommodationModelOverride(input: {
  tenantId: string;
  propertyId: string;
}): Promise<EffectiveModels> {
  return withTenant(input.tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"hc:acc-models:" + input.tenantId}, 0))`;

    const propertyRows = await tx.accommodationModelActivation.findMany({ where: { propertyId: input.propertyId } });
    if (propertyRows.length === 0) return resolveEffectiveModels(tx, input.propertyId);

    const before = summarise(input.propertyId, "PROPERTY", toRows(propertyRows));
    const inherited = await resolveEffectiveModels(tx, null);
    const disabling = before.active.filter((model) => !inherited.active.includes(model));
    await assertDeactivationAllowed(tx, input.propertyId, disabling, inherited.active);

    await tx.accommodationModelActivation.deleteMany({ where: { propertyId: input.propertyId } });

    await recordAuditEvent(tx, input.tenantId, {
      action: "accommodation.model.override_cleared",
      resourceType: "accommodation_model",
      resourceId: input.propertyId,
      propertyId: input.propertyId,
      businessUnitId: "accommodation",
      changes: [
        { field: "configurationSource", from: "PROPERTY", to: inherited.source },
        { field: "activeModels", from: before.active, to: inherited.active },
        { field: "modelSettings", redacted: true },
      ],
      metadata: { previousSource: "PROPERTY", inheritedSource: inherited.source },
    });

    return resolveEffectiveModels(tx, input.propertyId);
  });
}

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
