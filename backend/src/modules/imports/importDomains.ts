import type { Prisma } from "@prisma/client";
import { truncate, type NormalizedValue } from "./importParser.js";
import { BUSINESS_UNIT_OPTIONS } from "./importRegistry.js";
import {
  compositeKey,
  type ExistingOnlyTarget,
  type ExistingRecord,
  type ReferenceSpec,
  type RowState,
  type SheetDomain,
  type ValidationContext,
} from "./importValidationEngine.js";

// Milestone A — the relationship/business description of every one of the
// 28 worksheets: how a row is identified, how it can be referenced, which
// existing records it is compared against (and in exactly which scope),
// and the business rules the destination domain service enforces (cited
// per domain). READ-ONLY: every loader is a findMany/select run by the
// engine inside withTenant, filtered to the job's bound property (or the
// property plus organization-wide records, or the whole tenant for
// tenant-wide entities). No loader returns another property's catalogue.

type Values = Record<string, NormalizedValue>;

function str(value: NormalizedValue | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function day(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function requireProperty(ctx: ValidationContext): string {
  // Defensive: property-scoped loaders only ever run for a job bound to a
  // property (route-level authorization guarantees it). Fail closed.
  if (!ctx.propertyId) throw new Error("A property-scoped import domain ran without a bound property");
  return ctx.propertyId;
}

const BU_LABEL = new Map(BUSINESS_UNIT_OPTIONS.map((o) => [o.value, o.label]));

const AT_PROPERTY = "at this property";
const PROPERTY_OR_ORG = "at this property or organization-wide";
const IN_ORGANIZATION = "in your organization";

// ---------------------------------------------------------------------------
// Workforce scope (Department / Position / Staff). A row creates either at
// the job's bound property or organization-wide (propertyId null). Only an
// unrestricted actor may create organization-wide records —
// departmentService/positionService throw *BranchAccessDeniedError and
// createStaff forces a restricted actor's own branch.
// ---------------------------------------------------------------------------
function scopeOf(values: Values): "PROPERTY" | "ORGANIZATION" {
  return values.scope === "ORGANIZATION" ? "ORGANIZATION" : "PROPERTY";
}
function scopeOfRecord(propertyId: string | null): "PROPERTY" | "ORGANIZATION" {
  return propertyId ? "PROPERTY" : "ORGANIZATION";
}
function scopeText(scope: "PROPERTY" | "ORGANIZATION"): string {
  return scope === "PROPERTY" ? "at this property" : "organization-wide";
}
function checkScopeAllowed(row: RowState, ctx: ValidationContext, push: (s: "ERROR" | "WARNING", c: string, m: string, col?: string | null) => void, worsen: (o: "INVALID") => void, header: string) {
  if (scopeOf(row.row.values) === "ORGANIZATION" && !ctx.actorUnrestricted) {
    push("ERROR", "BRANCH_SCOPE_DENIED", `Only an Owner can create organization-wide records. Choose "This property" or ask an Owner to import this row.`, header);
    worsen("INVALID");
  }
}

function refColumn(key: string): (values: Values) => string | null {
  return (values) => str(values[key]);
}
function displayColumn(key: string): (values: Values) => string {
  return (values) => str(values[key]) ?? "";
}

function sheetRef(id: string, columnName: string, key: string, sheetId: string, missingHint?: string): ReferenceSpec {
  return { id, columnName, value: refColumn(key), display: displayColumn(key), target: { sheetId, missingHint } };
}

function existingRef(id: string, columnName: string, key: string, target: ExistingOnlyTarget): ReferenceSpec {
  return { id, columnName, value: refColumn(key), display: displayColumn(key), target: { existing: target } };
}

// ---------------------------------------------------------------------------
// Generic shapes: a property-scoped category sheet, and a property-scoped
// catalogue item sheet that belongs to a category.
// ---------------------------------------------------------------------------
type NamedRow = { name: string; createdAt: Date };
type ItemRow = { name: string; createdAt: Date; category: { name: string } };

function categoryDomain(opts: {
  sheetId: string;
  entityLabel: string;
  entityLabelPlural: string;
  keyColumnName: string;
  load: (tx: Prisma.TransactionClient, propertyId: string) => Promise<NamedRow[]>;
}): SheetDomain {
  return {
    sheetId: opts.sheetId,
    entityLabel: opts.entityLabel,
    entityLabelPlural: opts.entityLabelPlural,
    scopePhrase: AT_PROPERTY,
    keyColumnName: opts.keyColumnName,
    refKeyLabels: ["name"],
    rowKey: (v) => str(v.name),
    rowKeyDisplay: (v) => str(v.name) ?? "",
    rowRefKeys: (v) => [str(v.name)],
    async loadExisting(tx, ctx) {
      const rows = await opts.load(tx, requireProperty(ctx));
      return rows.map((r) => ({ key: r.name, refKeys: [r.name], description: `created ${day(r.createdAt)}` }));
    },
    references: [],
    messages: {
      duplicateNoun: capitalizeFirst(opts.entityLabel),
      duplicateRule: `Each ${opts.entityLabel} name must appear once.`,
    },
  };
}

function itemDomain(opts: {
  sheetId: string;
  entityLabel: string;
  entityLabelPlural: string;
  keyColumnName: string;
  categorySheetId: string;
  categoryColumnName: string;
  load: (tx: Prisma.TransactionClient, propertyId: string) => Promise<ItemRow[]>;
  extraReferences?: ReferenceSpec[];
  rowRules?: SheetDomain["rowRules"];
}): SheetDomain {
  return {
    sheetId: opts.sheetId,
    entityLabel: opts.entityLabel,
    entityLabelPlural: opts.entityLabelPlural,
    scopePhrase: AT_PROPERTY,
    keyColumnName: opts.keyColumnName,
    refKeyLabels: ["name"],
    // The same name may legitimately exist in two categories (e.g. "Juice"
    // under Breakfast and under Drinks), so the duplicate key is
    // (category, name). No database constraint backs it.
    rowKey: (v) => (str(v.categoryName) && str(v.name) ? compositeKey(str(v.categoryName), str(v.name)) : null),
    rowKeyDisplay: (v) => str(v.name) ?? "",
    rowRefKeys: (v) => [str(v.name)],
    async loadExisting(tx, ctx) {
      const rows = await opts.load(tx, requireProperty(ctx));
      return rows.map((r) => ({
        key: compositeKey(r.category.name, r.name),
        refKeys: [r.name],
        description: `in category "${truncate(r.category.name, 40)}", created ${day(r.createdAt)}`,
        attrs: { categoryName: r.category.name },
      }));
    },
    references: [sheetRef("category", opts.categoryColumnName, "categoryName", opts.categorySheetId), ...(opts.extraReferences ?? [])],
    messages: {
      duplicateNoun: capitalizeFirst(opts.entityLabel),
      duplicateRule: `Each ${opts.entityLabel} name can appear only once per category.`,
      alreadyExists: (display, existing) =>
        `A ${opts.entityLabel} named "${truncate(display)}" already exists in category "${truncate(String(existing.attrs?.categoryName ?? ""), 40)}" at this property. This row would be skipped; the existing ${opts.entityLabel} is never changed.`,
    },
    rowRules: opts.rowRules,
  };
}

function capitalizeFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function existingNamed(entityLabel: string, entityLabelPlural: string, createHint: string, load: (tx: Prisma.TransactionClient, propertyId: string) => Promise<{ name: string; isActive?: boolean; createdAt: Date }[]>): ExistingOnlyTarget {
  return {
    entityLabel,
    entityLabelPlural,
    scopePhrase: AT_PROPERTY,
    keyLabel: "name",
    createHint,
    async load(tx, ctx) {
      const rows = await load(tx, requireProperty(ctx));
      return rows.map((r) => ({ key: r.name, refKeys: [r.name], description: `created ${day(r.createdAt)}${r.isActive === false ? ", inactive" : ""}`, attrs: { isActive: r.isActive ?? true } }));
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Suppliers — tenant-wide, @@unique([tenantId, name]).
// ---------------------------------------------------------------------------
const SUPPLIERS: SheetDomain = {
  sheetId: "SUPPLIERS",
  entityLabel: "supplier",
  entityLabelPlural: "suppliers",
  scopePhrase: IN_ORGANIZATION,
  keyColumnName: "Supplier Name",
  refKeyLabels: ["name"],
  rowKey: (v) => str(v.name),
  rowKeyDisplay: (v) => str(v.name) ?? "",
  rowRefKeys: (v) => [str(v.name)],
  async loadExisting(tx) {
    // Organization-wide by design (Supplier has no propertyId); RLS limits
    // this to the caller's own tenant.
    const rows = await tx.supplier.findMany({ select: { name: true, category: true, createdAt: true } });
    return rows.map((r) => ({ key: r.name, refKeys: [r.name], description: `${r.category.toLowerCase()} supplier, added ${day(r.createdAt)}` }));
  },
  references: [],
  messages: {
    duplicateNoun: "Supplier",
    duplicateRule: "Supplier names must be unique in your organization.",
    alreadyExists: (display) =>
      `A supplier named "${truncate(display)}" already exists in your organization. This row would be skipped; the existing supplier is never changed.`,
  },
};

// ---------------------------------------------------------------------------
// 2. Workforce & Organization.
// ---------------------------------------------------------------------------
function codeWarnings(row: RowState, state: { rows: RowState[]; existing: ExistingRecord[] }, entity: string, push: (s: "ERROR" | "WARNING", c: string, m: string, col?: string | null) => void) {
  const code = str(row.row.values.code);
  if (!code) return;
  const inFile = state.rows.filter((r) => r !== row && str(r.row.values.code) === code);
  const existing = state.existing.filter((e) => e.refKeys[0] === code);
  if (inFile.length > 0 || existing.length > 0) {
    push(
      "WARNING",
      "CODE_NOT_UNIQUE",
      `Code "${truncate(code)}" is also used by ${inFile.length > 0 ? `row ${inFile.map((r) => r.row.rowNumber).join(", ")}` : `an existing ${entity}`}. Codes are not required to be unique, but rows that refer to this code will be treated as ambiguous.`,
      "Code",
    );
  }
}

const DEPARTMENTS: SheetDomain = {
  sheetId: "DEPARTMENTS",
  entityLabel: "department",
  entityLabelPlural: "departments",
  scopePhrase: PROPERTY_OR_ORG,
  keyColumnName: "Department Name",
  refKeyLabels: ["code", "name"],
  // departmentService.assertNoNameConflict: same propertyId (null = org-wide) + exact name.
  rowKey: (v) => (str(v.name) ? compositeKey(scopeOf(v), str(v.name)) : null),
  rowKeyDisplay: (v) => str(v.name) ?? "",
  rowRefKeys: (v) => [str(v.code), str(v.name)],
  async loadExisting(tx, ctx) {
    const propertyId = requireProperty(ctx);
    const rows = await tx.department.findMany({
      where: { OR: [{ propertyId }, { propertyId: null }] },
      select: { name: true, code: true, propertyId: true, isActive: true, createdAt: true },
    });
    return rows.map((r) => ({
      key: compositeKey(scopeOfRecord(r.propertyId), r.name),
      refKeys: [r.code, r.name],
      description: `${scopeText(scopeOfRecord(r.propertyId))}${r.code ? `, code ${r.code}` : ""}${r.isActive ? "" : ", inactive"}, created ${day(r.createdAt)}`,
    }));
  },
  references: [],
  messages: {
    duplicateNoun: "Department",
    duplicateRule: "A department name can appear only once per scope (this property / organization-wide).",
    alreadyExists: (display, _e, row) =>
      `A department named "${truncate(display)}" already exists ${scopeText(scopeOf(row.row.values))}. This row would be skipped; the existing department is never changed.`,
  },
  rowRules(row, state, ctx, help) {
    checkScopeAllowed(row, ctx, help.push, help.worsen, "Applies To");
    codeWarnings(row, state, "department", help.push);
  },
};

const POSITIONS: SheetDomain = {
  sheetId: "POSITIONS",
  entityLabel: "position",
  entityLabelPlural: "positions",
  scopePhrase: PROPERTY_OR_ORG,
  keyColumnName: "Position Name",
  refKeyLabels: ["code", "name"],
  rowKey: (v) => (str(v.name) ? compositeKey(scopeOf(v), str(v.name)) : null),
  rowKeyDisplay: (v) => str(v.name) ?? "",
  rowRefKeys: (v) => [str(v.code), str(v.name)],
  async loadExisting(tx, ctx) {
    const propertyId = requireProperty(ctx);
    const rows = await tx.position.findMany({
      where: { OR: [{ propertyId }, { propertyId: null }] },
      select: { name: true, code: true, propertyId: true, isActive: true, createdAt: true },
    });
    return rows.map((r) => ({
      key: compositeKey(scopeOfRecord(r.propertyId), r.name),
      refKeys: [r.code, r.name],
      description: `${scopeText(scopeOfRecord(r.propertyId))}${r.code ? `, code ${r.code}` : ""}${r.isActive ? "" : ", inactive"}, created ${day(r.createdAt)}`,
      attrs: { isActive: r.isActive },
    }));
  },
  references: [
    // positionService.assertDepartmentCompatible: a department at another
    // property is incompatible — such departments are never candidates
    // here (only this property's and organization-wide ones are loaded).
    sheetRef("department", "Department", "departmentRef", "DEPARTMENTS", "Add it to the Departments sheet or create it first"),
    sheetRef("reportsTo", "Reports To", "reportsToRef", "POSITIONS", "Add it to the Positions sheet or create it first"),
  ],
  messages: {
    duplicateNoun: "Position",
    duplicateRule: "A position name can appear only once per scope (this property / organization-wide).",
    alreadyExists: (display, _e, row) =>
      `A position named "${truncate(display)}" already exists ${scopeText(scopeOf(row.row.values))}. This row would be skipped; the existing position is never changed.`,
  },
  rowRules(row, state, ctx, help) {
    checkScopeAllowed(row, ctx, help.push, help.worsen, "Applies To");
    codeWarnings(row, state, "position", help.push);
  },
};

const STAFF: SheetDomain = {
  sheetId: "STAFF",
  entityLabel: "staff member",
  entityLabelPlural: "staff members",
  scopePhrase: PROPERTY_OR_ORG,
  keyColumnName: "Employee Number",
  refKeyLabels: ["employee number"],
  // Staff has no unique constraint; the employee number (when given) is
  // the import's duplicate key. Without one, a same-name match is only a
  // warning — two different people can share a name.
  rowKey: (v) => str(v.employeeNumber),
  rowKeyDisplay: (v) => str(v.employeeNumber) ?? "",
  rowRefKeys: (v) => [str(v.employeeNumber)],
  async loadExisting(tx, ctx) {
    const propertyId = requireProperty(ctx);
    // Visible scope only: this property's staff plus organization-wide
    // (unassigned) staff — the same set listStaff/getUserBranchScope expose
    // to a manager of this property. Never another branch's staff.
    const rows = await tx.staff.findMany({
      where: { OR: [{ primaryPropertyId: propertyId }, { primaryPropertyId: null }] },
      select: { fullName: true, employeeNumber: true, primaryPropertyId: true, createdAt: true, driverProfile: { select: { name: true } } },
    });
    // The description deliberately omits the person's name: it can surface
    // in an ambiguity message on another workbook's sheet (a Transportation
    // driver's staff link), seen by someone who holds only the drivers
    // permission. The name stays in attrs for the Staff sheet's own message.
    return rows.map((r) => ({
      key: r.employeeNumber,
      refKeys: [r.employeeNumber],
      description: `${scopeText(scopeOfRecord(r.primaryPropertyId))}, added ${day(r.createdAt)}`,
      attrs: { fullName: r.fullName, linkedDriver: Boolean(r.driverProfile) },
    }));
  },
  references: [
    sheetRef("manager", "Manager Employee Number", "managerRef", "STAFF", "Add the manager to the Staff sheet or create them first"),
    sheetRef("position", "Primary Position", "positionRef", "POSITIONS", "Add it to the Positions sheet or create it first"),
  ],
  messages: {
    duplicateNoun: "Employee number",
    duplicateRule: "Each employee number must appear once.",
    alreadyExists: (display, existing) =>
      `A staff member with employee number "${truncate(display)}" already exists (${truncate(String(existing.attrs?.fullName ?? ""), 40)}, ${existing.description}). This row would be skipped; existing staff records are never changed.`,
  },
  rowRules(row, state, ctx, help) {
    checkScopeAllowed(row, ctx, help.push, help.worsen, "Assigned To");
    const values = row.row.values;
    const fullName = str(values.fullName);
    if (!str(values.employeeNumber) && fullName) {
      const sameExisting = state.existing.filter((e) => e.attrs?.fullName === fullName);
      const sameInFile = state.rows.filter((r) => r !== row && str(r.row.values.fullName) === fullName);
      if (sameExisting.length > 0 || sameInFile.length > 0) {
        help.push(
          "WARNING",
          "POSSIBLE_DUPLICATE",
          `${sameExisting.length > 0 ? "A staff member" : `Row ${sameInFile.map((r) => r.row.rowNumber).join(", ")}`} already has the name "${truncate(fullName)}". Without an Employee Number this row would create a separate person — add an Employee Number if this is the same person.`,
          "Full Name",
        );
      }
    }
    // positionAssignmentService.assignPosition throws PositionInactiveError.
    const position = row.resolved.position;
    if (position?.kind === "EXISTING" && position.record.attrs?.isActive === false) {
      help.push("ERROR", "POSITION_INACTIVE", `Position "${truncate(str(values.positionRef) ?? "")}" is inactive and cannot be assigned. Reactivate it first or choose another position.`, "Primary Position");
      help.worsen("INVALID");
    }
  },
};

// ---------------------------------------------------------------------------
// 3. Accommodation (Import-I behaviour preserved exactly).
// ---------------------------------------------------------------------------
function describeExistingRoomType(rt: { category: string; basePrice: unknown; createdAt: Date }): string {
  return `${rt.category.toLowerCase()} at KSh ${String(rt.basePrice)}, created ${rt.createdAt.toISOString().slice(0, 10)}`;
}

const ROOM_TYPES: SheetDomain = {
  sheetId: "ROOM_TYPES",
  entityLabel: "room type",
  entityLabelPlural: "room types",
  scopePhrase: AT_PROPERTY,
  keyColumnName: "Room Type Name",
  refKeyLabels: ["name"],
  rowKey: (v) => str(v.name),
  rowKeyDisplay: (v) => str(v.name) ?? "",
  rowRefKeys: (v) => [str(v.name)],
  async loadExisting(tx, ctx) {
    const rows = await tx.roomType.findMany({ where: { propertyId: requireProperty(ctx) }, select: { name: true, category: true, basePrice: true, createdAt: true } });
    return rows.map((r) => ({ key: r.name, refKeys: [r.name], description: describeExistingRoomType(r) }));
  },
  references: [],
  messages: { duplicateNoun: "Room type", duplicateRule: "Each room type name must appear once." },
  // A room type that would be created but that no room in this file
  // refers to is not an error, but it cannot actually be booked.
  finalize(state, all, _ctx, push) {
    const rooms = all.get("ROOMS");
    const referenced = new Set((rooms?.rows ?? []).map((r) => str(r.row.values.roomTypeName)).filter((n): n is string => n !== null));
    for (const rs of state.rows) {
      const name = str(rs.row.values.name);
      if (rs.outcome === "WOULD_CREATE" && name !== null && !referenced.has(name)) {
        push(rs, "WARNING", "NO_ROOMS_FOR_ROOM_TYPE", `Room type "${truncate(name)}" has no rooms listed on the Rooms sheet. Guests cannot book it until rooms are added.`, "Room Type Name");
      }
    }
  },
};

const ROOMS: SheetDomain = {
  sheetId: "ROOMS",
  entityLabel: "room",
  entityLabelPlural: "rooms",
  scopePhrase: AT_PROPERTY,
  keyColumnName: "Room Label",
  refKeyLabels: ["label"],
  rowKey: (v) => str(v.label),
  rowKeyDisplay: (v) => str(v.label) ?? "",
  rowRefKeys: (v) => [str(v.label)],
  async loadExisting(tx, ctx) {
    const rows = await tx.room.findMany({ where: { propertyId: requireProperty(ctx) }, select: { label: true, roomType: { select: { name: true } } } });
    return rows.map((r) => ({ key: r.label, refKeys: [r.label], description: `room type ${r.roomType.name}`, attrs: { roomTypeName: r.roomType.name } }));
  },
  references: [sheetRef("roomType", "Room Type Name", "roomTypeName", "ROOM_TYPES")],
  messages: {
    duplicateNoun: "Room label",
    duplicateRule: "Room labels must be unique at a property.",
    alreadyExists: (display, existing, row) => {
      const typeName = str(row.row.values.roomTypeName);
      const existingType = String(existing.attrs?.roomTypeName ?? "");
      const typeNote =
        typeName !== null && existingType !== typeName
          ? ` It currently has room type "${truncate(existingType)}"; the file's "${truncate(typeName)}" would not be applied.`
          : "";
      return `Room "${truncate(display)}" already exists at this property and would be skipped (existing rooms are never changed by import).${typeNote}`;
    },
  },
};

// ---------------------------------------------------------------------------
// 4–12. Business Unit catalogues.
// ---------------------------------------------------------------------------
const KITCHEN_STATION = existingNamed("kitchen station", "kitchen stations", "Create the station in the app first, or leave the column blank", (tx, propertyId) =>
  tx.kitchenStation.findMany({ where: { propertyId }, select: { name: true, isActive: true, createdAt: true } }),
);

function inactiveWarning(row: RowState, refId: string, column: string, label: string, push: (s: "ERROR" | "WARNING", c: string, m: string, col?: string | null) => void) {
  const r = row.resolved[refId];
  if (r?.kind === "EXISTING" && r.record.attrs?.isActive === false) {
    push("WARNING", "REFERENCE_INACTIVE", `The ${label} this row refers to is currently inactive.`, column);
  }
}

const RESTAURANT_CATEGORIES = categoryDomain({
  sheetId: "RESTAURANT_CATEGORIES",
  entityLabel: "menu category",
  entityLabelPlural: "menu categories",
  keyColumnName: "Category Name",
  load: (tx, propertyId) => tx.menuCategory.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const RESTAURANT_MENU_ITEMS = itemDomain({
  sheetId: "RESTAURANT_MENU_ITEMS",
  entityLabel: "menu item",
  entityLabelPlural: "menu items",
  keyColumnName: "Item Name",
  categorySheetId: "RESTAURANT_CATEGORIES",
  categoryColumnName: "Category Name",
  load: (tx, propertyId) => tx.menuItem.findMany({ where: { propertyId }, select: { name: true, createdAt: true, category: { select: { name: true } } } }),
  extraReferences: [existingRef("station", "Kitchen Station", "stationName", KITCHEN_STATION)],
  rowRules(row, _state, _ctx, help) {
    const price = str(row.row.values.price);
    const cost = str(row.row.values.costPrice);
    if (price !== null && cost !== null && Number(cost) > Number(price)) {
      help.push("WARNING", "COST_ABOVE_PRICE", `Cost Price (${cost}) is higher than the selling Price (${price}).`, "Cost Price (KSh)");
    }
    inactiveWarning(row, "station", "Kitchen Station", "kitchen station", help.push);
  },
});

const BAR_CATEGORIES = categoryDomain({
  sheetId: "BAR_CATEGORIES",
  entityLabel: "drink category",
  entityLabelPlural: "drink categories",
  keyColumnName: "Category Name",
  load: (tx, propertyId) => tx.barDrinkCategory.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const BAR_DRINKS = itemDomain({
  sheetId: "BAR_DRINKS",
  entityLabel: "drink",
  entityLabelPlural: "drinks",
  keyColumnName: "Drink Name",
  categorySheetId: "BAR_CATEGORIES",
  categoryColumnName: "Category Name",
  load: (tx, propertyId) => tx.barDrink.findMany({ where: { propertyId }, select: { name: true, createdAt: true, category: { select: { name: true } } } }),
});

const COFFEE_CATEGORIES = categoryDomain({
  sheetId: "COFFEE_CATEGORIES",
  entityLabel: "coffee shop category",
  entityLabelPlural: "coffee shop categories",
  keyColumnName: "Category Name",
  load: (tx, propertyId) => tx.coffeeShopMenuCategory.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const COFFEE_MENU_ITEMS = itemDomain({
  sheetId: "COFFEE_MENU_ITEMS",
  entityLabel: "coffee shop item",
  entityLabelPlural: "coffee shop items",
  keyColumnName: "Item Name",
  categorySheetId: "COFFEE_CATEGORIES",
  categoryColumnName: "Category Name",
  load: (tx, propertyId) => tx.coffeeShopMenuItem.findMany({ where: { propertyId }, select: { name: true, createdAt: true, category: { select: { name: true } } } }),
});

const SPA_CATEGORIES = categoryDomain({
  sheetId: "SPA_CATEGORIES",
  entityLabel: "treatment category",
  entityLabelPlural: "treatment categories",
  keyColumnName: "Category Name",
  load: (tx, propertyId) => tx.spaTreatmentCategory.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const SPA_TREATMENTS = itemDomain({
  sheetId: "SPA_TREATMENTS",
  entityLabel: "treatment",
  entityLabelPlural: "treatments",
  keyColumnName: "Treatment Name",
  categorySheetId: "SPA_CATEGORIES",
  categoryColumnName: "Category Name",
  load: (tx, propertyId) => tx.spaTreatment.findMany({ where: { propertyId }, select: { name: true, createdAt: true, category: { select: { name: true } } } }),
});

function simpleNamedDomain(opts: {
  sheetId: string;
  entityLabel: string;
  entityLabelPlural: string;
  keyColumnName: string;
  load: (tx: Prisma.TransactionClient, propertyId: string) => Promise<NamedRow[]>;
}): SheetDomain {
  return categoryDomain(opts);
}

const GYM_PLANS = simpleNamedDomain({
  sheetId: "GYM_PLANS",
  entityLabel: "membership plan",
  entityLabelPlural: "membership plans",
  keyColumnName: "Plan Name",
  load: (tx, propertyId) => tx.gymMembershipPlan.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const FITNESS_AREA = existingNamed("fitness area", "fitness areas", "Create the fitness area in the app first, or leave the column blank", (tx, propertyId) =>
  tx.gymFitnessArea.findMany({ where: { propertyId }, select: { name: true, isActive: true, createdAt: true } }),
);

const GYM_EQUIPMENT: SheetDomain = {
  sheetId: "GYM_EQUIPMENT",
  entityLabel: "equipment item",
  entityLabelPlural: "equipment items",
  scopePhrase: AT_PROPERTY,
  keyColumnName: "Equipment Name",
  refKeyLabels: ["name"],
  // The same equipment name may sit in two fitness areas.
  rowKey: (v) => (str(v.name) ? compositeKey(str(v.fitnessAreaName), str(v.name)) : null),
  rowKeyDisplay: (v) => str(v.name) ?? "",
  rowRefKeys: (v) => [str(v.name)],
  async loadExisting(tx, ctx) {
    const rows = await tx.gymEquipment.findMany({ where: { propertyId: requireProperty(ctx) }, select: { name: true, createdAt: true, fitnessArea: { select: { name: true } } } });
    return rows.map((r) => ({
      key: compositeKey(r.fitnessArea?.name ?? null, r.name),
      refKeys: [r.name],
      description: `${r.fitnessArea ? `in ${truncate(r.fitnessArea.name, 40)}` : "no fitness area"}, created ${day(r.createdAt)}`,
    }));
  },
  references: [existingRef("fitnessArea", "Fitness Area", "fitnessAreaName", FITNESS_AREA)],
  messages: { duplicateNoun: "Equipment", duplicateRule: "An equipment name can appear only once per fitness area." },
  rowRules(row, _s, _c, help) {
    inactiveWarning(row, "fitnessArea", "Fitness Area", "fitness area", help.push);
  },
};

const CONFERENCE_VENUES = simpleNamedDomain({
  sheetId: "CONFERENCE_VENUES",
  entityLabel: "venue",
  entityLabelPlural: "venues",
  keyColumnName: "Venue Name",
  load: (tx, propertyId) => tx.conferenceVenue.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const POOL_CATEGORIES = categoryDomain({
  sheetId: "POOL_CATEGORIES",
  entityLabel: "activity category",
  entityLabelPlural: "activity categories",
  keyColumnName: "Category Name",
  load: (tx, propertyId) => tx.poolActivityCategory.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const POOL_AREA = existingNamed("pool area", "pool areas", "Create the pool area in the app first, or leave the column blank", (tx, propertyId) =>
  tx.poolArea.findMany({ where: { propertyId }, select: { name: true, isActive: true, createdAt: true } }),
);

const POOL_ACTIVITIES = itemDomain({
  sheetId: "POOL_ACTIVITIES",
  entityLabel: "activity",
  entityLabelPlural: "activities",
  keyColumnName: "Activity Name",
  categorySheetId: "POOL_CATEGORIES",
  categoryColumnName: "Category Name",
  load: (tx, propertyId) => tx.poolActivity.findMany({ where: { propertyId }, select: { name: true, createdAt: true, category: { select: { name: true } } } }),
  extraReferences: [existingRef("pool", "Pool Area", "poolName", POOL_AREA)],
  rowRules(row, _s, _c, help) {
    inactiveWarning(row, "pool", "Pool Area", "pool area", help.push);
  },
});

// --- Transportation -------------------------------------------------------
const VEHICLES: SheetDomain = {
  sheetId: "TRANSPORT_VEHICLES",
  entityLabel: "vehicle",
  entityLabelPlural: "vehicles",
  scopePhrase: AT_PROPERTY,
  keyColumnName: "Plate Number",
  refKeyLabels: ["plate number"],
  rowKey: (v) => str(v.plateNumber),
  rowKeyDisplay: (v) => str(v.plateNumber) ?? "",
  rowRefKeys: (v) => [str(v.plateNumber)],
  async loadExisting(tx, ctx) {
    const propertyId = requireProperty(ctx);
    // vehicles @@unique([tenantId, plateNumber]) is tenant-wide, so every
    // plate in the organization must be checked — but another property's
    // vehicle is never described (only "registered at another property").
    const rows = await tx.vehicle.findMany({ select: { plateNumber: true, propertyId: true, make: true, model: true, createdAt: true } });
    return rows.map((r) => ({
      key: r.plateNumber,
      refKeys: [r.plateNumber],
      description: r.propertyId === propertyId ? `${truncate(r.make, 30)} ${truncate(r.model, 30)}, added ${day(r.createdAt)}` : "registered at another property",
      attrs: { atThisProperty: r.propertyId === propertyId },
    }));
  },
  references: [],
  messages: {
    duplicateNoun: "Plate number",
    duplicateRule: "Plate numbers must be unique across your organization.",
    alreadyExists: (display) => `A vehicle with plate "${truncate(display)}" already exists at this property. This row would be skipped; the existing vehicle is never changed.`,
  },
  onExistingMatch(existing, _row, help) {
    if (existing.attrs?.atThisProperty) return undefined;
    help.push(
      "ERROR",
      "PLATE_IN_USE_ELSEWHERE",
      "This plate number is already registered to a vehicle at another property in your organization. Plate numbers are unique organization-wide, so it cannot be added here.",
      "Plate Number",
    );
    help.worsen("INVALID");
    return "HANDLED";
  },
};

const DRIVERS: SheetDomain = {
  sheetId: "TRANSPORT_DRIVERS",
  entityLabel: "driver",
  entityLabelPlural: "drivers",
  scopePhrase: AT_PROPERTY,
  keyColumnName: "License Number",
  refKeyLabels: ["license number"],
  rowKey: (v) => str(v.licenseNumber),
  rowKeyDisplay: (v) => str(v.licenseNumber) ?? "",
  rowRefKeys: (v) => [str(v.licenseNumber)],
  async loadExisting(tx, ctx) {
    const rows = await tx.driver.findMany({ where: { propertyId: requireProperty(ctx) }, select: { name: true, licenseNumber: true, createdAt: true } });
    return rows.map((r) => ({ key: r.licenseNumber, refKeys: [r.licenseNumber], description: `${truncate(r.name, 40)}, added ${day(r.createdAt)}`, attrs: { name: r.name } }));
  },
  // Cross-workbook: resolved against the Staff sheet when it is in the
  // same master file, otherwise against existing staff (this property or
  // unassigned) — linkDriverToStaff rejects staff assigned elsewhere.
  references: [sheetRef("staff", "Staff Employee Number", "staffRef", "STAFF", "Add them as staff first (Workforce & Organization template)")],
  messages: {
    duplicateNoun: "License number",
    duplicateRule: "Each license number must appear once.",
    alreadyExists: (display, existing) =>
      `A driver with license number "${truncate(display)}" already exists at this property (${existing.description}). This row would be skipped; the existing driver is never changed.`,
  },
  rowRules(row, state, _ctx, help) {
    const v = row.row.values;
    const name = str(v.name);
    if (!str(v.licenseNumber) && name && state.existing.some((e) => e.attrs?.name === name)) {
      help.push("WARNING", "POSSIBLE_DUPLICATE", `A driver named "${truncate(name)}" already exists at this property. Without a License Number this row would create a separate driver.`, "Driver Name");
    }
    const expiry = str(v.licenseExpiry);
    if (expiry && expiry < new Date().toISOString().slice(0, 10)) {
      help.push("WARNING", "LICENSE_EXPIRED", `License Expiry ${expiry} is in the past.`, "License Expiry");
    }
    const staffRef = str(v.staffRef);
    if (staffRef) {
      // Driver.staffId is @unique: one staff member, one driver profile.
      const staff = row.resolved.staff;
      if (staff?.kind === "EXISTING" && staff.record.attrs?.linkedDriver) {
        help.push("ERROR", "STAFF_ALREADY_LINKED", `Staff member "${truncate(staffRef)}" is already linked to another driver. A staff member can be linked to only one driver.`, "Staff Employee Number");
        help.worsen("INVALID");
      }
      const others = state.rows.filter((r) => r !== row && str(r.row.values.staffRef) === staffRef);
      if (others.length > 0) {
        help.push("ERROR", "STAFF_LINKED_TWICE", `Staff member "${truncate(staffRef)}" is also linked on row ${others.map((r) => r.row.rowNumber).join(", ")}. A staff member can be linked to only one driver.`, "Staff Employee Number");
        help.worsen("INVALID");
      }
    }
  },
};

const TRANSFER_LOCATIONS = simpleNamedDomain({
  sheetId: "TRANSFER_LOCATIONS",
  entityLabel: "transfer location",
  entityLabelPlural: "transfer locations",
  keyColumnName: "Location Name",
  load: (tx, propertyId) => tx.transferLocation.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const TRANSFER_CATEGORIES = categoryDomain({
  sheetId: "TRANSFER_CATEGORIES",
  entityLabel: "transfer service category",
  entityLabelPlural: "transfer service categories",
  keyColumnName: "Category Name",
  load: (tx, propertyId) => tx.transferServiceCategory.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const TRANSFER_SERVICES = itemDomain({
  sheetId: "TRANSFER_SERVICES",
  entityLabel: "transfer service",
  entityLabelPlural: "transfer services",
  keyColumnName: "Service Name",
  categorySheetId: "TRANSFER_CATEGORIES",
  categoryColumnName: "Category Name",
  load: (tx, propertyId) => tx.transferService.findMany({ where: { propertyId }, select: { name: true, createdAt: true, category: { select: { name: true } } } }),
  extraReferences: [
    sheetRef("pickup", "Pickup Location", "pickupLocationName", "TRANSFER_LOCATIONS"),
    sheetRef("dropoff", "Drop-off Location", "dropoffLocationName", "TRANSFER_LOCATIONS"),
  ],
  rowRules(row, _s, _c, help) {
    const pickup = str(row.row.values.pickupLocationName);
    if (pickup !== null && pickup === str(row.row.values.dropoffLocationName)) {
      help.push("WARNING", "SAME_PICKUP_AND_DROPOFF", "Pickup and drop-off are the same location.", "Drop-off Location");
    }
  },
});

const LAUNDRY_CATEGORIES = categoryDomain({
  sheetId: "LAUNDRY_CATEGORIES",
  entityLabel: "laundry service category",
  entityLabelPlural: "laundry service categories",
  keyColumnName: "Category Name",
  load: (tx, propertyId) => tx.laundryServiceCategory.findMany({ where: { propertyId }, select: { name: true, createdAt: true } }),
});

const LAUNDRY_SERVICES = itemDomain({
  sheetId: "LAUNDRY_SERVICES",
  entityLabel: "laundry service",
  entityLabelPlural: "laundry services",
  keyColumnName: "Service Name",
  categorySheetId: "LAUNDRY_CATEGORIES",
  categoryColumnName: "Category Name",
  load: (tx, propertyId) => tx.laundryService.findMany({ where: { propertyId }, select: { name: true, createdAt: true, category: { select: { name: true } } } }),
});

// ---------------------------------------------------------------------------
// 13. Inventory.
// ---------------------------------------------------------------------------
function buLabel(bu: string | null): string {
  return bu ? (BU_LABEL.get(bu) ?? bu) : "shared";
}

const INVENTORY_ITEMS: SheetDomain = {
  sheetId: "INVENTORY_ITEMS",
  entityLabel: "inventory item",
  entityLabelPlural: "inventory items",
  scopePhrase: AT_PROPERTY,
  keyColumnName: "Item Name",
  refKeyLabels: ["name"],
  // @@unique([tenantId, propertyId, businessUnitId, name]) — enforced by
  // Postgres only when businessUnitId is set; the import applies the same
  // (business unit, name) key to shared items too, with ambiguity = error.
  rowKey: (v) => (str(v.name) ? compositeKey(str(v.businessUnitId), str(v.name)) : null),
  rowKeyDisplay: (v) => str(v.name) ?? "",
  rowRefKeys: (v) => [str(v.name) ? compositeKey(str(v.businessUnitId), str(v.name)) : null],
  async loadExisting(tx, ctx) {
    const rows = await tx.inventoryItem.findMany({
      where: { propertyId: requireProperty(ctx) },
      select: { name: true, businessUnitId: true, unit: true, createdAt: true, supplier: { select: { name: true } } },
    });
    return rows.map((r) => ({
      key: compositeKey(r.businessUnitId, r.name),
      refKeys: [compositeKey(r.businessUnitId, r.name)],
      description: `${buLabel(r.businessUnitId)} item counted in ${truncate(r.unit, 20)}, created ${day(r.createdAt)}`,
      attrs: { preferredSupplierName: r.supplier?.name ?? null },
    }));
  },
  references: [],
  messages: {
    duplicateNoun: "Item",
    duplicateRule: "An item name can appear only once per business unit.",
    alreadyExists: (display, _e, row) =>
      `An inventory item named "${truncate(display)}" (${buLabel(str(row.row.values.businessUnitId))}) already exists at this property. This row would be skipped; the existing item and its stock are never changed.`,
  },
  rowRules(row, _s, _c, help) {
    const v = row.row.values;
    if ((str(v.purchaseUnit) === null) !== (str(v.unitsPerPurchase) === null)) {
      help.push("WARNING", "INCOMPLETE_PURCHASE_UNIT", "Purchase Unit and Units per Purchase Unit work as a pair; fill in both for unit conversion to apply.", "Purchase Unit");
    }
  },
};

const INVENTORY_SUPPLIER_LINKS: SheetDomain = {
  sheetId: "INVENTORY_SUPPLIER_LINKS",
  entityLabel: "supplier link",
  entityLabelPlural: "supplier links",
  scopePhrase: AT_PROPERTY,
  keyColumnName: "Supplier Name",
  refKeyLabels: ["name"],
  // supplier_items @@unique([supplierId, inventoryItemId]).
  rowKey: (v) => (str(v.itemName) && str(v.supplierName) ? compositeKey(str(v.itemBusinessUnitId), str(v.itemName), str(v.supplierName)) : null),
  rowKeyDisplay: (v) => `${str(v.itemName) ?? ""} / ${str(v.supplierName) ?? ""}`,
  rowRefKeys: () => [null],
  async loadExisting(tx, ctx) {
    const rows = await tx.supplierItem.findMany({
      where: { inventoryItem: { propertyId: requireProperty(ctx) } },
      select: { isPreferred: true, createdAt: true, supplier: { select: { name: true } }, inventoryItem: { select: { name: true, businessUnitId: true } } },
    });
    return rows.map((r) => ({
      key: compositeKey(r.inventoryItem.businessUnitId, r.inventoryItem.name, r.supplier.name),
      refKeys: [null],
      description: `${r.isPreferred ? "preferred, " : ""}linked ${day(r.createdAt)}`,
    }));
  },
  references: [
    {
      id: "item",
      columnName: "Item Name",
      value: (v) => (str(v.itemName) ? compositeKey(str(v.itemBusinessUnitId), str(v.itemName)) : null),
      display: (v) => `${str(v.itemName) ?? ""}${str(v.itemBusinessUnitId) ? ` (${buLabel(str(v.itemBusinessUnitId))})` : ""}`,
      target: { sheetId: "INVENTORY_ITEMS" },
    },
    sheetRef("supplier", "Supplier Name", "supplierName", "SUPPLIERS", "Import it with the Suppliers template first"),
  ],
  messages: {
    duplicateNoun: "Item and supplier pair",
    duplicateRule: "Each item can be linked to the same supplier only once.",
    alreadyExists: (display) =>
      `"${truncate(display)}" is already linked. This row would be skipped; the existing link (price, lead time, preferred flag) is never changed by import.`,
  },
  rowRules(row, state, _ctx, help) {
    const v = row.row.values;
    if (v.isPreferred !== true) return;
    const itemKey = compositeKey(str(v.itemBusinessUnitId), str(v.itemName));
    const others = state.rows.filter((r) => r !== row && r.row.values.isPreferred === true && compositeKey(str(r.row.values.itemBusinessUnitId), str(r.row.values.itemName)) === itemKey);
    if (others.length > 0) {
      help.push("ERROR", "MULTIPLE_PREFERRED", `Item "${truncate(str(v.itemName) ?? "")}" is marked preferred on rows ${[row, ...others].map((r) => r.row.rowNumber).sort((a, b) => a - b).join(", ")}. An item can have at most one preferred supplier.`, "Preferred Supplier");
      help.worsen("INVALID");
    }
    const item = row.resolved.item;
    const current = item?.kind === "EXISTING" ? (item.record.attrs?.preferredSupplierName as string | null) : null;
    if (current && current !== str(v.supplierName)) {
      help.push(
        "WARNING",
        "PREFERRED_SUPPLIER_CHANGE",
        `This item's current preferred supplier is "${truncate(current)}". Importing this row as preferred would make "${truncate(str(v.supplierName) ?? "")}" the preferred supplier instead.`,
        "Preferred Supplier",
      );
    }
  },
};

export const SHEET_DOMAINS: Map<string, SheetDomain> = new Map(
  [
    SUPPLIERS,
    DEPARTMENTS,
    POSITIONS,
    STAFF,
    ROOM_TYPES,
    ROOMS,
    RESTAURANT_CATEGORIES,
    RESTAURANT_MENU_ITEMS,
    BAR_CATEGORIES,
    BAR_DRINKS,
    COFFEE_CATEGORIES,
    COFFEE_MENU_ITEMS,
    SPA_CATEGORIES,
    SPA_TREATMENTS,
    GYM_PLANS,
    GYM_EQUIPMENT,
    CONFERENCE_VENUES,
    POOL_CATEGORIES,
    POOL_ACTIVITIES,
    VEHICLES,
    DRIVERS,
    TRANSFER_LOCATIONS,
    TRANSFER_CATEGORIES,
    TRANSFER_SERVICES,
    LAUNDRY_CATEGORIES,
    LAUNDRY_SERVICES,
    INVENTORY_ITEMS,
    INVENTORY_SUPPLIER_LINKS,
  ].map((d) => [d.sheetId, d]),
);
