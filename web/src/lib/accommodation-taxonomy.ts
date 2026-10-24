import type {
  AccommodationOperatingModel,
  AccommodationUnitKind,
  OccupancyKind,
  SetupStep,
  SetupStepKey,
  SetupStepStatus,
} from "@/lib/api/types";

// P2 Accommodation Setup (UI-0) — the plain-language vocabulary of the
// accommodation screens, as pure data and pure functions (no React, no
// fetch) so every rule is unit-tested (tests/accommodation/taxonomy.test.ts).
// Operators never see enum names ("RESIDENTIAL_RENTAL", "DEFAULTED"); they
// see these labels. Icons live with the components (ModelChip.tsx).

// ---------------------------------------------------------------- models

// Same order and labels as the server catalogue (accommodationModels.ts
// MODEL_CATALOG). The server's `catalog[]` is preferred wherever it is
// loaded; these are the fallback and the source for compact chips.
export const MODEL_ORDER: readonly AccommodationOperatingModel[] = [
  "HOTEL_LODGE",
  "SHORT_STAY_RENTAL",
  "SERVICED_APARTMENT",
  "EXTENDED_STAY",
  "RESIDENTIAL_RENTAL",
];

export const MODEL_LABEL: Record<AccommodationOperatingModel, string> = {
  HOTEL_LODGE: "Hotel / Lodge",
  SHORT_STAY_RENTAL: "Short-Stay Rental",
  SERVICED_APARTMENT: "Serviced Apartment",
  EXTENDED_STAY: "Extended Stay",
  RESIDENTIAL_RENTAL: "Residential Rental",
};

// Whether day-to-day operations (arrival, stay, billing, departure) are built for a model TODAY.
// This mirrors MODEL_OPERATIONS in backend/src/modules/accommodation/modelReadiness.ts, which is the
// source of truth; tests/accommodation/model-readiness.test.ts fails if the two disagree. It only
// decides the "Coming soon" wording in the model picker; a branch's real stage always comes from the
// server (GET /accommodation/model-readiness).
export const MODEL_OPERATIONS_AVAILABLE: Record<AccommodationOperatingModel, boolean> = {
  HOTEL_LODGE: true,
  SHORT_STAY_RENTAL: false,
  SERVICED_APARTMENT: false,
  EXTENDED_STAY: false,
  RESIDENTIAL_RENTAL: false,
};

// Short form for chips in dense rows (unit lists, review summary).
export const MODEL_SHORT_LABEL: Record<AccommodationOperatingModel, string> = {
  HOTEL_LODGE: "Hotel / Lodge",
  SHORT_STAY_RENTAL: "Short-Stay",
  SERVICED_APARTMENT: "Serviced",
  EXTENDED_STAY: "Extended Stay",
  RESIDENTIAL_RENTAL: "Residential",
};

export function sortModels(
  models: readonly AccommodationOperatingModel[],
): AccommodationOperatingModel[] {
  return [...new Set(models)].sort((a, b) => MODEL_ORDER.indexOf(a) - MODEL_ORDER.indexOf(b));
}

export const MODEL_SOURCE_LABEL: Record<"PROPERTY" | "TENANT_DEFAULT" | "LEGACY_DEFAULT", string> =
  {
    PROPERTY: "Set for this branch",
    TENANT_DEFAULT: "Using your business default",
    LEGACY_DEFAULT: "Default: Hotel / Lodge",
  };

// UX-02 (D-13): the unit workspace is called "Rooms" when the branch runs
// exactly Hotel / Lodge, otherwise "Rooms & Units".
export function unitWorkspaceLabel(
  activeModels: readonly AccommodationOperatingModel[],
): "Rooms" | "Rooms & Units" {
  const set = new Set(activeModels);
  return set.size === 1 && set.has("HOTEL_LODGE") ? "Rooms" : "Rooms & Units";
}

// UX-4 — the menu word for the unit list: "Rooms" for a hotel, "Apartments" when every model on is
// apartment-style (short-stay, serviced, extended), otherwise "Units". Falls back to "Rooms" until the models are known, the
// word every existing hotel already sees.
export function unitsNavLabel(activeModels: ReadonlySet<string> | readonly string[] | null | undefined): "Rooms" | "Apartments" | "Units" {
  const set = new Set(activeModels ?? []);
  if (set.size === 0 || (set.size === 1 && set.has("HOTEL_LODGE"))) return "Rooms";
  const apartmentStyle = ["SHORT_STAY_RENTAL", "SERVICED_APARTMENT", "EXTENDED_STAY"];
  if ([...set].every((m) => apartmentStyle.includes(m))) return "Apartments";
  return "Units";
}

// ---------------------------------------------------------------- units

export const UNIT_KIND_LABEL: Record<AccommodationUnitKind, string> = {
  ROOM: "Room",
  SUITE: "Suite",
  STUDIO: "Studio",
  APARTMENT: "Apartment",
  HOUSE: "House",
  VILLA: "Villa",
  CABIN: "Cabin",
  TENT: "Tent",
  DORM_ROOM: "Dorm room",
  BED: "Bed",
};

export const UNIT_KIND_PLURAL: Record<AccommodationUnitKind, string> = {
  ROOM: "Rooms",
  SUITE: "Suites",
  STUDIO: "Studios",
  APARTMENT: "Apartments",
  HOUSE: "Houses",
  VILLA: "Villas",
  CABIN: "Cabins",
  TENT: "Tents",
  DORM_ROOM: "Dorm rooms",
  BED: "Beds",
};

export type Furnishing = "FURNISHED" | "SEMI_FURNISHED" | "UNFURNISHED";

export const FURNISHING_LABEL: Record<Furnishing, string> = {
  FURNISHED: "Furnished",
  SEMI_FURNISHED: "Semi-furnished",
  UNFURNISHED: "Unfurnished",
};

// Hotel-style kinds: sold as Hotel / Lodge by default (Doc C step 5).
const HOTEL_KINDS: ReadonlySet<AccommodationUnitKind> = new Set([
  "ROOM",
  "SUITE",
  "DORM_ROOM",
  "BED",
]);

// Doc C step 5 default offerings for a NEW unit, always intersected with
// the branch's active models (the server refuses inactive ones with
// MODEL_NOT_ACTIVE). Hotel kinds -> Hotel / Lodge; furnished/semi-furnished
// apartment-like units -> Short-Stay + Serviced + Extended; unfurnished ->
// Residential. Used by the unit form (UI-3); may return [] (the user then
// picks explicitly).
export function defaultOfferings(
  kind: AccommodationUnitKind,
  furnishing: Furnishing | null | undefined,
  activeModels: readonly AccommodationOperatingModel[],
): AccommodationOperatingModel[] {
  const active = new Set(activeModels);
  let wanted: AccommodationOperatingModel[];
  if (HOTEL_KINDS.has(kind)) wanted = ["HOTEL_LODGE"];
  else if (furnishing === "UNFURNISHED") wanted = ["RESIDENTIAL_RENTAL"];
  else wanted = ["SHORT_STAY_RENTAL", "SERVICED_APARTMENT", "EXTENDED_STAY"];
  return sortModels(wanted.filter((m) => active.has(m)));
}

// ---------------------------------------------------------------- occupancy

export const OCCUPANCY_KIND_LABEL: Record<OccupancyKind, string> = {
  RESERVATION_STAY: "Stay",
  HOLD: "Hold",
  MAINTENANCE_BLOCK: "Maintenance",
  OWNER_BLOCK: "Owner / closed",
  TENANCY: "Tenancy",
};

export function occupancyKindLabel(kind: string): string {
  return OCCUPANCY_KIND_LABEL[kind as OccupancyKind] ?? kind.toLowerCase().replace(/_/g, " ");
}

// "2026-11-12" -> "12 Nov 2026" (calendar dates, never shifted by timezone).
export function formatStayDate(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

// ---------------------------------------------------------------- setup steps

export type StepTone = "done" | "default" | "todo" | "optional" | "pending";

export interface StepStatusPresentation {
  label: string;
  tone: StepTone;
  // Counts toward the Brass Thread and "N of M ready" (server rule: every
  // status except TODO is ready — setupStatusService `ready`).
  ready: boolean;
}

export const STEP_STATUS: Record<SetupStepStatus, StepStatusPresentation> = {
  DONE: { label: "Done", tone: "done", ready: true },
  DEFAULTED: { label: "Using default", tone: "default", ready: true },
  TODO: { label: "To do", tone: "todo", ready: false },
  OPTIONAL: { label: "Optional", tone: "optional", ready: true },
  BASE_PRICE_ONLY: { label: "Base prices only", tone: "pending", ready: true },
  NOT_AVAILABLE_YET: { label: "Coming in a later update", tone: "pending", ready: true },
};

export function stepStatus(status: SetupStepStatus): StepStatusPresentation {
  return STEP_STATUS[status] ?? { label: status, tone: "todo", ready: false };
}

// The Brass Thread's filled share: ready server steps / all server steps.
// Mirrors setupStatusService's own `ready` rule (everything not TODO), so
// the thread is full exactly when the server's review step is DONE.
export function threadFraction(steps: readonly Pick<SetupStep, "status">[]): number {
  if (steps.length === 0) return 0;
  const ready = steps.filter((s) => s.status !== "TODO").length;
  return ready / steps.length;
}

export function readyCount(steps: readonly Pick<SetupStep, "status">[]): number {
  return steps.filter((s) => s.status !== "TODO").length;
}

// The nine checklist rows. The server returns eight steps (it merges
// "location structure" into "properties & buildings"); row 2 is a
// read-only guidance row, shown complete whenever the server's
// location_structure step is DONE or OPTIONAL — no other client-side
// readiness is invented (design plan §5, S-2).
export type ChecklistRowId =
  | "operating_models"
  | "location_guide"
  | "location_structure"
  | "units"
  | "offerings"
  | "rates"
  | "operational_services"
  | "staff"
  | "review";

export interface ChecklistRow {
  id: ChecklistRowId;
  number: number;
  title: string;
  description: string;
  status: SetupStepStatus;
  // The server step this row reflects (undefined for the derived row 2).
  serverKey?: SetupStepKey;
}

const ROW_COPY: Record<ChecklistRowId, { title: string; description: string }> = {
  operating_models: {
    title: "Operating models",
    description:
      "How you run this branch: hotel rooms, short stays, serviced or extended stays, rentals.",
  },
  location_guide: {
    title: "Location structure",
    description: "Branch or building? How your places are organised.",
  },
  location_structure: {
    title: "Properties & buildings",
    description: "Optional blocks or addresses inside this branch.",
  },
  units: { title: "Rooms, apartments & homes", description: "Every unit you let, listed once." },
  offerings: { title: "Unit offerings", description: "What each unit may be sold as." },
  rates: { title: "Rates & rental terms", description: "What guests and residents pay." },
  operational_services: {
    title: "Operational services",
    description: "Cleaning schedules, turnovers and self check-in.",
  },
  staff: {
    title: "Staff & permissions",
    description: "The people who run this branch and what they may do.",
  },
  review: {
    title: "Review",
    description: "A summary of this branch's setup and anything left to do.",
  },
};

const ROW_ORDER: { id: ChecklistRowId; serverKey?: SetupStepKey }[] = [
  { id: "operating_models", serverKey: "operating_models" },
  { id: "location_guide" },
  { id: "location_structure", serverKey: "location_structure" },
  { id: "units", serverKey: "units" },
  { id: "offerings", serverKey: "offerings" },
  { id: "rates", serverKey: "rates" },
  { id: "operational_services", serverKey: "operational_services" },
  { id: "staff", serverKey: "staff" },
  { id: "review", serverKey: "review" },
];

export function checklistRows(steps: readonly SetupStep[]): ChecklistRow[] {
  const byKey = new Map(steps.map((s) => [s.key, s.status]));
  const structure = byKey.get("location_structure");
  return ROW_ORDER.map((row, index) => {
    const status: SetupStepStatus = row.serverKey
      ? (byKey.get(row.serverKey) ?? "TODO")
      : structure === "DONE" || structure === "OPTIONAL"
        ? "DONE"
        : "TODO";
    return { id: row.id, number: index + 1, serverKey: row.serverKey, status, ...ROW_COPY[row.id] };
  });
}

// "N steps to do" in the Review panel: the server's TODO steps other than
// review itself (review is TODO exactly while any of them is).
export function stepsToDo(steps: readonly SetupStep[]): number {
  return steps.filter((s) => s.key !== "review" && s.status === "TODO").length;
}

// ---------------------------------------------------------------- location guide

export type LocationStructure = "ONE_SITE" | "SEVERAL_BUILDINGS_ONE_TEAM" | "SEPARATE_LOCATIONS";

export const LOCATION_STRUCTURES: readonly LocationStructure[] = [
  "ONE_SITE",
  "SEVERAL_BUILDINGS_ONE_TEAM",
  "SEPARATE_LOCATIONS",
];

// The highlighted recommendation only (never persisted): an explicit
// ?structure= wins; otherwise >1 branch -> separate locations; >=2 active
// buildings -> several buildings; else one site.
export function recommendedStructure(input: {
  explicit?: string | null;
  branchCount: number;
  activeBuildings: number;
}): LocationStructure {
  if (input.explicit && (LOCATION_STRUCTURES as readonly string[]).includes(input.explicit))
    return input.explicit as LocationStructure;
  if (input.branchCount > 1) return "SEPARATE_LOCATIONS";
  if (input.activeBuildings >= 2) return "SEVERAL_BUILDINGS_ONE_TEAM";
  return "ONE_SITE";
}

// ---------------------------------------------------------------- model change diff

export interface ModelChange {
  added: AccommodationOperatingModel[];
  removed: AccommodationOperatingModel[];
  changed: boolean;
}

export function diffModels(
  current: readonly AccommodationOperatingModel[],
  next: readonly AccommodationOperatingModel[],
): ModelChange {
  const cur = new Set(current);
  const nxt = new Set(next);
  const added = sortModels([...nxt].filter((m) => !cur.has(m)));
  const removed = sortModels([...cur].filter((m) => !nxt.has(m)));
  return { added, removed, changed: added.length > 0 || removed.length > 0 };
}
