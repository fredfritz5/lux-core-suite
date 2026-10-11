import { RoomCategory } from "@prisma/client";
import type { Resource } from "../permissions/permissionCatalog.js";

// Import-I — the one shared description of every Excel workbook the
// platform knows about. Both the template generator (importTemplate.ts)
// and the upload validator (importParser.ts + the per-workbook
// relationship/business validators) read THIS object — there is no
// second, hand-maintained list of headers/types anywhere else, so a
// template and its parser cannot drift apart (approval spec §6/§16).
//
// Deliberately NOT derived mechanically from each route's Zod create
// schema: those schemas include fields that must never be customer-
// editable spreadsheet columns (propertyId — the scope comes from the
// authenticated request, never from a cell), plus array/URL/policy fields
// that have no safe single-cell representation. Each column below is an
// explicit, reviewed mapping onto one real Prisma field, and its bounds
// mirror the real domain validator it corresponds to (cited per column).

// Column types the Accommodation reference implementation actually uses.
// Date/boolean are intentionally not implemented yet — no approved
// Import-I column needs them, and an unused type would be untested code.
// They are added when the first workbook that needs them (e.g. Staff hire
// date, Import-III-b) is built.
export type ImportColumnType = "text" | "integer" | "decimal" | "enum";

export interface ImportEnumOption {
  value: string; // the real Prisma enum value written to the database
  label: string; // what the customer sees in the dropdown
}

export interface ImportColumnReference {
  // The worksheet (same workbook) whose natural-key column this column
  // points at — e.g. Rooms."Room Type Name" -> Room Types."Room Type Name".
  sheetId: string;
  // Human-readable entity name used in "import or create X first" errors.
  entityLabel: string;
}

export interface ImportColumnDef {
  key: string; // internal field key (matches the Prisma field where one exists)
  header: string; // exact header text in the generated template (without the required marker)
  type: ImportColumnType;
  required: boolean;
  description: string;
  example: string;
  // text
  maxLength?: number;
  // integer / decimal
  min?: number;
  minExclusive?: boolean;
  max?: number;
  decimals?: number;
  // enum
  options?: ImportEnumOption[];
  // reference
  reference?: ImportColumnReference;
  width?: number;
  // Protected / internal fields never appear as columns. This flag is
  // only a documentation aid for the START HERE sheet.
}

export type DuplicateStrategy =
  // A real database unique constraint backs the key (e.g. Room.label per
  // property): an existing match is a definite duplicate.
  | { kind: "UNIQUE_CONSTRAINT"; keyColumn: string; constraint: string }
  // No database constraint (e.g. RoomType.name): exact scoped name match,
  // and more than one match is an ambiguity error, never "pick the first".
  | { kind: "SCOPED_NAME_MATCH"; keyColumn: string };

export interface ImportSheetDef {
  id: string; // stable machine id, e.g. "ROOM_TYPES"
  name: string; // exact worksheet tab name
  targetEntity: string; // Prisma model
  description: string;
  dependsOn: string[]; // sheet ids that must be processed first
  duplicateStrategy: DuplicateStrategy;
  columns: ImportColumnDef[];
}

export type WorkbookScope = "PROPERTY" | "TENANT";
export type WorkbookAvailability = "AVAILABLE" | "COMING_LATER";

export interface ImportWorkbookDef {
  id: string; // e.g. "ACCOMMODATION"
  displayName: string;
  description: string;
  scope: WorkbookScope;
  // BusinessUnitInstallation.businessUnitId this workbook requires, or
  // null for platform-level master data (Suppliers, Workforce, Inventory).
  businessUnitId: string | null;
  // The destination entity's EXISTING permission(s) — every one listed is
  // required (no new *.import keys; approval spec §12).
  permissions: Resource[];
  availability: WorkbookAvailability;
  unavailableReason?: string;
  // Worksheet names approved for this workbook (approval spec §4), in
  // dependency order. For AVAILABLE workbooks this equals sheets[].name.
  plannedWorksheets: string[];
  // Only present for AVAILABLE workbooks — a COMING_LATER entry never
  // ships a template, so it never ships columns that haven't been
  // verified against the real schema and services.
  templateVersion?: string;
  sheets?: ImportSheetDef[];
}

// ---------------------------------------------------------------------------
// Import-I global limits. PROVISIONAL development defaults (approval spec
// §22 item 1) — not benchmarked production numbers.
// ---------------------------------------------------------------------------
export const IMPORT_LIMITS = {
  maxUploadBytes: 5 * 1024 * 1024, // 5 MB compressed
  maxDataRowsPerJob: 500, // across every data sheet in the workbook
  maxIssuesPersisted: 2000,
  maxCellTextLength: 2000, // any single cell; per-column maxLength is tighter
  previewRetentionDays: 7,
} as const;

// Worksheets every generated workbook carries besides its data sheets.
export const START_HERE_SHEET = "START HERE";
export const EXAMPLES_SHEET = "Examples";
export const META_SHEET = "_template_meta"; // veryHidden; structure marker only, never an authority for scope

// Header text that maps to an internal/protected field. A column carrying
// one of these is rejected outright (PROTECTED_COLUMN) instead of being
// reported as merely "unexpected" — a clearer signal that someone tried to
// supply scope/identity from the file.
export const PROTECTED_HEADER_PATTERNS: RegExp[] = [
  /^tenant\s*_?id$/i,
  /^tenant$/i,
  /^property\s*_?id$/i,
  /^room\s*_?type\s*_?id$/i,
  /^id$/i,
  /^.*\bid$/i,
  /^created\s*_?(at|by)$/i,
  /^updated\s*_?at$/i,
  /^booked\s*_?room\s*_?rate$/i,
  /^password/i,
  /^role$/i,
  /^permissions?$/i,
];

// ---------------------------------------------------------------------------
// Accommodation (reference implementation) — Room Types, Rooms.
// Columns are exactly approval spec §5's approved sets, mapped onto the
// real RoomType/Room models (schema.prisma) and bounded by the real
// validators in accommodationPropertyRoutes.ts.
// ---------------------------------------------------------------------------

const POSTGRES_INT_MAX = 2_147_483_647;

const ROOM_CATEGORY_LABELS: Record<RoomCategory, string> = {
  STANDARD: "Standard",
  SUPERIOR: "Superior",
  DELUXE: "Deluxe",
  EXECUTIVE: "Executive",
  SUITE: "Suite",
  FAMILY: "Family",
  ACCESSIBLE: "Accessible",
  SPECIALTY: "Specialty",
  LONG_STAY: "Long Stay",
};

const ROOM_TYPES_SHEET: ImportSheetDef = {
  id: "ROOM_TYPES",
  name: "Room Types",
  targetEntity: "RoomType",
  description: "The kinds of room this property sells, each with its nightly rate. Fill this in before Rooms.",
  dependsOn: [],
  // RoomType has no @@unique on (propertyId, name) — approval spec §2
  // decision 1: exact scoped name match, ambiguity = hard error.
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumn: "name" },
  columns: [
    {
      key: "name",
      header: "Room Type Name",
      type: "text",
      required: true,
      // RoomType.name: String, route schema z.string().min(1). The 120
      // ceiling is an import-safety bound on a reference key, not a
      // domain rule — the longest realistic room type name is far shorter.
      maxLength: 120,
      description: "The name guests and staff see, e.g. Deluxe King. Rooms refer to a room type by this exact name.",
      example: "Deluxe King",
      width: 28,
    },
    {
      key: "basePrice",
      header: "Nightly Rate (KSh)",
      type: "decimal",
      required: true,
      // RoomType.basePrice Decimal(10,2); route: z.coerce.number().positive()
      min: 0,
      minExclusive: true,
      max: 99_999_999.99,
      decimals: 2,
      description: "Standard price per night in Kenya Shillings. Must be greater than 0, at most 2 decimal places.",
      example: "12500.00",
      width: 20,
    },
    {
      key: "category",
      header: "Category",
      type: "enum",
      required: false,
      // RoomType.category RoomCategory @default(STANDARD)
      options: (Object.keys(ROOM_CATEGORY_LABELS) as RoomCategory[]).map((value) => ({ value, label: ROOM_CATEGORY_LABELS[value] })),
      description: "Pick from the dropdown. Leave blank to use Standard.",
      example: "Deluxe",
      width: 16,
    },
    {
      key: "maxAdults",
      header: "Max Adults",
      type: "integer",
      required: false,
      // RoomType.maxAdults Int?; route: z.coerce.number().int().positive()
      min: 0,
      minExclusive: true,
      max: POSTGRES_INT_MAX, // Postgres INTEGER ceiling — a storage bound, not a business rule
      description: "Whole number, at least 1.",
      example: "2",
      width: 12,
    },
    {
      key: "maxChildren",
      header: "Max Children",
      type: "integer",
      required: false,
      // RoomType.maxChildren Int?; route: z.coerce.number().int().nonnegative()
      min: 0,
      max: POSTGRES_INT_MAX, // Postgres INTEGER ceiling — a storage bound, not a business rule
      description: "Whole number, 0 or more.",
      example: "1",
      width: 13,
    },
    {
      key: "description",
      header: "Description",
      type: "text",
      required: false,
      // RoomType.description String?
      maxLength: 1000,
      description: "Optional short description shown to guests.",
      example: "King bed, garden view, walk-in shower.",
      width: 44,
    },
  ],
};

const ROOMS_SHEET: ImportSheetDef = {
  id: "ROOMS",
  name: "Rooms",
  targetEntity: "Room",
  description: "Every physical room at this property. Each room belongs to one room type.",
  dependsOn: ["ROOM_TYPES"],
  // rooms.@@unique([propertyId, label]) — a real database constraint.
  duplicateStrategy: { kind: "UNIQUE_CONSTRAINT", keyColumn: "label", constraint: "rooms(propertyId, label)" },
  columns: [
    {
      key: "label",
      header: "Room Label",
      type: "text",
      required: true,
      // Room.label String, route z.string().min(1); unique per property.
      maxLength: 50,
      description: "The room number or label staff use, e.g. 101 or K1. Must be unique at this property.",
      example: "101",
      width: 14,
    },
    {
      key: "roomTypeName",
      header: "Room Type Name",
      type: "text",
      required: true,
      maxLength: 120,
      reference: { sheetId: "ROOM_TYPES", entityLabel: "room type" },
      description: "Must exactly match a Room Type Name on the Room Types sheet, or an existing room type at this property.",
      example: "Deluxe King",
      width: 28,
    },
    {
      key: "floor",
      header: "Floor",
      type: "text",
      required: false,
      // Room.floor String?
      maxLength: 50,
      description: "Optional, e.g. 1 or Ground.",
      example: "1",
      width: 10,
    },
    {
      key: "wing",
      header: "Wing",
      type: "text",
      required: false,
      // Room.wing String?
      maxLength: 50,
      description: "Optional, e.g. East Wing.",
      example: "Garden Wing",
      width: 16,
    },
  ],
};

const ACCOMMODATION_WORKBOOK: ImportWorkbookDef = {
  id: "ACCOMMODATION",
  displayName: "Accommodation",
  description: "Room types and rooms for one property.",
  scope: "PROPERTY",
  businessUnitId: "accommodation",
  // Both accommodationPropertyRoutes.ts POST /room-types and POST /rooms
  // are gated by requirePermission("properties").
  permissions: ["properties"],
  availability: "AVAILABLE",
  plannedWorksheets: ["Room Types", "Rooms"],
  templateVersion: "ACCOMMODATION-1",
  sheets: [ROOM_TYPES_SHEET, ROOMS_SHEET],
};

// ---------------------------------------------------------------------------
// The remaining 12 approved workbooks (approval spec §3/§4). Registered so
// the catalog is complete and honest, but NOT available: their column sets,
// reference rules, and permissions have not been verified column-by-column
// against the real schema and services in Import-I, and shipping an
// unverified template would mislead a customer into filling in data the
// platform would later reject or mis-map. Each lists the destination
// permission the real routes use today.
// ---------------------------------------------------------------------------
function comingLater(
  id: string,
  displayName: string,
  description: string,
  scope: WorkbookScope,
  businessUnitId: string | null,
  permissions: Resource[],
  plannedWorksheets: string[],
  unavailableReason: string,
): ImportWorkbookDef {
  return { id, displayName, description, scope, businessUnitId, permissions, availability: "COMING_LATER", plannedWorksheets, unavailableReason };
}

const DEFERRED_REASON_CATALOG =
  "Planned for a later import phase. Column mappings and reference rules have not yet been verified against this module's live validation, so no template is offered yet.";

export const IMPORT_WORKBOOKS: ImportWorkbookDef[] = [
  comingLater("SUPPLIERS", "Suppliers", "Organization-wide supplier list.", "TENANT", null, ["suppliers"], ["Suppliers"], `${DEFERRED_REASON_CATALOG} (Import-III-a)`),
  comingLater(
    "WORKFORCE",
    "Workforce & Organization",
    "Departments, positions, and staff records (never login access).",
    "TENANT",
    null,
    ["staff"],
    ["Departments", "Positions", "Staff"],
    `${DEFERRED_REASON_CATALOG} Department/Position code uniqueness is still an open decision (approval spec §21). (Import-III)`,
  ),
  ACCOMMODATION_WORKBOOK,
  comingLater("RESTAURANT", "Restaurant", "Menu categories and menu items.", "PROPERTY", "restaurant", ["restaurant.menu.manage"], ["Menu Categories", "Menu Items"], `${DEFERRED_REASON_CATALOG} (Import-IV)`),
  comingLater("BAR", "Bar & Lounge", "Drink categories and drinks.", "PROPERTY", "bar", ["bar.drinks.manage"], ["Drink Categories", "Drinks"], `${DEFERRED_REASON_CATALOG} (Import-V)`),
  comingLater("COFFEE_SHOP", "Coffee Shop", "Menu categories and menu items.", "PROPERTY", "coffee_shop", ["coffeeShop.menu.manage"], ["Menu Categories", "Menu Items"], `${DEFERRED_REASON_CATALOG} (Import-V)`),
  comingLater("SPA", "Spa & Wellness", "Treatment categories and treatments.", "PROPERTY", "spa", ["spa.treatments.manage"], ["Treatment Categories", "Treatments"], `${DEFERRED_REASON_CATALOG} (Import-V)`),
  comingLater("GYM", "Gym & Fitness", "Membership plans and equipment.", "PROPERTY", "gym", ["gym.plans.manage", "gym.equipment.manage"], ["Membership Plans", "Equipment"], `${DEFERRED_REASON_CATALOG} (Import-V)`),
  comingLater("CONFERENCE", "Conference & Events", "Venues.", "PROPERTY", "conference_events", ["conferenceEvents.venues.manage"], ["Venues"], `${DEFERRED_REASON_CATALOG} (Import-V)`),
  comingLater("POOL", "Pool & Recreation", "Activity categories and activities.", "PROPERTY", "pool_recreation", ["poolRecreation.activities.manage"], ["Activity Categories", "Activities"], `${DEFERRED_REASON_CATALOG} (Import-V)`),
  comingLater(
    "TRANSPORTATION",
    "Transportation",
    "Vehicles, drivers, locations, service categories, and transfer services.",
    "PROPERTY",
    "transportation",
    ["transportation.vehicles.manage", "transportation.drivers.manage", "transportation.locations.manage", "transportation.services.manage"],
    ["Vehicles", "Drivers", "Transfer Locations", "Transfer Service Categories", "Transfer Services"],
    `${DEFERRED_REASON_CATALOG} The 5-sheet dependency chain needs its own verified ordering tests. (Import-V)`,
  ),
  comingLater("LAUNDRY", "Laundry Services", "Service categories and services.", "PROPERTY", "laundry_services", ["laundryServices.services.manage"], ["Service Categories", "Services"], `${DEFERRED_REASON_CATALOG} (Import-V)`),
  comingLater(
    "INVENTORY",
    "Inventory",
    "Inventory catalog items and supplier associations (never stock quantities).",
    "PROPERTY",
    null,
    ["inventory_manage"],
    ["Inventory Items", "Supplier Associations"],
    `${DEFERRED_REASON_CATALOG} Depends on Suppliers being importable first. (Import-VI)`,
  ),
];

export function findWorkbook(id: string): ImportWorkbookDef | undefined {
  return IMPORT_WORKBOOKS.find((w) => w.id === id);
}

// Narrowed type for a workbook that actually ships a template.
export type AvailableWorkbookDef = ImportWorkbookDef & { templateVersion: string; sheets: ImportSheetDef[] };

export function isAvailableWorkbook(w: ImportWorkbookDef): w is AvailableWorkbookDef {
  return w.availability === "AVAILABLE" && Boolean(w.templateVersion) && Array.isArray(w.sheets) && w.sheets.length > 0;
}

export function requiredMarker(column: ImportColumnDef): string {
  return column.required ? `${column.header} *` : column.header;
}
