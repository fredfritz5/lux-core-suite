import { Prisma } from "@prisma/client";

// P2 Package 1 — domain errors for inventory configuration. Every one of
// them is also enforced in the database (rooms_inventory_guard,
// unit_scope_guard, property_tenant_guard in migration
// 20261019100000_p2_accommodation_models_inventory); the service checks
// first so the caller gets a precise 400 instead of a constraint failure,
// and translateInventoryDbError maps the database's own refusal to the same
// errors if the service check is ever bypassed or raced.

export class InventoryValidationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const roomTypeNotInProperty = () =>
  new InventoryValidationError("ROOM_TYPE_PROPERTY_MISMATCH", "That room type belongs to a different property. Choose a room type of this property.");
export const buildingNotInProperty = () =>
  new InventoryValidationError("BUILDING_PROPERTY_MISMATCH", "That building belongs to a different property.");
export const buildingInactive = () =>
  new InventoryValidationError("BUILDING_INACTIVE", "That building is inactive. Reactivate it before assigning units to it.");
export const parentNotInProperty = () =>
  new InventoryValidationError("PARENT_PROPERTY_MISMATCH", "The parent unit must belong to the same property.");
export const parentCycle = () => new InventoryValidationError("PARENT_CYCLE", "A unit cannot be its own parent.");
export const parentDepth = () =>
  new InventoryValidationError(
    "PARENT_DEPTH",
    "Composite units are one level deep: a parent cannot itself be a component, and a unit with components cannot become a component.",
  );
export const modelNotActive = (model: string) =>
  new InventoryValidationError("MODEL_NOT_ACTIVE", `${model} is not an active operating model at this property. Activate it first.`);

// Status changes go through the room-status state machine (housekeeping /
// maintenance endpoints) — never through the generic room edit (INV-02).
export class RoomStatusNotEditableError extends Error {
  constructor(
    public readonly currentStatus: string,
    public readonly requestedStatus: string,
  ) {
    super(
      `Room status can't be changed from the room editor (${currentStatus} → ${requestedStatus}). Use the housekeeping or maintenance actions, which follow the room-status rules.`,
    );
  }
}

const GUARD_CODES: Record<string, () => InventoryValidationError> = {
  HC_INV_ROOM_TYPE_PROPERTY: roomTypeNotInProperty,
  HC_INV_BUILDING_PROPERTY: buildingNotInProperty,
  HC_INV_PARENT_PROPERTY: parentNotInProperty,
  HC_INV_PARENT_CYCLE: parentCycle,
  HC_INV_PARENT_DEPTH: parentDepth,
};

function errorText(error: unknown): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return `${error.message} ${JSON.stringify(error.meta ?? {})}`;
  if (error instanceof Prisma.PrismaClientUnknownRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return "";
}

// Returns the domain error matching a database guard refusal, or null.
export function translateInventoryDbError(error: unknown): InventoryValidationError | null {
  const text = errorText(error);
  if (!text.includes("HC_INV_")) return null;
  for (const [code, make] of Object.entries(GUARD_CODES)) {
    if (text.includes(code)) return make();
  }
  return new InventoryValidationError("INVENTORY_SCOPE", "The unit, building or room type does not belong to this property.");
}
