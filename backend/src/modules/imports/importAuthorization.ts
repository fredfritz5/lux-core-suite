import { hasPermissionInContext } from "../permissions/accessControl.js";
import { isBusinessUnitActiveForRequest } from "../businessUnits/businessUnitService.js";
import { isBusinessUnitEntitled } from "../subscriptions/subscriptionService.js";
import {
  AmbiguousPropertySelectionError,
  NoPropertySelectedError,
  resolveCreatePropertyId,
} from "../../shared/http/propertyContext.js";
import { IMPORT_WORKBOOKS, isAvailableWorkbook, type AvailableWorkbookDef, type ImportWorkbookDef } from "./importRegistry.js";

// Import-I — one place that decides "may this caller use this workbook,
// for which scope". No new authorization engine and no new *.import
// permission keys (approval spec §12): this composes the exact checks the
// destination routes already use —
//   - requirePermission's hasPermission() for each destination resource,
//   - requireBusinessUnit's pair (installed-and-ACTIVE at this property via
//     isBusinessUnitActiveForRequest, AND entitled via the subscription),
//   - attachPropertyContext's already-enforced property (the caller's
//     branch restriction has been applied before this ever runs), plus
//     resolveCreatePropertyId's single-property auto-resolve — the same
//     helper every BU create route uses — so "no property selected" never
//     silently means "all properties".
// Every import route calls this on every request; nothing is cached on
// the job beyond what the database already enforces.

export interface ImportActor {
  tenantId: string;
  userId: string;
  role: string;
  // req.propertyContext.propertyId AFTER attachPropertyContext has applied
  // branch isolation: a restricted user's value is forced to their own
  // branch; undefined only for an unrestricted user who chose "All".
  contextPropertyId: string | undefined;
}

export type WorkbookAccessDenial =
  | "UNKNOWN_WORKBOOK"
  | "COMING_LATER"
  | "NO_PERMISSION"
  | "BUSINESS_UNIT_NOT_ENTITLED"
  | "BUSINESS_UNIT_NOT_ACTIVE"
  | "PROPERTY_REQUIRED";

export type WorkbookAccess =
  | { allowed: true; propertyId: string | null }
  | { allowed: false; reason: WorkbookAccessDenial; message: string; status: 403 | 404 | 400 };

// WP-8C — evaluated at the branch the import will act on (scoped resolver):
// the primary role where it applies there plus role assignments held there,
// and a role/assignment limited to a business unit only covers that unit's
// workbooks. With no assignments this is identical to the previous check.
export async function hasWorkbookPermissions(actor: ImportActor, workbook: ImportWorkbookDef, propertyId?: string): Promise<boolean> {
  const auth = { userId: actor.userId, tenantId: actor.tenantId, role: actor.role };
  for (const resource of workbook.permissions) {
    if (!(await hasPermissionInContext(auth, propertyId, resource, { businessUnitId: workbook.businessUnitId ?? null }))) return false;
  }
  return true;
}

// Resolves and authorizes the scope a workbook action would run against.
// `forPropertyId` is used when re-checking an existing job (its bound
// property), instead of the caller's current context.
export async function checkWorkbookAccess(
  actor: ImportActor,
  workbook: ImportWorkbookDef | undefined,
  options: { forPropertyId?: string | null; requireAvailable?: boolean } = {},
): Promise<WorkbookAccess> {
  if (!workbook) return { allowed: false, reason: "UNKNOWN_WORKBOOK", message: "Unknown import workbook.", status: 404 };
  if ((options.requireAvailable ?? true) && !isAvailableWorkbook(workbook)) {
    return { allowed: false, reason: "COMING_LATER", message: `${workbook.displayName} import is not available yet.`, status: 404 };
  }
  if (!(await hasWorkbookPermissions(actor, workbook, options.forPropertyId ?? actor.contextPropertyId ?? undefined))) {
    return {
      allowed: false,
      reason: "NO_PERMISSION",
      message: "Your role doesn't have access to this. Ask an Owner to grant it.",
      status: 403,
    };
  }

  let propertyId: string | null = null;
  if (workbook.scope === "PROPERTY") {
    if (options.forPropertyId !== undefined) {
      propertyId = options.forPropertyId;
    } else {
      try {
        propertyId = await resolveCreatePropertyId(actor.tenantId, actor.contextPropertyId);
      } catch (error) {
        if (error instanceof NoPropertySelectedError || error instanceof AmbiguousPropertySelectionError) {
          return { allowed: false, reason: "PROPERTY_REQUIRED", message: "Select a property before using this import.", status: 400 };
        }
        throw error;
      }
    }
    if (!propertyId) {
      return { allowed: false, reason: "PROPERTY_REQUIRED", message: "Select a property before using this import.", status: 400 };
    }
  }

  if (workbook.businessUnitId) {
    const [active, entitled] = await Promise.all([
      isBusinessUnitActiveForRequest(actor.tenantId, workbook.businessUnitId, propertyId ?? undefined),
      isBusinessUnitEntitled(actor.tenantId, workbook.businessUnitId),
    ]);
    if (!entitled) {
      return {
        allowed: false,
        reason: "BUSINESS_UNIT_NOT_ENTITLED",
        message: `This organization's subscription doesn't include ${workbook.displayName}.`,
        status: 403,
      };
    }
    if (!active) {
      return {
        allowed: false,
        reason: "BUSINESS_UNIT_NOT_ACTIVE",
        message: `${workbook.displayName} is not installed and active for this property.`,
        status: 403,
      };
    }
  }
  return { allowed: true, propertyId };
}

// Milestone A — the master onboarding workbook has no permission of its
// own. It is bound to one property (exactly like a property-scoped
// workbook) and its sections are precisely the workbooks this caller
// could use individually at that property — checkWorkbookAccess, per
// section, on every request. Nothing about it can widen access.
export type MasterAccess =
  | { allowed: true; propertyId: string; sections: AvailableWorkbookDef[] }
  | { allowed: false; reason: WorkbookAccessDenial; message: string; status: 403 | 404 | 400 };

export async function checkMasterAccess(actor: ImportActor, options: { forPropertyId?: string | null } = {}): Promise<MasterAccess> {
  let propertyId: string | null;
  if (options.forPropertyId !== undefined) {
    propertyId = options.forPropertyId;
  } else {
    try {
      propertyId = await resolveCreatePropertyId(actor.tenantId, actor.contextPropertyId);
    } catch (error) {
      if (error instanceof NoPropertySelectedError || error instanceof AmbiguousPropertySelectionError) {
        return { allowed: false, reason: "PROPERTY_REQUIRED", message: "Select a property before using the master onboarding workbook.", status: 400 };
      }
      throw error;
    }
  }
  if (!propertyId) {
    return { allowed: false, reason: "PROPERTY_REQUIRED", message: "Select a property before using the master onboarding workbook.", status: 400 };
  }
  const sections: AvailableWorkbookDef[] = [];
  for (const workbook of IMPORT_WORKBOOKS) {
    if (!isAvailableWorkbook(workbook)) continue;
    const access = await checkWorkbookAccess(actor, workbook, { forPropertyId: workbook.scope === "PROPERTY" ? propertyId : null });
    if (access.allowed) sections.push(workbook);
  }
  if (sections.length === 0) {
    return {
      allowed: false,
      reason: "NO_PERMISSION",
      message: "There is nothing you can import at this property. Your role needs to manage at least one business unit's data here.",
      status: 403,
    };
  }
  return { allowed: true, propertyId, sections };
}

// Re-check for an existing master job: the caller must still be able to
// use EVERY section the job covers, at the job's own property.
export async function canAccessMasterSections(actor: ImportActor, sectionIds: string[], propertyId: string | null): Promise<boolean> {
  if (sectionIds.length === 0 || !propertyId) return false;
  for (const id of sectionIds) {
    const workbook = IMPORT_WORKBOOKS.find((w) => w.id === id);
    const access = await checkWorkbookAccess(actor, workbook, { forPropertyId: workbook?.scope === "PROPERTY" ? propertyId : null, requireAvailable: false });
    if (!access.allowed) return false;
  }
  return true;
}
