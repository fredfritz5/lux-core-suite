import { withTenant } from "../../shared/db/tenantContext.js";
import { truncate, type IssueDraft, type NormalizedValue, type ParsedRow } from "./importParser.js";
import type { AvailableWorkbookDef } from "./importRegistry.js";

// Import-I stages 3 (relationship) and 4 (business) for the Accommodation
// workbook. READ-ONLY: every query below is a findMany inside
// withTenant(tenantId, …) and additionally filtered by the job's bound
// propertyId — a row from another tenant is invisible to RLS, and a row
// from another property is never selected, so a cross-scope record can
// never be "found then rejected"; it simply isn't there (approval spec §6).
//
// Reference rules (approval spec §6, brief Part H §15):
//  - Room Types are referenced by exact name within the selected property.
//    RoomType has no unique constraint on name, so two matches — in the
//    database or in the workbook — is an AMBIGUOUS_REFERENCE error, never
//    "pick the first".
//  - A Room Type created earlier in the same workbook is a valid parent
//    (workbook-local reference by its typed name, never by an id).
//  - Room labels are unique per property (real DB constraint): an existing
//    label is a definite duplicate and would be skipped (create-only).

export type RowOutcome = "WOULD_CREATE" | "DUPLICATE_SKIP" | "INVALID" | "AMBIGUOUS_REFERENCE" | "MISSING_DEPENDENCY";

export const ROW_OUTCOMES: RowOutcome[] = ["WOULD_CREATE", "DUPLICATE_SKIP", "INVALID", "AMBIGUOUS_REFERENCE", "MISSING_DEPENDENCY"];

export interface PreviewRow {
  rowNumber: number;
  outcome: RowOutcome;
  values: Record<string, NormalizedValue>;
  // Human-readable explanation of where a reference resolved, e.g.
  // "Room Types row 3 (new)" or "existing room type". Never an internal id.
  resolution?: string;
}

export interface PreviewSheet {
  sheetId: string;
  sheetName: string;
  rows: PreviewRow[];
  counts: Record<RowOutcome, number>;
}

export interface ValidationOutcome {
  issues: IssueDraft[];
  sheets: PreviewSheet[];
}

function emptyCounts(): Record<RowOutcome, number> {
  return { WOULD_CREATE: 0, DUPLICATE_SKIP: 0, INVALID: 0, AMBIGUOUS_REFERENCE: 0, MISSING_DEPENDENCY: 0 };
}

// Outcome precedence when a row has several problems: the most severe wins.
const PRECEDENCE: RowOutcome[] = ["INVALID", "AMBIGUOUS_REFERENCE", "MISSING_DEPENDENCY", "DUPLICATE_SKIP", "WOULD_CREATE"];
function worst(a: RowOutcome, b: RowOutcome): RowOutcome {
  return PRECEDENCE.indexOf(a) <= PRECEDENCE.indexOf(b) ? a : b;
}

function describeExistingRoomType(rt: { category: string; basePrice: unknown; createdAt: Date }): string {
  return `${rt.category.toLowerCase()} at KSh ${String(rt.basePrice)}, created ${rt.createdAt.toISOString().slice(0, 10)}`;
}

type RoomTypeResolution =
  | { kind: "WORKBOOK"; rowNumber: number }
  | { kind: "EXISTING" }
  | { kind: "AMBIGUOUS"; message: string }
  | { kind: "MISSING"; message: string };

export async function validateAccommodation(
  tenantId: string,
  propertyId: string,
  workbookDef: AvailableWorkbookDef,
  rowsBySheet: Record<string, ParsedRow[]>,
): Promise<ValidationOutcome> {
  const issues: IssueDraft[] = [];
  const roomTypeSheet = workbookDef.sheets.find((s) => s.id === "ROOM_TYPES")!;
  const roomSheet = workbookDef.sheets.find((s) => s.id === "ROOMS")!;
  const roomTypeRows = rowsBySheet.ROOM_TYPES ?? [];
  const roomRows = rowsBySheet.ROOMS ?? [];

  const fileLabels = [...new Set(roomRows.map((r) => r.values.label).filter((v): v is string => typeof v === "string"))];

  const { existingRoomTypes, existingRooms } = await withTenant(tenantId, async (tx) => {
    const existingRoomTypes = await tx.roomType.findMany({
      where: { propertyId },
      select: { name: true, category: true, basePrice: true, createdAt: true },
    });
    const existingRooms =
      fileLabels.length === 0
        ? []
        : await tx.room.findMany({
            where: { propertyId, label: { in: fileLabels } },
            select: { label: true, roomType: { select: { name: true } } },
          });
    return { existingRoomTypes, existingRooms };
  });

  const existingTypesByName = new Map<string, typeof existingRoomTypes>();
  for (const rt of existingRoomTypes) {
    const list = existingTypesByName.get(rt.name) ?? [];
    list.push(rt);
    existingTypesByName.set(rt.name, list);
  }
  const existingTypeNamesLower = new Map<string, string>();
  for (const rt of existingRoomTypes) existingTypeNamesLower.set(rt.name.toLowerCase(), rt.name);
  const existingRoomByLabel = new Map(existingRooms.map((r) => [r.label, r]));

  const push = (sheetName: string, rowNumber: number, columnName: string | null, severity: "ERROR" | "WARNING", code: string, message: string) =>
    issues.push({ sheetName, rowNumber, columnName, cellRef: null, severity, code, message });

  // ---------------------------------------------------------------- Room Types
  const typeRowsByName = new Map<string, ParsedRow[]>();
  for (const row of roomTypeRows) {
    const name = row.values.name;
    if (typeof name !== "string") continue;
    const list = typeRowsByName.get(name) ?? [];
    list.push(row);
    typeRowsByName.set(name, list);
  }

  const roomTypePreview: PreviewRow[] = [];
  const typeOutcomeByRow = new Map<number, RowOutcome>();
  for (const row of roomTypeRows) {
    let outcome: RowOutcome = row.hasFieldErrors ? "INVALID" : "WOULD_CREATE";
    const name = row.values.name;
    if (typeof name === "string") {
      const sameName = typeRowsByName.get(name) ?? [];
      if (sameName.length > 1) {
        const others = sameName.filter((r) => r !== row).map((r) => r.rowNumber);
        push(
          roomTypeSheet.name,
          row.rowNumber,
          "Room Type Name",
          "ERROR",
          "DUPLICATE_IN_WORKBOOK",
          `Room type "${truncate(name)}" also appears on row${others.length > 1 ? "s" : ""} ${others.join(", ")}. Each room type name must appear once.`,
        );
        outcome = worst(outcome, "INVALID");
      }
      const existing = existingTypesByName.get(name) ?? [];
      if (existing.length === 1) {
        push(
          roomTypeSheet.name,
          row.rowNumber,
          "Room Type Name",
          "WARNING",
          "ALREADY_EXISTS",
          `A room type named "${truncate(name)}" already exists at this property. This row would be skipped; the existing room type is never changed.`,
        );
        outcome = worst(outcome, "DUPLICATE_SKIP");
      } else if (existing.length > 1) {
        push(
          roomTypeSheet.name,
          row.rowNumber,
          "Room Type Name",
          "WARNING",
          "ALREADY_EXISTS_AMBIGUOUS",
          `${existing.length} room types named "${truncate(name)}" already exist at this property (${existing.map(describeExistingRoomType).join("; ")}). This row would be skipped, and rooms cannot refer to this name until the duplicates are renamed.`,
        );
        outcome = worst(outcome, "DUPLICATE_SKIP");
      } else {
        const similar = existingTypeNamesLower.get(name.toLowerCase());
        if (similar) {
          push(
            roomTypeSheet.name,
            row.rowNumber,
            "Room Type Name",
            "WARNING",
            "SIMILAR_EXISTING_NAME",
            `An existing room type is named "${truncate(similar)}" (different capitalization). This row would create a separate room type.`,
          );
        }
      }
    }
    typeOutcomeByRow.set(row.rowNumber, outcome);
    roomTypePreview.push({ rowNumber: row.rowNumber, outcome, values: row.values });
  }

  function resolveRoomType(name: string): RoomTypeResolution {
    const inFile = typeRowsByName.get(name) ?? [];
    const existing = existingTypesByName.get(name) ?? [];
    if (inFile.length > 1) {
      return {
        kind: "AMBIGUOUS",
        message: `Room type "${truncate(name)}" is ambiguous: it appears on Room Types rows ${inFile.map((r) => r.rowNumber).join(", ")}.`,
      };
    }
    if (existing.length > 1) {
      return {
        kind: "AMBIGUOUS",
        message: `Room type "${truncate(name)}" is ambiguous: ${existing.length} existing room types at this property share that name (${existing.map(describeExistingRoomType).join("; ")}). Rename one of them first.`,
      };
    }
    if (existing.length === 1) return { kind: "EXISTING" };
    if (inFile.length === 1) {
      const parent = inFile[0];
      if (typeOutcomeByRow.get(parent.rowNumber) !== "WOULD_CREATE") {
        return {
          kind: "MISSING",
          message: `Room type "${truncate(name)}" on Room Types row ${parent.rowNumber} has errors and would not be created. Fix that row first.`,
        };
      }
      return { kind: "WORKBOOK", rowNumber: parent.rowNumber };
    }
    const similar = existingTypeNamesLower.get(name.toLowerCase()) ?? [...typeRowsByName.keys()].find((n) => n.toLowerCase() === name.toLowerCase());
    return {
      kind: "MISSING",
      message: `Room type "${truncate(name)}" was not found on the Room Types sheet or at this property. Add it to Room Types first${similar ? ` (did you mean "${truncate(similar)}"? Names must match exactly)` : ""}.`,
    };
  }

  // --------------------------------------------------------------------- Rooms
  const roomRowsByLabel = new Map<string, ParsedRow[]>();
  for (const row of roomRows) {
    const label = row.values.label;
    if (typeof label !== "string") continue;
    const list = roomRowsByLabel.get(label) ?? [];
    list.push(row);
    roomRowsByLabel.set(label, list);
  }

  const referencedTypeNames = new Set<string>();
  const roomPreview: PreviewRow[] = [];
  for (const row of roomRows) {
    let outcome: RowOutcome = row.hasFieldErrors ? "INVALID" : "WOULD_CREATE";
    let resolution: string | undefined;
    const label = row.values.label;
    const typeName = row.values.roomTypeName;

    if (typeof label === "string") {
      const sameLabel = roomRowsByLabel.get(label) ?? [];
      if (sameLabel.length > 1) {
        const others = sameLabel.filter((r) => r !== row).map((r) => r.rowNumber);
        push(
          roomSheet.name,
          row.rowNumber,
          "Room Label",
          "ERROR",
          "DUPLICATE_IN_WORKBOOK",
          `Room label "${truncate(label)}" also appears on row${others.length > 1 ? "s" : ""} ${others.join(", ")}. Room labels must be unique at a property.`,
        );
        outcome = worst(outcome, "INVALID");
      }
    }

    if (typeof typeName === "string") {
      referencedTypeNames.add(typeName);
      const resolved = resolveRoomType(typeName);
      if (resolved.kind === "AMBIGUOUS") {
        push(roomSheet.name, row.rowNumber, "Room Type Name", "ERROR", "AMBIGUOUS_REFERENCE", resolved.message);
        outcome = worst(outcome, "AMBIGUOUS_REFERENCE");
      } else if (resolved.kind === "MISSING") {
        push(roomSheet.name, row.rowNumber, "Room Type Name", "ERROR", "MISSING_DEPENDENCY", resolved.message);
        outcome = worst(outcome, "MISSING_DEPENDENCY");
      } else if (resolved.kind === "WORKBOOK") {
        resolution = `New room type from Room Types row ${resolved.rowNumber}`;
      } else {
        resolution = "Existing room type at this property";
      }
    }

    if (typeof label === "string") {
      const existingRoom = existingRoomByLabel.get(label);
      if (existingRoom) {
        const typeNote =
          typeof typeName === "string" && existingRoom.roomType.name !== typeName
            ? ` It currently has room type "${truncate(existingRoom.roomType.name)}"; the file's "${truncate(typeName)}" would not be applied.`
            : "";
        push(
          roomSheet.name,
          row.rowNumber,
          "Room Label",
          "WARNING",
          "ALREADY_EXISTS",
          `Room "${truncate(label)}" already exists at this property and would be skipped (existing rooms are never changed by import).${typeNote}`,
        );
        outcome = worst(outcome, "DUPLICATE_SKIP");
      }
    }

    roomPreview.push({ rowNumber: row.rowNumber, outcome, values: row.values, resolution });
  }

  // ------------------------------------------------------------ Business stage
  // A room type that would be created but that no room in this file refers
  // to is not an error (rooms can be added later), but it is worth saying:
  // a room type with no rooms can't actually be booked.
  for (const preview of roomTypePreview) {
    const name = preview.values.name;
    if (preview.outcome === "WOULD_CREATE" && typeof name === "string" && !referencedTypeNames.has(name)) {
      push(
        roomTypeSheet.name,
        preview.rowNumber,
        "Room Type Name",
        "WARNING",
        "NO_ROOMS_FOR_ROOM_TYPE",
        `Room type "${truncate(name)}" has no rooms listed on the Rooms sheet. Guests cannot book it until rooms are added.`,
      );
    }
  }

  const sheets: PreviewSheet[] = [
    { sheetId: roomTypeSheet.id, sheetName: roomTypeSheet.name, rows: roomTypePreview, counts: countOutcomes(roomTypePreview) },
    { sheetId: roomSheet.id, sheetName: roomSheet.name, rows: roomPreview, counts: countOutcomes(roomPreview) },
  ];
  return { issues, sheets };
}

function countOutcomes(rows: PreviewRow[]): Record<RowOutcome, number> {
  const counts = emptyCounts();
  for (const r of rows) counts[r.outcome] += 1;
  return counts;
}
