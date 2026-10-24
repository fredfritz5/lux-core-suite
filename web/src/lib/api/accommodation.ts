import { api, ApiError } from "./client";
import type {
  AccommodationModelConfiguration,
  AccommodationModelScope,
  AccommodationOperatingModel,
  ConflictCommitment,
  PropertySetupStatus,
  SetAccommodationModelsResult,
  SetupStatusResponse,
  Building,
} from "./types";

// P2 Accommodation Setup (UI-1) — typed client for the EXISTING
// accommodation configuration routes (backend/src/modules/accommodation/
// accommodationSetupRoutes.ts, mounted behind gateRouter("accommodation")).
// Every call names its branch explicitly (?propertyId=) on top of the
// x-property-id header client.ts already sends, so the server's enforced
// property context is unambiguous. The server decides everything (scope,
// permissions, conflicts); nothing here pre-judges an answer.
//
// Building, unit-eligibility, availability and block clients are added by
// the packages that first use them (UI-2 … UI-6), not here, so no untested
// call path ships ahead of its screen.

// ---------------------------------------------------------------- query keys
//
// Invalidation map:
//   PUT /accommodation/models  -> accommodationKeys.models(p), accommodationKeys.setupStatus(p)
//                                 (TENANT_DEFAULT scope: every branch -> accommodationKeys.all)
//   room-type edits            -> ["room-types", p] (RoomTypeFormDialog) and setupStatus(p)
export const accommodationKeys = {
  all: ["accommodation"] as const,
  models: (propertyId: string) => ["accommodation", "models", propertyId] as const,
  setupStatus: (propertyId: string) => ["accommodation", "setup-status", propertyId] as const,
  readiness: (propertyId: string) => ["accommodation", "model-readiness", propertyId] as const,
  guidedSetup: (propertyId: string) => ["accommodation", "guided-setup", propertyId] as const,
  buildings: (propertyId: string) => ["accommodation", "buildings", propertyId] as const,
};

export interface BuildingInput {
  name: string;
  code: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
  postalCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accessInstructions?: string | null;
}

export function listBuildings(propertyId: string) {
  return api.get<Building[]>(`/buildings${q(propertyId)}`);
}

export function createBuilding(propertyId: string, input: BuildingInput) {
  return api.post<Building>(`/buildings${q(propertyId)}`, input);
}

export function updateBuilding(propertyId: string, id: string, input: Partial<BuildingInput>) {
  return api.patch<Building>(`/buildings/${id}${q(propertyId)}`, input);
}

export function setBuildingStatus(propertyId: string, id: string, active: boolean) {
  return api.patch<Building>(`/buildings/${id}/${active ? "reactivate" : "deactivate"}${q(propertyId)}`, {});
}

const q = (propertyId: string) => `?propertyId=${encodeURIComponent(propertyId)}`;

// GET /accommodation/models — any authenticated member behind the BU gate.
export function getAccommodationModels(propertyId: string) {
  return api.get<AccommodationModelConfiguration>(`/accommodation/models${q(propertyId)}`);
}

// UX-3 — the guided setup, derived by the server from what is saved at a property (so it is resumable).
export type GuidedStepKey = "models" | "property" | "units" | "pricing" | "team" | "open";
export type GuidedAction =
  | { kind: "choose-models"; label: string }
  | { kind: "edit-property"; label: string }
  | { kind: "link"; label: string; path: string };
export interface GuidedStep {
  key: GuidedStepKey;
  title: string;
  status: "DONE" | "TODO";
  optional: boolean;
  summary: string;
  action: GuidedAction | null;
  blockers: string[];
}
export interface GuidedSetup {
  propertyId: string;
  propertyName: string;
  steps: GuidedStep[];
  total: number;
  doneCount: number;
  nextStepKey: GuidedStepKey | null;
  complete: boolean;
}
export function getGuidedSetup(propertyId: string) {
  return api.get<GuidedSetup>(`/accommodation/guided-setup${q(propertyId)}`);
}

// UX-2 — server-derived: which stage each enabled model has really reached at a branch.
export type ModelStage = "ENABLED" | "CONFIGURED" | "READY";
export interface ModelReadiness {
  model: AccommodationOperatingModel;
  label: string;
  stage: ModelStage;
  operationsAvailable: boolean;
  blockers: Array<{ code: "NO_UNITS" | "NO_PRICE" | "OPERATIONS_PENDING"; text: string }>;
}
export function getModelReadiness(propertyId: string) {
  return api.get<{ propertyId: string; models: ModelReadiness[] }>(`/accommodation/model-readiness${q(propertyId)}`);
}

// PUT /owner/accommodation/models — verified business Owner only. Without a
// propertyId it changes the organization default; with one it changes that
// same-tenant, active Accommodation branch's override. Saving IS activation:
// the server writes ACTIVE rows immediately.
// A removal that would strand a future commitment answers 409
// MODEL_HAS_FUTURE_COMMITMENTS with the commitments (see conflictFrom).
export function setAccommodationModels(
  propertyId: string,
  input: { scope: AccommodationModelScope; activeModels: AccommodationOperatingModel[] },
) {
  const property = input.scope === "PROPERTY" ? q(propertyId) : "";
  return api.put<SetAccommodationModelsResult>(`/owner/accommodation/models${property}`, {
    activeModels: input.activeModels,
  });
}

export interface OwnerAccommodationPortfolio {
  organizationModels: AccommodationModelConfiguration;
  branches: Array<{
    property: { id: string; name: string; status: string };
    setup: PropertySetupStatus;
    models: AccommodationModelConfiguration;
  }>;
}

export function getOwnerAccommodationPortfolio() {
  return api.get<OwnerAccommodationPortfolio>("/owner/accommodation/portfolio");
}

export function setOwnerAccommodationModels(
  activeModels: AccommodationOperatingModel[],
  propertyId?: string,
) {
  const property = propertyId ? q(propertyId) : "";
  return api.put<SetAccommodationModelsResult>(`/owner/accommodation/models${property}`, { activeModels });
}

export function clearOwnerAccommodationModelOverride(propertyId: string) {
  return api.delete<SetAccommodationModelsResult>(
    `/owner/accommodation/models/property-override${q(propertyId)}`,
  );
}

// GET /accommodation/setup-status — `properties`. With a property in
// context the server returns exactly that branch.
export async function getAccommodationSetupStatus(
  propertyId: string,
): Promise<PropertySetupStatus | null> {
  const response = await api.get<SetupStatusResponse>(
    `/accommodation/setup-status${q(propertyId)}`,
  );
  return (
    response.properties.find((p) => p.propertyId === propertyId) ?? response.properties[0] ?? null
  );
}

// ---------------------------------------------------------------- 409 bodies

export interface InventoryConflict {
  message: string;
  code?: string;
  commitments: ConflictCommitment[];
}

// A 409 carrying a commitment list (MODEL_HAS_FUTURE_COMMITMENTS,
// BUILDING_HAS_FUTURE_COMMITMENTS) or a conflict list (UNIT_NOT_AVAILABLE)
// — null for any other error, which callers show as a plain message.
export function conflictFrom(error: unknown): InventoryConflict | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const details = error.details as { commitments?: unknown; conflicts?: unknown } | undefined;
  const list = Array.isArray(details?.commitments)
    ? details.commitments
    : Array.isArray(details?.conflicts)
      ? details.conflicts
      : null;
  if (!list) return null;
  const commitments = list.filter(
    (c): c is ConflictCommitment =>
      Boolean(c) &&
      typeof c === "object" &&
      typeof (c as ConflictCommitment).kind === "string" &&
      typeof (c as ConflictCommitment).startDate === "string",
  );
  return { message: error.message, code: error.code, commitments };
}
