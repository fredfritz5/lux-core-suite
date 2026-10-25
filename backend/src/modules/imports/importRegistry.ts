import {
  ConferenceVenueAmenity,
  InventoryCategory,
  RoomCategory,
  SupplierCategory,
  TransferLocationType,
} from "@prisma/client";
import type { Resource } from "../permissions/permissionCatalog.js";

// Import-I / Milestone A — the one shared description of every Excel
// workbook the platform knows about. The template generator
// (importTemplate.ts), the parser (importParser.ts), the master-workbook
// contract (importMaster.ts), and the relationship/business validators
// (importDomains.ts via importValidationEngine.ts) all read THIS object —
// there is no second, hand-maintained list of headers/types anywhere else,
// so a template and its parser cannot drift apart (approval spec §6/§16),
// and an individual workbook and the master onboarding workbook use the
// exact same column contracts.
//
// Deliberately NOT derived mechanically from each route's Zod create
// schema: those schemas include fields that must never be customer-
// editable spreadsheet columns (propertyId / tenant scope — the scope comes
// from the authenticated request, never from a cell — and internal ids
// such as categoryId/supplierId, which a customer replaces with a
// human-readable reference resolved server-side). Each column below is an
// explicit, reviewed mapping onto one real Prisma field (or a reference
// that resolves to one), and its bounds mirror the real domain validator
// it corresponds to (cited per sheet).

export type ImportColumnType = "text" | "integer" | "decimal" | "enum" | "boolean" | "date" | "list";

export interface ImportEnumOption {
  value: string; // the real Prisma enum value / internal value written to the database
  label: string; // what the customer sees in the dropdown
}

export interface ImportColumnReference {
  // The worksheet whose rows this column can point at (same workbook, or —
  // for a cross-workbook reference — a sheet of another workbook that is
  // matched against master-workbook rows when both are in one master file,
  // and against existing records otherwise). Undefined for references that
  // resolve against existing records only (no worksheet creates them).
  sheetId?: string;
  // Human-readable entity name used in "import or create X first" errors.
  entityLabel: string;
  // How the customer identifies the target (documentation only).
  matchBy: string;
}

export interface ImportColumnDef {
  key: string; // internal field key (matches the Prisma field where one exists)
  header: string; // exact header text in the generated template (without the required marker)
  type: ImportColumnType;
  required: boolean;
  description: string;
  example: string;
  // text / list items
  maxLength?: number;
  format?: "email";
  // integer / decimal / date (date bounds are years)
  min?: number;
  minExclusive?: boolean;
  max?: number;
  decimals?: number;
  // enum / list (list: allowed values when present, otherwise free text items)
  options?: ImportEnumOption[];
  maxItems?: number;
  // reference
  reference?: ImportColumnReference;
  // What a blank optional cell means (documentation only).
  blankMeans?: string;
  width?: number;
}

export type DuplicateStrategy =
  // A real database unique constraint backs the key (e.g. Room.label per
  // property): an existing match is a definite duplicate.
  | { kind: "UNIQUE_CONSTRAINT"; keyColumns: string[]; constraint: string }
  // No database constraint (e.g. RoomType.name): exact scoped match, and
  // more than one match is an ambiguity error, never "pick the first".
  | { kind: "SCOPED_NAME_MATCH"; keyColumns: string[] };

export interface ImportSheetDef {
  id: string; // stable machine id, globally unique across every workbook (e.g. "ROOM_TYPES")
  name: string; // exact worksheet tab name in the individual workbook
  masterName: string; // exact worksheet tab name in the master onboarding workbook (≤31 chars, unique)
  targetEntity: string; // Prisma model
  description: string;
  dependsOn: string[]; // sheet ids that must be processed first (may be in another workbook)
  duplicateStrategy: DuplicateStrategy;
  // Destination permission this specific sheet's records require (subset of
  // the workbook's permissions; documentation + START HERE).
  permission: Resource;
  columns: ImportColumnDef[];
}

export type WorkbookScope = "PROPERTY" | "TENANT";
export type WorkbookAvailability = "AVAILABLE" | "COMING_LATER";

// The three readiness levels the brief asks the client to see clearly.
// dataEntry: a template can be downloaded and filled in.
// validation: an uploaded file is fully validated and previewed.
// execution: confirmed records can actually be created. Always false in
// Milestone A — no workbook creates operational records yet. Import-II turns it on for ACCOMMODATION only.
export interface WorkbookReadiness {
  dataEntry: boolean;
  validation: boolean;
  execution: boolean;
}

export interface ImportWorkbookDef {
  id: string; // e.g. "ACCOMMODATION"
  displayName: string;
  description: string;
  scope: WorkbookScope;
  // BusinessUnitInstallation.businessUnitId this workbook requires, or
  // null for platform-level master data (Suppliers, Workforce, Inventory).
  businessUnitId: string | null;
  // The destination entities' EXISTING permission(s) — every one listed is
  // required (no new *.import keys; approval spec §12).
  permissions: Resource[];
  availability: WorkbookAvailability;
  unavailableReason?: string;
  readiness: WorkbookReadiness;
  // Worksheet names approved for this workbook, in dependency order. For
  // AVAILABLE workbooks this equals sheets[].name.
  plannedWorksheets: string[];
  templateVersion?: string;
  sheets?: ImportSheetDef[];
}

// ---------------------------------------------------------------------------
// Global limits. PROVISIONAL defaults — see the Milestone A benchmark
// (HOSPITALITY_CORE_EXCEL_IMPORT_MULTI_BU_MILESTONE_A_REPORT.md §7) for
// what was actually measured and why these numbers were kept.
// ---------------------------------------------------------------------------
export const IMPORT_LIMITS = {
  maxUploadBytes: 5 * 1024 * 1024, // 5 MB compressed
  maxDataRowsPerJob: 500, // across every data sheet in one individual workbook
  maxIssuesPersisted: 2000,
  maxCellTextLength: 2000, // any single cell; per-column maxLength is tighter
  previewRetentionDays: 7,
} as const;

// The master onboarding workbook carries up to 28 data sheets in one file,
// so it has its own structural/resource envelope (benchmarked; see report).
export const MASTER_LIMITS = {
  maxUploadBytes: 5 * 1024 * 1024,
  maxDataRowsPerJob: 2000, // across every section of one master file
  maxDataRowsPerSheet: 500, // same per-sheet ceiling as an individual workbook
  preparedRowsPerSheet: 200, // formatting/dropdowns pre-applied to rows 2..201 of each master sheet
} as const;

// Worksheets every generated workbook carries besides its data sheets.
export const START_HERE_SHEET = "START HERE";
export const EXAMPLES_SHEET = "Examples";
export const MANIFEST_SHEET = "Manifest"; // master workbook only
export const META_SHEET = "_template_meta"; // veryHidden; structure marker only, never an authority for scope

export const MASTER_WORKBOOK_ID = "MASTER";
export const MASTER_TEMPLATE_VERSION = "MASTER-1";

// Header text that maps to an internal/protected field. A column carrying
// one of these is rejected outright (PROTECTED_COLUMN) instead of being
// reported as merely "unexpected" — a clearer signal that someone tried to
// supply scope/identity, credentials, or stock quantities from the file.
export const PROTECTED_HEADER_PATTERNS: RegExp[] = [
  /^tenant\s*_?id$/i,
  /^tenant$/i,
  /^property\s*_?id$/i,
  /^room\s*_?type\s*_?id$/i,
  /^id$/i,
  /^.*\bid$/i,
  /^.*[a-z]Id$/, // camelCase internal ids such as categoryId, supplierId
  /^created\s*_?(at|by)$/i,
  /^updated\s*_?at$/i,
  /^booked\s*_?room\s*_?rate$/i,
  /^password/i,
  /^role$/i,
  /^permissions?$/i,
  /^(login|username|user\s*_?name|user\s*account)$/i,
  /^(current\s*_?quantity|quantity\s*on\s*hand|on\s*hand|opening\s*(stock|balance|quantity)|stock\s*(level|quantity))$/i,
];

const POSTGRES_INT_MAX = 2_147_483_647;
const POSTGRES_INT_MIN = -2_147_483_648;
const DECIMAL_10_2_MAX = 99_999_999.99; // every money column here is Decimal(10,2)

const NOT_EXECUTABLE_YET = { dataEntry: true, validation: true, execution: false } as const;

// ---------------------------------------------------------------------------
// Enum label maps. Typed as Record<PrismaEnum, string>, so adding a value
// to a Prisma enum without labelling it here is a compile error.
// ---------------------------------------------------------------------------
function enumOptions<T extends string>(labels: Record<T, string>): ImportEnumOption[] {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}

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

const SUPPLIER_CATEGORY_LABELS: Record<SupplierCategory, string> = {
  FOOD: "Food",
  LINEN: "Linen",
  MAINTENANCE: "Maintenance",
  OTHER: "Other",
};

const INVENTORY_CATEGORY_LABELS: Record<InventoryCategory, string> = {
  LINENS: "Linens",
  TOILETRIES: "Toiletries",
  CLEANING_SUPPLIES: "Cleaning Supplies",
  FOOD_BEVERAGE: "Food & Beverage",
  OFFICE_SUPPLIES: "Office Supplies",
  OTHER: "Other",
};

const TRANSFER_LOCATION_TYPE_LABELS: Record<TransferLocationType, string> = {
  PICKUP: "Pickup",
  DROPOFF: "Drop-off",
  AIRPORT: "Airport",
  OTHER: "Other",
};

const VENUE_AMENITY_LABELS: Record<ConferenceVenueAmenity, string> = {
  PROJECTOR: "Projector",
  LED_SCREEN: "LED Screen",
  PA_SYSTEM: "PA System",
  MICROPHONES: "Microphones",
  STAGE: "Stage",
  SOUND_MIXER: "Sound Mixer",
  LIGHTING: "Lighting",
  WIFI: "WiFi",
  AIR_CONDITIONING: "Air Conditioning",
  POWER_BACKUP: "Power Backup",
  WHEELCHAIR_ACCESSIBLE: "Wheelchair Accessible",
  RECORDING_AVAILABLE: "Recording Available",
  CATERING_AVAILABLE: "Catering Available",
  EXTERNAL_CATERING_ALLOWED: "External Catering Allowed",
};

// The 10 Business Unit ids of businessUnits/registry.ts (a test pins this
// list to the real registry). Duplicated as plain data rather than
// imported, because the BU definitions pull in every BU's router.
// Supplier.businessUnitId / InventoryItem.businessUnitId /
// Department.businessUnitId / Position.defaultBusinessUnitId /
// Staff.primaryBusinessUnitId are free strings against this registry.
export const BUSINESS_UNIT_OPTIONS: ImportEnumOption[] = [
  { value: "accommodation", label: "Accommodation" },
  { value: "spa", label: "Spa & Wellness" },
  { value: "restaurant", label: "Restaurant" },
  { value: "gym", label: "Gym & Fitness" },
  { value: "conference_events", label: "Conference & Events" },
  { value: "coffee_shop", label: "Coffee Shop" },
  { value: "bar", label: "Bar & Lounge" },
  { value: "laundry_services", label: "Laundry Services" },
  { value: "pool_recreation", label: "Pool & Recreation" },
  { value: "transportation", label: "Transportation" },
];

// Workforce rows choose between the two scopes the domain actually
// supports (Department/Position/Staff propertyId: the bound property, or
// null = organization-wide). The property itself is never typed: "This
// property" always means the property bound to the job by the signed-in
// request.
export const SCOPE_OPTIONS: ImportEnumOption[] = [
  { value: "PROPERTY", label: "This property" },
  { value: "ORGANIZATION", label: "Organization-wide" },
];

// ---------------------------------------------------------------------------
// Column builders (the shapes repeat across every catalogue sheet).
// ---------------------------------------------------------------------------
type ColumnOverrides = Partial<ImportColumnDef>;

function textCol(key: string, header: string, required: boolean, maxLength: number, description: string, example: string, extra: ColumnOverrides = {}): ImportColumnDef {
  return { key, header, type: "text", required, maxLength, description, example, width: Math.min(44, Math.max(14, header.length + 4)), ...extra };
}

function nameCol(header: string, description: string, example: string, maxLength = 120): ImportColumnDef {
  return textCol("name", header, true, maxLength, description, example, { width: 28 });
}

function descriptionCol(example = ""): ImportColumnDef {
  return textCol("description", "Description", false, 1000, "Optional short description.", example, { width: 40 });
}

function displayOrderCol(): ImportColumnDef {
  return {
    key: "displayOrder",
    header: "Display Order",
    type: "integer",
    required: false,
    // route: z.coerce.number().int().optional(); column Int @default(0)
    min: POSTGRES_INT_MIN,
    max: POSTGRES_INT_MAX,
    description: "Optional whole number controlling list order (lower first).",
    example: "1",
    blankMeans: "0",
    width: 14,
  };
}

function priceCol(key: string, header: string, description: string, example: string, required = true): ImportColumnDef {
  // route: z.coerce.number().positive(); column Decimal(10,2)
  return { key, header, type: "decimal", required, min: 0, minExclusive: true, max: DECIMAL_10_2_MAX, decimals: 2, description, example, width: 18 };
}

function positiveIntCol(key: string, header: string, required: boolean, description: string, example: string): ImportColumnDef {
  // route: z.coerce.number().int().positive()
  return { key, header, type: "integer", required, min: 0, minExclusive: true, max: POSTGRES_INT_MAX, description, example, width: 16 };
}

function nonNegativeIntCol(key: string, header: string, description: string, example: string): ImportColumnDef {
  // route: z.coerce.number().int().nonnegative()
  return { key, header, type: "integer", required: false, min: 0, max: POSTGRES_INT_MAX, description, example, width: 16 };
}

function referenceCol(key: string, header: string, required: boolean, reference: ImportColumnReference, description: string, example: string, maxLength = 120): ImportColumnDef {
  return { key, header, type: "text", required, maxLength, reference, description, example, width: 28 };
}

function businessUnitCol(key: string, header: string, description: string): ImportColumnDef {
  return { key, header, type: "enum", required: false, options: BUSINESS_UNIT_OPTIONS, description, example: "Restaurant", blankMeans: "none", width: 22 };
}

function scopeCol(header: string, description: string): ImportColumnDef {
  return { key: "scope", header, type: "enum", required: false, options: SCOPE_OPTIONS, description, example: "This property", blankMeans: "This property", width: 20 };
}

function categorySheet(
  id: string,
  name: string,
  masterName: string,
  targetEntity: string,
  permission: Resource,
  nameHeader: string,
  description: string,
  example: string,
): ImportSheetDef {
  // Every BU category model: name + description? + displayOrder, propertyId
  // required, no unique constraint (e.g. BarDrinkCategory @@index only).
  // Create routes: { name: min(1), description?: string, displayOrder?: int }.
  return {
    id,
    name,
    masterName,
    targetEntity,
    description,
    dependsOn: [],
    duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["name"] },
    permission,
    columns: [nameCol(nameHeader, `The category name. Rows on the next sheet refer to a category by this exact name.`, example), descriptionCol(), displayOrderCol()],
  };
}

function categoryRef(sheetId: string, header: string, entityLabel: string, example: string): ImportColumnDef {
  return referenceCol(
    "categoryName",
    header,
    true,
    { sheetId, entityLabel, matchBy: "exact category name" },
    `Must exactly match a name on the categories sheet, or an existing ${entityLabel} at this property.`,
    example,
  );
}

// ---------------------------------------------------------------------------
// 1. Suppliers (tenant-wide). Supplier: name String @@unique([tenantId,
// name]), phone?, email?, category SupplierCategory @default(OTHER),
// businessUnitId? (free string). supplierRoutes.ts createSupplierSchema:
// name min(1), phone?, email().optional(), category enum default OTHER,
// businessUnitId?. Permission: requirePermission("suppliers").
// ---------------------------------------------------------------------------
const SUPPLIERS_SHEET: ImportSheetDef = {
  id: "SUPPLIERS",
  name: "Suppliers",
  masterName: "Suppliers",
  targetEntity: "Supplier",
  description: "Every vendor your organization buys from. Suppliers are organization-wide, not tied to one property.",
  dependsOn: [],
  duplicateStrategy: { kind: "UNIQUE_CONSTRAINT", keyColumns: ["name"], constraint: "suppliers(tenantId, name)" },
  permission: "suppliers",
  columns: [
    textCol("name", "Supplier Name", true, 150, "The supplier's name. Must be unique in your organization. Inventory supplier links refer to a supplier by this exact name.", "Fresh Farm Produce Ltd", { width: 30 }),
    { key: "category", header: "Category", type: "enum", required: false, options: enumOptions(SUPPLIER_CATEGORY_LABELS), description: "Pick from the dropdown.", example: "Food", blankMeans: "Other", width: 16 },
    textCol("phone", "Phone", false, 40, "Optional contact phone number.", "+254 700 000 000"),
    textCol("email", "Email", false, 254, "Optional contact email address.", "orders@freshfarm.co.ke", { format: "email", width: 30 }),
    businessUnitCol("businessUnitId", "Business Unit", "Optional. The business unit whose Suppliers page this vendor belongs to. Leave blank for an organization-wide supplier."),
  ],
};

// ---------------------------------------------------------------------------
// 2. Workforce & Organization (Departments, Positions, Staff).
// organizationRoutes.ts departmentInputSchema / positionInputSchema and
// staffRoutes.ts createStaffSchema; departmentService/positionService
// enforce a per-scope exact-name conflict check (no DB constraint);
// createStaff never creates a User — there is no login column here and
// login/role/password headers are PROTECTED. Permission: "staff".
// ---------------------------------------------------------------------------
const DEPARTMENTS_SHEET: ImportSheetDef = {
  id: "DEPARTMENTS",
  name: "Departments",
  masterName: "Departments",
  targetEntity: "Department",
  description: "Internal organizational groupings (Front Office, Kitchen, Finance). A department can belong to this property or be organization-wide.",
  dependsOn: [],
  // departmentService.assertNoNameConflict: same tenant + same propertyId (null = organization-wide) + same exact name.
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["scope", "name"] },
  permission: "staff",
  columns: [
    textCol("name", "Department Name", true, 120, "The department's name. Must be unique within its scope.", "Front Office", { width: 26 }),
    textCol("code", "Code", false, 30, "Optional short code, e.g. FO. Positions can refer to a department by code or by name.", "FO"),
    scopeCol("Applies To", "This property, or Organization-wide (shared by every property). Only Owners can create organization-wide departments."),
    businessUnitCol("businessUnitId", "Business Unit", "Optional. The business unit this department sits inside, if any."),
    descriptionCol("Reception, concierge and guest relations."),
    { ...displayOrderCol(), key: "sortOrder", header: "Sort Order", blankMeans: "none" },
  ],
};

const POSITIONS_SHEET: ImportSheetDef = {
  id: "POSITIONS",
  name: "Positions",
  masterName: "Positions",
  targetEntity: "Position",
  description: "Job positions (Front Desk Agent, Head Chef). A position never grants system access or permissions.",
  dependsOn: ["DEPARTMENTS"],
  // positionService.assertNoNameConflict: same tenant + propertyId + exact name.
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["scope", "name"] },
  permission: "staff",
  columns: [
    textCol("name", "Position Name", true, 120, "The position's name. Must be unique within its scope.", "Front Desk Agent", { width: 26 }),
    textCol("code", "Code", false, 30, "Optional short code. Staff and other positions can refer to a position by code or by name.", "FDA"),
    referenceCol("departmentRef", "Department", false, { sheetId: "DEPARTMENTS", entityLabel: "department", matchBy: "department code or exact name" }, "Optional. A department code or exact name from the Departments sheet, or an existing department here or organization-wide.", "Front Office"),
    referenceCol("reportsToRef", "Reports To", false, { sheetId: "POSITIONS", entityLabel: "position", matchBy: "position code or exact name" }, "Optional. The code or exact name of the position this one reports to (another row on this sheet, or an existing position).", "Front Office Manager"),
    scopeCol("Applies To", "This property, or Organization-wide. Only Owners can create organization-wide positions."),
    businessUnitCol("defaultBusinessUnitId", "Default Business Unit", "Optional. The business unit this position usually works in."),
    descriptionCol(),
    { ...displayOrderCol(), key: "sortOrder", header: "Sort Order", blankMeans: "none" },
  ],
};

const STAFF_SHEET: ImportSheetDef = {
  id: "STAFF",
  name: "Staff",
  masterName: "Staff",
  targetEntity: "Staff",
  description: "Workforce records. Importing staff NEVER creates a login, password, role, or permission — system access is granted separately, one person at a time, by an authorized manager.",
  dependsOn: ["POSITIONS"],
  // Staff has no unique constraint; employeeNumber is the import's
  // duplicate key when present (approval spec §6 tier 2).
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["employeeNumber"] },
  permission: "staff",
  columns: [
    textCol("fullName", "Full Name", true, 150, "The person's full name.", "Mary Wanjiku", { width: 26 }),
    textCol("employeeNumber", "Employee Number", false, 50, "Recommended. Used to detect people already on record and to refer to a manager. Must be unique within this file.", "EMP-0001"),
    textCol("jobTitle", "Job Title", false, 120, "Optional free-text title.", "Front Desk Agent"),
    textCol("phone", "Phone", false, 40, "Optional.", "+254 711 000 000"),
    textCol("email", "Contact Email", false, 254, "Optional contact email. This is NOT a login — it never creates system access.", "mary@example.com", { format: "email", width: 28 }),
    { key: "hireDate", header: "Hire Date", type: "date", required: false, min: 1900, max: 2100, description: "Optional. Type the date as YYYY-MM-DD, e.g. 2024-03-01.", example: "2024-03-01", width: 14 },
    scopeCol("Assigned To", "This property, or Organization-wide. Only Owners can add organization-wide staff."),
    businessUnitCol("primaryBusinessUnitId", "Primary Business Unit", "Optional. The business unit this person mainly works in."),
    referenceCol("managerRef", "Manager Employee Number", false, { sheetId: "STAFF", entityLabel: "manager", matchBy: "employee number" }, "Optional. The Employee Number of this person's manager (another row on this sheet, or an existing staff member).", "EMP-0100", 50),
    referenceCol("positionRef", "Primary Position", false, { sheetId: "POSITIONS", entityLabel: "position", matchBy: "position code or exact name" }, "Optional. The code or exact name of this person's main position. Recorded as an organizational assignment only — it never grants permissions.", "Front Desk Agent"),
  ],
};

// ---------------------------------------------------------------------------
// 3. Accommodation (reference implementation) — Room Types, Rooms.
// accommodationPropertyRoutes.ts POST /room-types and POST /rooms, both
// requirePermission("properties").
// ---------------------------------------------------------------------------
const ROOM_TYPES_SHEET: ImportSheetDef = {
  id: "ROOM_TYPES",
  name: "Room Types",
  masterName: "Room Types",
  targetEntity: "RoomType",
  description: "The kinds of room this property sells, each with its nightly rate. Fill this in before Rooms.",
  dependsOn: [],
  // RoomType has no @@unique on (propertyId, name) — approval spec §2
  // decision 1: exact scoped name match, ambiguity = hard error.
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["name"] },
  permission: "properties",
  columns: [
    {
      key: "name",
      header: "Room Type Name",
      type: "text",
      required: true,
      // RoomType.name: String, route schema z.string().min(1). The 120
      // ceiling is an import-safety bound on a reference key.
      maxLength: 120,
      description: "The name guests and staff see, e.g. Deluxe King. Rooms refer to a room type by this exact name.",
      example: "Deluxe King",
      width: 28,
    },
    priceCol("basePrice", "Nightly Rate (KSh)", "Standard price per night in Kenya Shillings. Must be greater than 0, at most 2 decimal places.", "12500.00"),
    {
      key: "category",
      header: "Category",
      type: "enum",
      required: false,
      // RoomType.category RoomCategory @default(STANDARD)
      options: enumOptions(ROOM_CATEGORY_LABELS),
      description: "Pick from the dropdown. Leave blank to use Standard.",
      example: "Deluxe",
      blankMeans: "Standard",
      width: 16,
    },
    // RoomType.maxAdults Int?; route: z.coerce.number().int().positive()
    { ...positiveIntCol("maxAdults", "Max Adults", false, "Whole number, at least 1.", "2"), width: 12 },
    // RoomType.maxChildren Int?; route: z.coerce.number().int().nonnegative()
    { ...nonNegativeIntCol("maxChildren", "Max Children", "Whole number, 0 or more.", "1"), width: 13 },
    { ...descriptionCol("King bed, garden view, walk-in shower."), description: "Optional short description shown to guests.", width: 44 },
  ],
};

const ROOMS_SHEET: ImportSheetDef = {
  id: "ROOMS",
  name: "Rooms",
  masterName: "Rooms",
  targetEntity: "Room",
  description: "Every physical room at this property. Each room belongs to one room type.",
  dependsOn: ["ROOM_TYPES"],
  // rooms.@@unique([propertyId, label]) — a real database constraint.
  duplicateStrategy: { kind: "UNIQUE_CONSTRAINT", keyColumns: ["label"], constraint: "rooms(propertyId, label)" },
  // POST /rooms has required accommodation.inventory.manage since P2 A2 (it
  // was "properties" when this registry was written). Import-II calls the
  // same createUnits service, so it must demand the same permission or a
  // user holding only "properties" could create rooms through a file that
  // they cannot create by hand.
  permission: "accommodation.inventory.manage",
  columns: [
    textCol("label", "Room Label", true, 50, "The room number or label staff use, e.g. 101 or K1. Must be unique at this property.", "101", { width: 14 }),
    referenceCol("roomTypeName", "Room Type Name", true, { sheetId: "ROOM_TYPES", entityLabel: "room type", matchBy: "exact room type name" }, "Must exactly match a Room Type Name on the Room Types sheet, or an existing room type at this property.", "Deluxe King"),
    textCol("floor", "Floor", false, 50, "Optional, e.g. 1 or Ground.", "1", { width: 10 }),
    textCol("wing", "Wing", false, 50, "Optional, e.g. East Wing.", "Garden Wing", { width: 16 }),
  ],
};

// ---------------------------------------------------------------------------
// 4. Restaurant — MenuCategory, MenuItem (restaurantMenuRoutes.ts,
// requirePermission("restaurant.menu.manage")). createMenuItem rejects a
// category from another property (ParentPropertyMismatchError).
// ---------------------------------------------------------------------------
const RESTAURANT_CATEGORIES_SHEET = categorySheet(
  "RESTAURANT_CATEGORIES",
  "Categories",
  "Restaurant Categories",
  "MenuCategory",
  "restaurant.menu.manage",
  "Category Name",
  "Menu sections such as Starters, Mains, Desserts. Fill this in before Menu Items.",
  "Mains",
);

const RESTAURANT_ITEMS_SHEET: ImportSheetDef = {
  id: "RESTAURANT_MENU_ITEMS",
  name: "Menu Items",
  masterName: "Restaurant Menu Items",
  targetEntity: "MenuItem",
  description: "Dishes and drinks sold by the restaurant and kitchen. Each item belongs to one category.",
  dependsOn: ["RESTAURANT_CATEGORIES"],
  // MenuItem has no unique constraint; the import treats (category, name)
  // as the duplicate key — the same dish name may exist in two categories.
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["categoryName", "name"] },
  permission: "restaurant.menu.manage",
  columns: [
    categoryRef("RESTAURANT_CATEGORIES", "Category Name", "menu category", "Mains"),
    nameCol("Item Name", "The dish or drink name as guests see it.", "Grilled Tilapia"),
    priceCol("price", "Price (KSh)", "Selling price in Kenya Shillings. Greater than 0, at most 2 decimal places.", "1450.00"),
    descriptionCol("Whole tilapia, ugali, kachumbari."),
    textCol("sku", "SKU", false, 60, "Optional stock-keeping code.", "MN-001"),
    // route: costPrice z.coerce.number().nonnegative(); Decimal(10,2)
    { key: "costPrice", header: "Cost Price (KSh)", type: "decimal", required: false, min: 0, max: DECIMAL_10_2_MAX, decimals: 2, description: "Optional cost to make, 0 or more.", example: "600.00", width: 18 },
    nonNegativeIntCol("prepTimeMinutes", "Prep Time (minutes)", "Optional whole number of minutes, 0 or more.", "20"),
    { key: "dietaryTags", header: "Dietary Tags", type: "list", required: false, maxLength: 40, maxItems: 20, description: "Optional tags separated by semicolons, e.g. vegetarian; gluten-free.", example: "gluten-free; contains fish", width: 28 },
    referenceCol("stationName", "Kitchen Station", false, { entityLabel: "kitchen station", matchBy: "exact station name (existing stations only)" }, "Optional. The exact name of an existing kitchen station at this property (stations are set up in the app, not in this file).", "Grill"),
    displayOrderCol(),
  ],
};

// ---------------------------------------------------------------------------
// 5. Bar & Lounge — BarDrinkCategory, BarDrink (barDrinkRoutes.ts,
// requirePermission("bar.drinks.manage")).
// ---------------------------------------------------------------------------
const BAR_CATEGORIES_SHEET = categorySheet(
  "BAR_CATEGORIES",
  "Drink Categories",
  "Bar Drink Categories",
  "BarDrinkCategory",
  "bar.drinks.manage",
  "Category Name",
  "Drink sections such as Beers, Wines, Cocktails, Soft Drinks. Fill this in before Drinks.",
  "Cocktails",
);

const BAR_DRINKS_SHEET: ImportSheetDef = {
  id: "BAR_DRINKS",
  name: "Drinks",
  masterName: "Bar Drinks",
  targetEntity: "BarDrink",
  description: "Drinks sold at the bar. Each drink belongs to one drink category.",
  dependsOn: ["BAR_CATEGORIES"],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["categoryName", "name"] },
  permission: "bar.drinks.manage",
  columns: [
    categoryRef("BAR_CATEGORIES", "Category Name", "drink category", "Cocktails"),
    nameCol("Drink Name", "The drink name as guests see it.", "Dawa"),
    priceCol("price", "Price (KSh)", "Selling price in Kenya Shillings. Greater than 0.", "650.00"),
    // BarDrink.isAlcoholic Boolean @default(true); route isAlcoholic z.boolean().optional()
    { key: "isAlcoholic", header: "Alcoholic", type: "boolean", required: false, description: "Yes or No. Leave blank for Yes (the platform default).", example: "Yes", blankMeans: "Yes", width: 12 },
    descriptionCol("Vodka, honey, lime."),
    displayOrderCol(),
  ],
};

// ---------------------------------------------------------------------------
// 6. Coffee Shop — CoffeeShopMenuCategory, CoffeeShopMenuItem
// (coffeeShopMenuRoutes.ts, requirePermission("coffeeShop.menu.manage")).
// ---------------------------------------------------------------------------
const COFFEE_CATEGORIES_SHEET = categorySheet(
  "COFFEE_CATEGORIES",
  "Categories",
  "Coffee Categories",
  "CoffeeShopMenuCategory",
  "coffeeShop.menu.manage",
  "Category Name",
  "Coffee shop menu sections such as Hot Drinks, Pastries. Fill this in before Menu Items.",
  "Hot Drinks",
);

const COFFEE_ITEMS_SHEET: ImportSheetDef = {
  id: "COFFEE_MENU_ITEMS",
  name: "Menu Items",
  masterName: "Coffee Menu Items",
  targetEntity: "CoffeeShopMenuItem",
  description: "Items sold at the coffee shop. Each item belongs to one category.",
  dependsOn: ["COFFEE_CATEGORIES"],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["categoryName", "name"] },
  permission: "coffeeShop.menu.manage",
  columns: [
    categoryRef("COFFEE_CATEGORIES", "Category Name", "coffee shop category", "Hot Drinks"),
    nameCol("Item Name", "The item name as guests see it.", "Cappuccino"),
    priceCol("price", "Price (KSh)", "Selling price in Kenya Shillings. Greater than 0.", "350.00"),
    descriptionCol("Double shot, steamed milk."),
    displayOrderCol(),
  ],
};

// ---------------------------------------------------------------------------
// 7. Spa & Wellness — SpaTreatmentCategory, SpaTreatment
// (spaTreatmentRoutes.ts, requirePermission("spa.treatments.manage")).
// ---------------------------------------------------------------------------
const SPA_CATEGORIES_SHEET = categorySheet(
  "SPA_CATEGORIES",
  "Treatment Categories",
  "Spa Treatment Categories",
  "SpaTreatmentCategory",
  "spa.treatments.manage",
  "Category Name",
  "Treatment groups such as Massages, Facials. Fill this in before Treatments.",
  "Massages",
);

const SPA_TREATMENTS_SHEET: ImportSheetDef = {
  id: "SPA_TREATMENTS",
  name: "Treatments",
  masterName: "Spa Treatments",
  targetEntity: "SpaTreatment",
  description: "Treatments offered by the spa, each with a duration and price.",
  dependsOn: ["SPA_CATEGORIES"],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["categoryName", "name"] },
  permission: "spa.treatments.manage",
  columns: [
    categoryRef("SPA_CATEGORIES", "Category Name", "treatment category", "Massages"),
    nameCol("Treatment Name", "The treatment name as guests see it.", "Swedish Massage"),
    // SpaTreatment.durationMinutes Int (required); route int().positive()
    positiveIntCol("durationMinutes", "Duration (minutes)", true, "Whole number of minutes, at least 1.", "60"),
    priceCol("price", "Price (KSh)", "Price in Kenya Shillings. Greater than 0.", "6500.00"),
    descriptionCol("Full-body relaxation massage."),
    displayOrderCol(),
  ],
};

// ---------------------------------------------------------------------------
// 8. Gym & Fitness — GymMembershipPlan (gymRoutes.ts,
// "gym.plans.manage"), GymEquipment (gymEquipmentRoutes.ts,
// "gym.equipment.manage"; fitness area optional, must be at the same
// property — gymEquipmentService ParentPropertyMismatchError).
// ---------------------------------------------------------------------------
const GYM_PLANS_SHEET: ImportSheetDef = {
  id: "GYM_PLANS",
  name: "Membership Plans",
  masterName: "Gym Membership Plans",
  targetEntity: "GymMembershipPlan",
  description: "Membership plans sold by the gym, each with a price and length in days.",
  dependsOn: [],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["name"] },
  permission: "gym.plans.manage",
  columns: [
    nameCol("Plan Name", "The plan name as members see it.", "Monthly Unlimited"),
    priceCol("price", "Price (KSh)", "Plan price in Kenya Shillings. Greater than 0.", "5000.00"),
    positiveIntCol("durationDays", "Duration (days)", true, "Whole number of days the plan lasts, at least 1.", "30"),
    descriptionCol("Unlimited gym access for 30 days."),
    displayOrderCol(),
  ],
};

const GYM_EQUIPMENT_SHEET: ImportSheetDef = {
  id: "GYM_EQUIPMENT",
  name: "Equipment",
  masterName: "Gym Equipment",
  targetEntity: "GymEquipment",
  description: "Gym equipment, optionally placed in an existing fitness area.",
  dependsOn: [],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["fitnessAreaName", "name"] },
  permission: "gym.equipment.manage",
  columns: [
    nameCol("Equipment Name", "The equipment name.", "Treadmill"),
    referenceCol("fitnessAreaName", "Fitness Area", false, { entityLabel: "fitness area", matchBy: "exact fitness area name (existing areas only)" }, "Optional. The exact name of an existing fitness area at this property (areas are set up in the app).", "Cardio Zone"),
    // GymEquipment.quantity Int @default(1); route int().positive().optional()
    { ...positiveIntCol("quantity", "Quantity", false, "Optional whole number, at least 1. Blank means 1.", "4"), blankMeans: "1" },
    descriptionCol(),
    displayOrderCol(),
  ],
};

// ---------------------------------------------------------------------------
// 9. Conference & Events — ConferenceVenue (conferenceEventsRoutes.ts,
// "conferenceEvents.venues.manage"). ConferenceSeatingConfiguration
// deliberately excluded (approval spec §4 item 9).
// ---------------------------------------------------------------------------
const CONFERENCE_VENUES_SHEET: ImportSheetDef = {
  id: "CONFERENCE_VENUES",
  name: "Venues",
  masterName: "Conference Venues",
  targetEntity: "ConferenceVenue",
  description: "Meeting rooms, halls, and event spaces.",
  dependsOn: [],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["name"] },
  permission: "conferenceEvents.venues.manage",
  columns: [
    nameCol("Venue Name", "The venue name.", "Baobab Hall"),
    positiveIntCol("capacity", "Capacity", true, "Maximum number of people, at least 1.", "120"),
    { key: "amenities", header: "Amenities", type: "list", required: false, options: enumOptions(VENUE_AMENITY_LABELS), maxItems: 14, description: `Optional, separated by semicolons. Allowed: ${Object.values(VENUE_AMENITY_LABELS).join(", ")}.`, example: "Projector; WiFi; PA System", width: 34 },
    descriptionCol("Ground floor hall with garden access."),
    displayOrderCol(),
  ],
};

// ---------------------------------------------------------------------------
// 10. Pool & Recreation — PoolActivityCategory, PoolActivity
// (poolActivityRoutes.ts, "poolRecreation.activities.manage"; pool area
// optional, same-property check in poolActivityService).
// ---------------------------------------------------------------------------
const POOL_CATEGORIES_SHEET = categorySheet(
  "POOL_CATEGORIES",
  "Activity Categories",
  "Pool Activity Categories",
  "PoolActivityCategory",
  "poolRecreation.activities.manage",
  "Category Name",
  "Activity groups such as Swimming Lessons, Water Sports. Fill this in before Activities.",
  "Swimming Lessons",
);

const POOL_ACTIVITIES_SHEET: ImportSheetDef = {
  id: "POOL_ACTIVITIES",
  name: "Activities",
  masterName: "Pool Activities",
  targetEntity: "PoolActivity",
  description: "Bookable pool and recreation activities.",
  dependsOn: ["POOL_CATEGORIES"],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["categoryName", "name"] },
  permission: "poolRecreation.activities.manage",
  columns: [
    categoryRef("POOL_CATEGORIES", "Category Name", "activity category", "Swimming Lessons"),
    nameCol("Activity Name", "The activity name as guests see it.", "Kids Swim Class"),
    priceCol("price", "Price (KSh)", "Price in Kenya Shillings. Greater than 0.", "1500.00"),
    referenceCol("poolName", "Pool Area", false, { entityLabel: "pool area", matchBy: "exact pool area name (existing areas only)" }, "Optional. The exact name of an existing pool area at this property.", "Main Pool"),
    positiveIntCol("durationMinutes", "Duration (minutes)", false, "Optional whole number of minutes, at least 1.", "45"),
    positiveIntCol("capacity", "Capacity", false, "Optional maximum participants, at least 1.", "8"),
    descriptionCol(),
    displayOrderCol(),
  ],
};

// ---------------------------------------------------------------------------
// 11. Transportation — 5 sheets. Vehicle @@unique([tenantId, plateNumber])
// (tenant-wide); Driver.staffId @unique (link set via linkDriverToStaff,
// which requires the staff member be unassigned or at the driver's
// property); TransferService.categoryId required, pickup/dropoff locations
// optional but must be at the same property (transportationServiceService
// ParentPropertyMismatchError).
// ---------------------------------------------------------------------------
const VEHICLES_SHEET: ImportSheetDef = {
  id: "TRANSPORT_VEHICLES",
  name: "Vehicles",
  masterName: "Transport Vehicles",
  targetEntity: "Vehicle",
  description: "Vehicles used for transfers. Plate numbers are unique across your whole organization.",
  dependsOn: [],
  duplicateStrategy: { kind: "UNIQUE_CONSTRAINT", keyColumns: ["plateNumber"], constraint: "vehicles(tenantId, plateNumber)" },
  permission: "transportation.vehicles.manage",
  columns: [
    textCol("plateNumber", "Plate Number", true, 20, "The registration plate, e.g. KDA 123A. Unique across your organization.", "KDA 123A", { width: 16 }),
    textCol("make", "Make", true, 60, "Manufacturer, e.g. Toyota.", "Toyota"),
    textCol("model", "Model", true, 60, "Model, e.g. Land Cruiser.", "Land Cruiser"),
    positiveIntCol("year", "Year", false, "Optional model year.", "2021"),
    positiveIntCol("capacity", "Passenger Capacity", true, "Number of passengers, at least 1.", "7"),
    displayOrderCol(),
  ],
};

const DRIVERS_SHEET: ImportSheetDef = {
  id: "TRANSPORT_DRIVERS",
  name: "Drivers",
  masterName: "Transport Drivers",
  targetEntity: "Driver",
  description: "Drivers who operate transfers. A driver can optionally be linked to an existing staff member.",
  dependsOn: ["STAFF"],
  // Driver has no natural unique key except staffId; licenseNumber is the
  // import's duplicate key when present.
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["licenseNumber"] },
  permission: "transportation.drivers.manage",
  columns: [
    textCol("name", "Driver Name", true, 150, "The driver's full name.", "Peter Otieno", { width: 24 }),
    textCol("phone", "Phone", false, 40, "Optional.", "+254 722 000 000"),
    textCol("licenseNumber", "License Number", false, 60, "Recommended. Used to detect drivers already on record.", "DL-998877"),
    { key: "licenseExpiry", header: "License Expiry", type: "date", required: false, min: 1900, max: 2100, description: "Optional. Type the date as YYYY-MM-DD.", example: "2027-06-30", width: 16 },
    referenceCol("staffRef", "Staff Employee Number", false, { sheetId: "STAFF", entityLabel: "staff member", matchBy: "employee number" }, "Optional. Links this driver to a staff member by Employee Number. Must be an existing staff member (or, in the master workbook, a row on the Staff sheet) at this property or organization-wide.", "EMP-0042", 50),
    displayOrderCol(),
  ],
};

const TRANSFER_LOCATIONS_SHEET: ImportSheetDef = {
  id: "TRANSFER_LOCATIONS",
  name: "Transfer Locations",
  masterName: "Transfer Locations",
  targetEntity: "TransferLocation",
  description: "Pickup and drop-off points such as airports and the hotel entrance.",
  dependsOn: [],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["name"] },
  permission: "transportation.locations.manage",
  columns: [
    nameCol("Location Name", "The location name. Transfer services refer to a location by this exact name.", "Jomo Kenyatta International Airport"),
    { key: "type", header: "Type", type: "enum", required: false, options: enumOptions(TRANSFER_LOCATION_TYPE_LABELS), description: "Pick from the dropdown.", example: "Airport", blankMeans: "Other", width: 14 },
    textCol("address", "Address", false, 300, "Optional address or directions.", "Airport North Rd, Nairobi", { width: 32 }),
    displayOrderCol(),
  ],
};

const TRANSFER_CATEGORIES_SHEET = categorySheet(
  "TRANSFER_CATEGORIES",
  "Transfer Service Categories",
  "Transfer Service Categories",
  "TransferServiceCategory",
  "transportation.services.manage",
  "Category Name",
  "Groups of transfer services such as Airport Transfers, City Tours. Fill this in before Transfer Services.",
  "Airport Transfers",
);

const TRANSFER_SERVICES_SHEET: ImportSheetDef = {
  id: "TRANSFER_SERVICES",
  name: "Transfer Services",
  masterName: "Transfer Services",
  targetEntity: "TransferService",
  description: "Bookable transfer services. Each belongs to a category and may name pickup/drop-off locations.",
  dependsOn: ["TRANSFER_CATEGORIES", "TRANSFER_LOCATIONS"],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["categoryName", "name"] },
  permission: "transportation.services.manage",
  columns: [
    categoryRef("TRANSFER_CATEGORIES", "Category Name", "transfer service category", "Airport Transfers"),
    nameCol("Service Name", "The service name as guests see it.", "JKIA to Hotel"),
    priceCol("price", "Price (KSh)", "Price in Kenya Shillings. Greater than 0.", "4500.00"),
    referenceCol("pickupLocationName", "Pickup Location", false, { sheetId: "TRANSFER_LOCATIONS", entityLabel: "transfer location", matchBy: "exact location name" }, "Optional. Exact name from the Transfer Locations sheet or an existing location.", "Jomo Kenyatta International Airport"),
    referenceCol("dropoffLocationName", "Drop-off Location", false, { sheetId: "TRANSFER_LOCATIONS", entityLabel: "transfer location", matchBy: "exact location name" }, "Optional. Exact name from the Transfer Locations sheet or an existing location.", "Hotel Main Entrance"),
    positiveIntCol("estimatedDurationMinutes", "Estimated Duration (minutes)", false, "Optional whole number of minutes, at least 1.", "50"),
    positiveIntCol("capacity", "Capacity", false, "Optional maximum passengers, at least 1.", "6"),
    descriptionCol(),
    displayOrderCol(),
  ],
};

// ---------------------------------------------------------------------------
// 12. Laundry Services — LaundryServiceCategory, LaundryService
// (laundryServiceRoutes.ts, "laundryServices.services.manage"). The
// operational LaundryRequest/LaundryOrder systems are never targeted.
// ---------------------------------------------------------------------------
const LAUNDRY_CATEGORIES_SHEET = categorySheet(
  "LAUNDRY_CATEGORIES",
  "Service Categories",
  "Laundry Service Categories",
  "LaundryServiceCategory",
  "laundryServices.services.manage",
  "Category Name",
  "Laundry service groups such as Wash & Fold, Dry Cleaning. Fill this in before Services.",
  "Dry Cleaning",
);

const LAUNDRY_SERVICES_SHEET: ImportSheetDef = {
  id: "LAUNDRY_SERVICES",
  name: "Services",
  masterName: "Laundry Services",
  targetEntity: "LaundryService",
  description: "Laundry services guests can order, each with a price and turnaround time.",
  dependsOn: ["LAUNDRY_CATEGORIES"],
  duplicateStrategy: { kind: "SCOPED_NAME_MATCH", keyColumns: ["categoryName", "name"] },
  permission: "laundryServices.services.manage",
  columns: [
    categoryRef("LAUNDRY_CATEGORIES", "Category Name", "laundry service category", "Dry Cleaning"),
    nameCol("Service Name", "The service name as guests see it.", "Suit - Dry Clean"),
    priceCol("price", "Price (KSh)", "Price in Kenya Shillings. Greater than 0.", "900.00"),
    positiveIntCol("turnaroundHours", "Turnaround (hours)", true, "Whole number of hours, at least 1.", "24"),
    descriptionCol(),
    displayOrderCol(),
  ],
};

// ---------------------------------------------------------------------------
// 13. Inventory — InventoryItem catalogue fields only (inventoryRoutes.ts
// createSchema, "inventory_manage") and SupplierItem associations
// (supplierRoutes.ts supplierItemSchema, "suppliers"). Stock quantities are
// NEVER imported: currentQuantity only changes through InventoryMovement
// (recordMovement), and quantity-like headers are PROTECTED.
// InventoryItem @@unique([tenantId, propertyId, businessUnitId, name]) —
// a NULL businessUnitId does not collide in Postgres, so ungrouped items
// fall back to scoped-name matching.
// ---------------------------------------------------------------------------
const INVENTORY_ITEMS_SHEET: ImportSheetDef = {
  id: "INVENTORY_ITEMS",
  name: "Inventory Items",
  masterName: "Inventory Items",
  targetEntity: "InventoryItem",
  description: "Stock items this property tracks (catalogue details only). Opening stock quantities are NOT imported here — stock only changes through recorded stock movements in the app.",
  dependsOn: [],
  duplicateStrategy: { kind: "UNIQUE_CONSTRAINT", keyColumns: ["businessUnitId", "name"], constraint: "inventory_items(tenantId, propertyId, businessUnitId, name) — only when Business Unit is set" },
  permission: "inventory_manage",
  columns: [
    nameCol("Item Name", "The item name. Unique per business unit at this property. Supplier links refer to an item by this name (plus its business unit).", "Chicken Breast", 150),
    textCol("unit", "Unit", true, 30, "The base unit stock is counted in, e.g. kg, pieces, litres.", "kg", { width: 12 }),
    { key: "category", header: "Category", type: "enum", required: false, options: enumOptions(INVENTORY_CATEGORY_LABELS), description: "Pick from the dropdown.", example: "Food & Beverage", blankMeans: "Other", width: 20 },
    businessUnitCol("businessUnitId", "Business Unit", "Optional. The business unit that owns this stock. Leave blank for shared stock."),
    // route parLevel/reorderQuantity z.coerce.number().nonnegative(); Decimal(10,2)
    { key: "parLevel", header: "Par Level", type: "decimal", required: false, min: 0, max: DECIMAL_10_2_MAX, decimals: 2, description: "Optional minimum stock level, 0 or more.", example: "20", blankMeans: "0", width: 12 },
    { key: "reorderQuantity", header: "Reorder Quantity", type: "decimal", required: false, min: 0, max: DECIMAL_10_2_MAX, decimals: 2, description: "Optional quantity to reorder, 0 or more.", example: "50", width: 16 },
    textCol("purchaseUnit", "Purchase Unit", false, 30, "Optional unit you buy in, e.g. carton.", "carton"),
    // route unitsPerPurchase z.coerce.number().positive(); Decimal(10,2)
    { key: "unitsPerPurchase", header: "Units per Purchase Unit", type: "decimal", required: false, min: 0, minExclusive: true, max: DECIMAL_10_2_MAX, decimals: 2, description: "Optional. How many base units one purchase unit contains, greater than 0.", example: "10", width: 22 },
    { key: "trackBatches", header: "Track Batches", type: "boolean", required: false, description: "Yes to track batches and expiry dates. Blank means No.", example: "No", blankMeans: "No", width: 14 },
  ],
};

const SUPPLIER_LINKS_SHEET: ImportSheetDef = {
  id: "INVENTORY_SUPPLIER_LINKS",
  name: "Supplier Associations",
  masterName: "Inventory Supplier Associations",
  targetEntity: "SupplierItem",
  description: "Which suppliers carry which inventory items, at what price and lead time. The supplier must already exist (or be on the Suppliers sheet of the same master workbook).",
  dependsOn: ["INVENTORY_ITEMS", "SUPPLIERS"],
  duplicateStrategy: { kind: "UNIQUE_CONSTRAINT", keyColumns: ["itemName", "itemBusinessUnitId", "supplierName"], constraint: "supplier_items(supplierId, inventoryItemId)" },
  permission: "suppliers",
  columns: [
    referenceCol("itemName", "Item Name", true, { sheetId: "INVENTORY_ITEMS", entityLabel: "inventory item", matchBy: "exact item name + business unit" }, "Exact name from the Inventory Items sheet or an existing item at this property.", "Chicken Breast", 150),
    businessUnitCol("itemBusinessUnitId", "Item Business Unit", "The item's business unit, exactly as on the Inventory Items sheet. Leave blank for shared (ungrouped) items."),
    referenceCol("supplierName", "Supplier Name", true, { sheetId: "SUPPLIERS", entityLabel: "supplier", matchBy: "exact supplier name" }, "Exact name of an existing supplier (import Suppliers first), or a row on the Suppliers sheet of the master workbook.", "Fresh Farm Produce Ltd", 150),
    textCol("supplierSku", "Supplier SKU", false, 60, "Optional supplier's own product code.", "FF-CHK-01"),
    // route unitCost z.coerce.number().nonnegative(); SupplierItem.unitCost Decimal(10,2)
    { key: "unitCost", header: "Unit Cost (KSh)", type: "decimal", required: false, min: 0, max: DECIMAL_10_2_MAX, decimals: 2, description: "Optional price per base unit, 0 or more.", example: "780.00", width: 16 },
    nonNegativeIntCol("leadTimeDays", "Lead Time (days)", "Optional whole number of days, 0 or more.", "2"),
    { key: "isPreferred", header: "Preferred Supplier", type: "boolean", required: false, description: "Yes if this is the item's preferred supplier (at most one per item). Blank means No.", example: "Yes", blankMeans: "No", width: 18 },
  ],
};

// ---------------------------------------------------------------------------
// The 13 workbooks, in the master workbook's section order (shared master
// data first, so cross-workbook references always point backwards).
// ---------------------------------------------------------------------------
function workbook(
  def: Omit<ImportWorkbookDef, "availability" | "readiness" | "plannedWorksheets"> & { sheets: ImportSheetDef[]; readiness?: WorkbookReadiness },
): ImportWorkbookDef {
  return { ...def, availability: "AVAILABLE", readiness: { ...(def.readiness ?? NOT_EXECUTABLE_YET) }, plannedWorksheets: def.sheets.map((s) => s.name) };
}

export const IMPORT_WORKBOOKS: ImportWorkbookDef[] = [
  workbook({
    id: "SUPPLIERS",
    displayName: "Suppliers",
    description: "Organization-wide supplier list.",
    scope: "TENANT",
    businessUnitId: null,
    permissions: ["suppliers"],
    templateVersion: "SUPPLIERS-1",
    sheets: [SUPPLIERS_SHEET],
  }),
  workbook({
    id: "WORKFORCE",
    displayName: "Workforce & Organization",
    description: "Departments, positions, and staff records (never login access).",
    scope: "PROPERTY",
    businessUnitId: null,
    permissions: ["staff"],
    templateVersion: "WORKFORCE-1",
    sheets: [DEPARTMENTS_SHEET, POSITIONS_SHEET, STAFF_SHEET],
  }),
  workbook({
    id: "ACCOMMODATION",
    displayName: "Accommodation",
    description: "Room types and rooms for one property.",
    scope: "PROPERTY",
    businessUnitId: "accommodation",
    // accommodationPropertyRoutes.ts: POST /room-types requires "properties",
    // POST /rooms requires "accommodation.inventory.manage". The workbook
    // writes both, so it requires both (Import-II).
    permissions: ["properties", "accommodation.inventory.manage"],
    templateVersion: "ACCOMMODATION-1",
    sheets: [ROOM_TYPES_SHEET, ROOMS_SHEET],
    // The first workbook whose confirmed rows are actually created
    // (importExecutionService). Every other workbook stays validate-only.
    readiness: { dataEntry: true, validation: true, execution: true },
  }),
  workbook({
    id: "RESTAURANT",
    displayName: "Restaurant",
    description: "Menu categories and menu items.",
    scope: "PROPERTY",
    businessUnitId: "restaurant",
    permissions: ["restaurant.menu.manage"],
    templateVersion: "RESTAURANT-1",
    sheets: [RESTAURANT_CATEGORIES_SHEET, RESTAURANT_ITEMS_SHEET],
  }),
  workbook({
    id: "BAR",
    displayName: "Bar & Lounge",
    description: "Drink categories and drinks.",
    scope: "PROPERTY",
    businessUnitId: "bar",
    permissions: ["bar.drinks.manage"],
    templateVersion: "BAR-1",
    sheets: [BAR_CATEGORIES_SHEET, BAR_DRINKS_SHEET],
  }),
  workbook({
    id: "COFFEE_SHOP",
    displayName: "Coffee Shop",
    description: "Menu categories and menu items.",
    scope: "PROPERTY",
    businessUnitId: "coffee_shop",
    permissions: ["coffeeShop.menu.manage"],
    templateVersion: "COFFEE_SHOP-1",
    sheets: [COFFEE_CATEGORIES_SHEET, COFFEE_ITEMS_SHEET],
  }),
  workbook({
    id: "SPA",
    displayName: "Spa & Wellness",
    description: "Treatment categories and treatments.",
    scope: "PROPERTY",
    businessUnitId: "spa",
    permissions: ["spa.treatments.manage"],
    templateVersion: "SPA-1",
    sheets: [SPA_CATEGORIES_SHEET, SPA_TREATMENTS_SHEET],
  }),
  workbook({
    id: "GYM",
    displayName: "Gym & Fitness",
    description: "Membership plans and equipment.",
    scope: "PROPERTY",
    businessUnitId: "gym",
    permissions: ["gym.plans.manage", "gym.equipment.manage"],
    templateVersion: "GYM-1",
    sheets: [GYM_PLANS_SHEET, GYM_EQUIPMENT_SHEET],
  }),
  workbook({
    id: "CONFERENCE",
    displayName: "Conference & Events",
    description: "Venues.",
    scope: "PROPERTY",
    businessUnitId: "conference_events",
    permissions: ["conferenceEvents.venues.manage"],
    templateVersion: "CONFERENCE-1",
    sheets: [CONFERENCE_VENUES_SHEET],
  }),
  workbook({
    id: "POOL",
    displayName: "Pool & Recreation",
    description: "Activity categories and activities.",
    scope: "PROPERTY",
    businessUnitId: "pool_recreation",
    permissions: ["poolRecreation.activities.manage"],
    templateVersion: "POOL-1",
    sheets: [POOL_CATEGORIES_SHEET, POOL_ACTIVITIES_SHEET],
  }),
  workbook({
    id: "TRANSPORTATION",
    displayName: "Transportation",
    description: "Vehicles, drivers, locations, service categories, and transfer services.",
    scope: "PROPERTY",
    businessUnitId: "transportation",
    permissions: ["transportation.vehicles.manage", "transportation.drivers.manage", "transportation.locations.manage", "transportation.services.manage"],
    templateVersion: "TRANSPORTATION-1",
    sheets: [VEHICLES_SHEET, DRIVERS_SHEET, TRANSFER_LOCATIONS_SHEET, TRANSFER_CATEGORIES_SHEET, TRANSFER_SERVICES_SHEET],
  }),
  workbook({
    id: "LAUNDRY",
    displayName: "Laundry Services",
    description: "Service categories and services.",
    scope: "PROPERTY",
    businessUnitId: "laundry_services",
    permissions: ["laundryServices.services.manage"],
    templateVersion: "LAUNDRY-1",
    sheets: [LAUNDRY_CATEGORIES_SHEET, LAUNDRY_SERVICES_SHEET],
  }),
  workbook({
    id: "INVENTORY",
    displayName: "Inventory",
    description: "Inventory catalogue items and supplier associations (never stock quantities).",
    scope: "PROPERTY",
    businessUnitId: null,
    // Items: POST /inventory-items requirePermission("inventory_manage").
    // Supplier associations: POST /supplier-items requirePermission("suppliers").
    permissions: ["inventory_manage", "suppliers"],
    templateVersion: "INVENTORY-1",
    sheets: [INVENTORY_ITEMS_SHEET, SUPPLIER_LINKS_SHEET],
  }),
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

// Every sheet across every workbook, with its owning workbook — sheet ids
// are globally unique (a test pins this), so cross-workbook references can
// name a sheet by id alone.
export function allSheets(): { workbook: AvailableWorkbookDef; sheet: ImportSheetDef }[] {
  return IMPORT_WORKBOOKS.filter(isAvailableWorkbook).flatMap((workbook) => workbook.sheets.map((sheet) => ({ workbook, sheet })));
}

export function findSheet(sheetId: string): { workbook: AvailableWorkbookDef; sheet: ImportSheetDef } | undefined {
  return allSheets().find((s) => s.sheet.id === sheetId);
}
