import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { truncate, type IssueDraft, type NormalizedValue, type ParsedRow, type SheetBinding } from "./importParser.js";

// Stages 3 (relationship) and 4 (business) for every workbook — the
// generalization of Import-I's Accommodation validator. One algorithm,
// driven by a per-sheet "domain" description (importDomains.ts), so every
// one of the 28 worksheets — and every section of the master onboarding
// workbook — resolves references and detects duplicates the same way.
//
// READ-ONLY: every database access is a findMany inside
// withTenant(tenantId, …) and additionally filtered by the job's bound
// property (or explicitly tenant-wide for organization-level entities). A
// row from another tenant is invisible to RLS; a row from another
// property is never selected — a cross-scope record can never be "found
// then rejected", it simply isn't there (approval spec §6).
//
// Reference rules (approval spec §6):
//  - exact match on the target's reference key, tier by tier (e.g. a
//    department code first, then its exact name);
//  - a parent created earlier in the same workbook (or, for the master
//    workbook, on an earlier section's sheet) resolves via the typed text,
//    never an internal id — only if that parent row would be created;
//  - one existing scoped record resolves; two or more (in the database or
//    in the file) is AMBIGUOUS_REFERENCE, never "pick the first";
//  - nothing matches: MISSING_DEPENDENCY, with a case-insensitive "did you
//    mean" hint (an exact match is still required);
//  - self-references (position reports-to, staff manager) are resolved
//    within the sheet with cycle detection.

export type RowOutcome = "WOULD_CREATE" | "DUPLICATE_SKIP" | "INVALID" | "AMBIGUOUS_REFERENCE" | "MISSING_DEPENDENCY";

export const ROW_OUTCOMES: RowOutcome[] = ["WOULD_CREATE", "DUPLICATE_SKIP", "INVALID", "AMBIGUOUS_REFERENCE", "MISSING_DEPENDENCY"];

export interface PreviewRow {
  rowNumber: number;
  outcome: RowOutcome;
  values: Record<string, NormalizedValue>;
  // Human-readable explanation of where references resolved, e.g.
  // "New room type from Room Types row 3". Never an internal id.
  resolution?: string;
}

export interface PreviewSheet {
  sheetId: string;
  sheetName: string;
  // Milestone A additions (absent on Import-I payloads): which workbook
  // type the sheet belongs to (differs per section in a master job) and
  // the column labels, so the preview UI never hardcodes template headers.
  workbookType?: string;
  columns?: { key: string; header: string }[];
  rows: PreviewRow[];
  counts: Record<RowOutcome, number>;
}

export interface ValidationOutcome {
  issues: IssueDraft[];
  sheets: PreviewSheet[];
}

export interface ValidationContext {
  tenantId: string;
  // The property bound to the job by the authenticated request (null only
  // for a tenant-wide workbook such as Suppliers). Never read from a file.
  propertyId: string | null;
  // Whether the actor may create organization-wide (null-property)
  // records — the same distinction departmentService/positionService/
  // createStaff enforce (getUserBranchScope().kind === "UNRESTRICTED").
  actorUnrestricted: boolean;
}

// An existing database record, reduced to what matching needs. `attrs`
// may carry internal values for rule checks; it is never persisted or
// returned to the client.
export interface ExistingRecord {
  key: string | null;
  refKeys: (string | null)[];
  description: string;
  attrs?: Record<string, unknown>;
}

export interface ExistingOnlyTarget {
  // Records that no worksheet creates (e.g. kitchen stations) — resolved
  // against the database only.
  load(tx: Prisma.TransactionClient, ctx: ValidationContext): Promise<ExistingRecord[]>;
  entityLabel: string;
  entityLabelPlural: string;
  scopePhrase: string;
  keyLabel: string; // "name"
  createHint: string; // "Create it in the app first"
}

export interface ReferenceSpec {
  id: string;
  columnName: string; // header used on issues
  // The value compared against the target's refKeys (null = column blank).
  value(values: Record<string, NormalizedValue>): string | null;
  // What the customer typed, for messages.
  display(values: Record<string, NormalizedValue>): string;
  target: { sheetId: string; missingHint?: string } | { existing: ExistingOnlyTarget };
}

export type Resolution =
  | { kind: "WORKBOOK"; sheetId: string; rowNumber: number }
  | { kind: "EXISTING"; record: ExistingRecord }
  | { kind: "AMBIGUOUS"; message: string }
  | { kind: "MISSING"; message: string };

export interface RowState {
  row: ParsedRow;
  outcome: RowOutcome;
  key: string | null;
  refKeys: (string | null)[];
  dupOf?: ExistingRecord; // the single existing record this row duplicates
  resolved: Record<string, Resolution>;
  resolutionNotes: string[];
}

export interface SheetState {
  binding: SheetBinding;
  domain: SheetDomain;
  existing: ExistingRecord[];
  rows: RowState[];
}

export interface RuleHelpers {
  push(severity: "ERROR" | "WARNING", code: string, message: string, columnName?: string | null): void;
  worsen(outcome: RowOutcome): void;
  sheet(sheetId: string): SheetState | undefined;
}

export interface SheetDomain {
  sheetId: string;
  entityLabel: string; // "room type"
  entityLabelPlural: string; // "room types"
  scopePhrase: string; // "at this property"
  keyColumnName: string; // header used on duplicate issues
  refKeyLabels: string[]; // per tier, e.g. ["code", "name"]
  // Duplicate key of a row / an existing record (same format), or null
  // when the key is blank (no duplicate detection possible).
  rowKey(values: Record<string, NormalizedValue>, ctx: ValidationContext): string | null;
  rowKeyDisplay(values: Record<string, NormalizedValue>): string;
  // Reference keys per tier; rows on other sheets refer to this one by these.
  rowRefKeys(values: Record<string, NormalizedValue>, ctx: ValidationContext): (string | null)[];
  loadExisting(tx: Prisma.TransactionClient, ctx: ValidationContext): Promise<ExistingRecord[]>;
  references: ReferenceSpec[];
  messages: {
    duplicateNoun: string; // "Room type" / "Room label"
    duplicateRule: string; // "Each room type name must appear once."
    alreadyExists?(display: string, existing: ExistingRecord, row: RowState): string;
  };
  // A single existing match normally means "duplicate — skip". A domain can
  // turn it into something else (e.g. a vehicle plate registered at a
  // different property cannot be created here at all).
  onExistingMatch?(existing: ExistingRecord, row: RowState, help: RuleHelpers): "HANDLED" | undefined;
  rowRules?(row: RowState, state: SheetState, ctx: ValidationContext, help: RuleHelpers): void;
  // Runs once after every sheet of the job is processed.
  finalize?(state: SheetState, all: Map<string, SheetState>, ctx: ValidationContext, push: (row: RowState | null, severity: "ERROR" | "WARNING", code: string, message: string, columnName?: string | null) => void): void;
}

const PRECEDENCE: RowOutcome[] = ["INVALID", "AMBIGUOUS_REFERENCE", "MISSING_DEPENDENCY", "DUPLICATE_SKIP", "WOULD_CREATE"];
export function worst(a: RowOutcome, b: RowOutcome): RowOutcome {
  return PRECEDENCE.indexOf(a) <= PRECEDENCE.indexOf(b) ? a : b;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function withArticle(noun: string): string {
  return /^[aeiou]/i.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function emptyCounts(): Record<RowOutcome, number> {
  return { WOULD_CREATE: 0, DUPLICATE_SKIP: 0, INVALID: 0, AMBIGUOUS_REFERENCE: 0, MISSING_DEPENDENCY: 0 };
}

function countOutcomes(rows: PreviewRow[]): Record<RowOutcome, number> {
  const counts = emptyCounts();
  for (const r of rows) counts[r.outcome] += 1;
  return counts;
}

function plural(n: number, word: string): string {
  return n > 1 ? `${word}s` : word;
}

// Order sheets so every sheet is processed after the sheets it references
// (within the job). The registry's own order is already dependency order;
// this makes it robust for master files with sections in any order.
function dependencyOrder(bindings: SheetBinding[], domains: Map<string, SheetDomain>): SheetBinding[] {
  const present = new Set(bindings.map((b) => b.sheetDef.id));
  const ordered: SheetBinding[] = [];
  const visiting = new Set<string>();
  const done = new Set<string>();
  const byId = new Map(bindings.map((b) => [b.sheetDef.id, b]));
  const visit = (id: string) => {
    if (done.has(id) || visiting.has(id)) return;
    visiting.add(id);
    const domain = domains.get(id)!;
    for (const ref of domain.references) {
      if ("sheetId" in ref.target && ref.target.sheetId !== id && present.has(ref.target.sheetId)) visit(ref.target.sheetId);
    }
    visiting.delete(id);
    done.add(id);
    ordered.push(byId.get(id)!);
  };
  for (const b of bindings) visit(b.sheetDef.id);
  return ordered;
}

export async function runValidationEngine(
  ctx: ValidationContext,
  bindings: SheetBinding[],
  rowsBySheet: Record<string, ParsedRow[]>,
  domains: Map<string, SheetDomain>,
  workbookTypeBySheet: Map<string, string>,
): Promise<ValidationOutcome> {
  const issues: IssueDraft[] = [];
  const states = new Map<string, SheetState>();
  // Existing records for a referenced sheet that is NOT part of this job
  // (e.g. Supplier Associations in an individual Inventory workbook ->
  // existing suppliers only). Loaded once per sheet id.
  const externalExisting = new Map<string, ExistingRecord[]>();

  const load = <T>(run: (tx: Prisma.TransactionClient) => Promise<T>) => withTenant(ctx.tenantId, run);

  for (const binding of dependencyOrder(bindings, domains)) {
    const domain = domains.get(binding.sheetDef.id);
    if (!domain) throw new Error(`No validation domain for sheet ${binding.sheetDef.id}`);
    const tab = binding.tabName;
    const existing = await load((tx) => domain.loadExisting(tx, ctx));
    const rows = rowsBySheet[binding.sheetDef.id] ?? [];

    const pushIssue = (rowNumber: number | null, columnName: string | null, severity: "ERROR" | "WARNING", code: string, message: string) =>
      issues.push({ sheetName: tab, rowNumber, columnName, cellRef: null, severity, code, message });

    const rowStates: RowState[] = rows.map((row) => ({
      row,
      outcome: row.hasFieldErrors ? "INVALID" : "WOULD_CREATE",
      key: domain.rowKey(row.values, ctx),
      refKeys: domain.rowRefKeys(row.values, ctx),
      resolved: {},
      resolutionNotes: [],
    }));
    const state: SheetState = { binding, domain, existing, rows: rowStates };
    states.set(binding.sheetDef.id, state);

    const helpersFor = (rs: RowState): RuleHelpers => ({
      push: (severity, code, message, columnName = null) => pushIssue(rs.row.rowNumber, columnName, severity, code, message),
      worsen: (outcome) => {
        rs.outcome = worst(rs.outcome, outcome);
      },
      sheet: (sheetId) => states.get(sheetId),
    });

    // ---------------------------------------------- duplicates (stage 3a)
    const rowsByKey = new Map<string, RowState[]>();
    for (const rs of rowStates) {
      if (rs.key === null) continue;
      const list = rowsByKey.get(rs.key) ?? [];
      list.push(rs);
      rowsByKey.set(rs.key, list);
    }
    const existingByKey = new Map<string, ExistingRecord[]>();
    const existingKeyLower = new Map<string, string>();
    for (const e of existing) {
      if (e.key === null) continue;
      const list = existingByKey.get(e.key) ?? [];
      list.push(e);
      existingByKey.set(e.key, list);
      existingKeyLower.set(e.key.toLowerCase(), e.key);
    }

    for (const rs of rowStates) {
      if (rs.key === null) continue;
      const display = domain.rowKeyDisplay(rs.row.values);
      const same = rowsByKey.get(rs.key) ?? [];
      if (same.length > 1) {
        const others = same.filter((r) => r !== rs).map((r) => r.row.rowNumber);
        pushIssue(
          rs.row.rowNumber,
          domain.keyColumnName,
          "ERROR",
          "DUPLICATE_IN_WORKBOOK",
          `${domain.messages.duplicateNoun} "${truncate(display)}" also appears on ${plural(others.length, "row")} ${others.join(", ")}. ${domain.messages.duplicateRule}`,
        );
        rs.outcome = worst(rs.outcome, "INVALID");
      }
      const matches = existingByKey.get(rs.key) ?? [];
      if (matches.length === 1) {
        rs.dupOf = matches[0];
        const help = helpersFor(rs);
        if (domain.onExistingMatch?.(matches[0], rs, help) === "HANDLED") continue;
        pushIssue(
          rs.row.rowNumber,
          domain.keyColumnName,
          "WARNING",
          "ALREADY_EXISTS",
          domain.messages.alreadyExists?.(display, matches[0], rs) ??
            `${capitalize(withArticle(domain.entityLabel))} named "${truncate(display)}" already exists ${domain.scopePhrase}. This row would be skipped; the existing ${domain.entityLabel} is never changed.`,
        );
        rs.outcome = worst(rs.outcome, "DUPLICATE_SKIP");
      } else if (matches.length > 1) {
        pushIssue(
          rs.row.rowNumber,
          domain.keyColumnName,
          "WARNING",
          "ALREADY_EXISTS_AMBIGUOUS",
          `${matches.length} ${domain.entityLabelPlural} named "${truncate(display)}" already exist ${domain.scopePhrase} (${matches.map((m) => m.description).join("; ")}). This row would be skipped, and other rows cannot refer to this name until the duplicates are renamed.`,
        );
        rs.outcome = worst(rs.outcome, "DUPLICATE_SKIP");
      } else {
        const similar = existingKeyLower.get(rs.key.toLowerCase());
        if (similar) {
          pushIssue(
            rs.row.rowNumber,
            domain.keyColumnName,
            "WARNING",
            "SIMILAR_EXISTING_NAME",
            `An existing ${domain.entityLabel} is named "${truncate(displayFromKey(similar))}" (different capitalization). This row would create a separate ${domain.entityLabel}.`,
          );
        }
      }
    }

    // ---------------------------------------------- references (stage 3b)
    const selfEdges = new Map<RowState, { parent: RowState; spec: ReferenceSpec }[]>();
    for (const spec of domain.references) {
      for (const rs of rowStates) {
        const value = spec.value(rs.row.values);
        if (value === null) continue;
        const display = spec.display(rs.row.values);
        const isSelf = "sheetId" in spec.target && spec.target.sheetId === binding.sheetDef.id;
        const resolution = await resolveReference(spec, value, display, rs, isSelf);
        rs.resolved[spec.id] = resolution;
        if (resolution.kind === "AMBIGUOUS") {
          pushIssue(rs.row.rowNumber, spec.columnName, "ERROR", "AMBIGUOUS_REFERENCE", resolution.message);
          rs.outcome = worst(rs.outcome, "AMBIGUOUS_REFERENCE");
        } else if (resolution.kind === "MISSING") {
          pushIssue(rs.row.rowNumber, spec.columnName, "ERROR", "MISSING_DEPENDENCY", resolution.message);
          rs.outcome = worst(rs.outcome, "MISSING_DEPENDENCY");
        } else if (resolution.kind === "WORKBOOK") {
          const target = states.get(resolution.sheetId)!;
          const label = targetEntityLabel(spec);
          rs.resolutionNotes.push(`New ${label} from ${target.binding.tabName} row ${resolution.rowNumber}`);
          if (isSelf) {
            const parent = rowStates.find((r) => r.row.rowNumber === resolution.rowNumber)!;
            const list = selfEdges.get(rs) ?? [];
            list.push({ parent, spec });
            selfEdges.set(rs, list);
          }
        } else {
          rs.resolutionNotes.push(`Existing ${targetEntityLabel(spec)} ${targetScopePhrase(spec)}`);
        }
      }
    }

    // ---------------------------------------------- business rules (stage 4)
    // Before same-sheet propagation below, so a parent row that a business
    // rule makes INVALID (e.g. an organization-wide position a restricted
    // user may not create) also blocks the rows that refer to it.
    for (const rs of rowStates) domain.rowRules?.(rs, state, ctx, helpersFor(rs));

    // Self-reference cycles (A reports to B, B reports to A; or a row
    // naming itself) can never be created in any order.
    if (selfEdges.size > 0) {
      for (const [start] of selfEdges) {
        const seen = new Set<RowState>();
        let node: RowState | undefined = start;
        while (node && !seen.has(node)) {
          seen.add(node);
          node = selfEdges.get(node)?.[0]?.parent;
          if (node === start) {
            const spec = selfEdges.get(start)![0].spec;
            pushIssue(
              start.row.rowNumber,
              spec.columnName,
              "ERROR",
              "CIRCULAR_REFERENCE",
              `${spec.columnName} creates a circular chain on this sheet (a row cannot directly or indirectly refer to itself). Break the loop.`,
            );
            start.outcome = worst(start.outcome, "INVALID");
            break;
          }
        }
      }
      // Propagate: a row whose same-sheet parent would not be created
      // cannot be created either. Repeat until stable (bounded by row count).
      let changed = true;
      for (let pass = 0; changed && pass <= rowStates.length; pass++) {
        changed = false;
        for (const [child, edges] of selfEdges) {
          for (const { parent, spec } of edges) {
            if (parent.outcome !== "WOULD_CREATE" && child.outcome === "WOULD_CREATE") {
              pushIssue(
                child.row.rowNumber,
                spec.columnName,
                "ERROR",
                "MISSING_DEPENDENCY",
                `${capitalize(targetEntityLabel(spec))} "${truncate(spec.display(child.row.values))}" on ${tab} row ${parent.row.rowNumber} would not be created. Fix that row first.`,
              );
              child.outcome = "MISSING_DEPENDENCY";
              changed = true;
            }
          }
        }
      }
    }
  }

  for (const state of states.values()) {
    state.domain.finalize?.(state, states, ctx, (rs, severity, code, message, columnName = null) =>
      issues.push({ sheetName: state.binding.tabName, rowNumber: rs ? rs.row.rowNumber : null, columnName, cellRef: null, severity, code, message }),
    );
  }

  const sheets: PreviewSheet[] = bindings.map((binding) => {
    const state = states.get(binding.sheetDef.id)!;
    const rows: PreviewRow[] = state.rows.map((rs) => ({
      rowNumber: rs.row.rowNumber,
      outcome: rs.outcome,
      values: rs.row.values,
      ...(rs.resolutionNotes.length > 0 ? { resolution: rs.resolutionNotes.join(" · ") } : {}),
    }));
    return {
      sheetId: binding.sheetDef.id,
      sheetName: binding.tabName,
      workbookType: workbookTypeBySheet.get(binding.sheetDef.id),
      columns: binding.sheetDef.columns.map((c) => ({ key: c.key, header: c.header })),
      rows,
      counts: countOutcomes(rows),
    };
  });
  return { issues, sheets };

  // ------------------------------------------------------------ helpers
  function targetEntityLabel(spec: ReferenceSpec): string {
    if ("existing" in spec.target) return spec.target.existing.entityLabel;
    return domains.get(spec.target.sheetId)!.entityLabel;
  }
  function targetScopePhrase(spec: ReferenceSpec): string {
    if ("existing" in spec.target) return spec.target.existing.scopePhrase;
    return domains.get(spec.target.sheetId)!.scopePhrase;
  }

  async function resolveReference(spec: ReferenceSpec, value: string, display: string, self: RowState, isSelf: boolean): Promise<Resolution> {
    // --- Existing-only target (no worksheet creates it).
    if ("existing" in spec.target) {
      const target = spec.target.existing;
      const cacheKey = `existing:${spec.id}:${target.entityLabel}`;
      let records = externalExisting.get(cacheKey);
      if (!records) {
        records = await load((tx) => target.load(tx, ctx));
        externalExisting.set(cacheKey, records);
      }
      const matches = records.filter((r) => r.refKeys[0] === value);
      const label = capitalize(target.entityLabel);
      if (matches.length === 1) return { kind: "EXISTING", record: matches[0] };
      if (matches.length > 1) {
        return {
          kind: "AMBIGUOUS",
          message: `${label} "${truncate(display)}" is ambiguous: ${matches.length} existing ${target.entityLabelPlural} ${target.scopePhrase} share that ${target.keyLabel} (${matches.map((m) => m.description).join("; ")}). Rename one of them first.`,
        };
      }
      const similar = records.find((r) => r.refKeys[0]?.toLowerCase() === value.toLowerCase())?.refKeys[0];
      return {
        kind: "MISSING",
        message: `${label} "${truncate(display)}" was not found ${target.scopePhrase}. ${target.createHint}${similar ? ` (did you mean "${truncate(similar)}"? ${capitalize(target.keyLabel)}s must match exactly)` : ""}.`,
      };
    }

    // --- Worksheet target: in this job, or (when absent) existing records only.
    const targetDomain = domains.get(spec.target.sheetId);
    if (!targetDomain) throw new Error(`No validation domain for referenced sheet ${spec.target.sheetId}`);
    const targetState = states.get(spec.target.sheetId);
    let existingTargets: ExistingRecord[];
    if (targetState) existingTargets = targetState.existing;
    else {
      let cached = externalExisting.get(spec.target.sheetId);
      if (!cached) {
        cached = await load((tx) => targetDomain.loadExisting(tx, ctx));
        externalExisting.set(spec.target.sheetId, cached);
      }
      existingTargets = cached;
    }
    const fileRows = targetState ? targetState.rows.filter((r) => r !== self || !isSelf) : [];
    const label = capitalize(targetDomain.entityLabel);
    const tierCount = targetDomain.refKeyLabels.length;

    for (let tier = 0; tier < tierCount; tier++) {
      const inFile = fileRows.filter((r) => r.refKeys[tier] === value);
      // A row may name itself (e.g. "reports to" its own code): that is a
      // circular reference, reported by the cycle check.
      const selfMatch = isSelf && self.refKeys[tier] === value;
      const existingMatches = existingTargets.filter((e) => e.refKeys[tier] === value);
      if (inFile.length + existingMatches.length === 0 && !selfMatch) continue;
      if (selfMatch && inFile.length === 0 && existingMatches.length === 0) {
        return { kind: "WORKBOOK", sheetId: spec.target.sheetId, rowNumber: self.row.rowNumber };
      }
      if (inFile.length > 1) {
        return {
          kind: "AMBIGUOUS",
          message: `${label} "${truncate(display)}" is ambiguous: it appears on ${targetState!.binding.tabName} rows ${inFile.map((r) => r.row.rowNumber).join(", ")}.`,
        };
      }
      if (existingMatches.length > 1) {
        return {
          kind: "AMBIGUOUS",
          message: `${label} "${truncate(display)}" is ambiguous: ${existingMatches.length} existing ${targetDomain.entityLabelPlural} ${targetDomain.scopePhrase} share that ${targetDomain.refKeyLabels[tier]} (${existingMatches.map((m) => m.description).join("; ")}). Rename one of them first.`,
        };
      }
      if (existingMatches.length === 1 && inFile.length === 1) {
        // The workbook row merely repeats the existing record (it is a
        // duplicate-skip of exactly that record): resolve to the existing one.
        if (inFile[0].dupOf === existingMatches[0]) return { kind: "EXISTING", record: existingMatches[0] };
        return {
          kind: "AMBIGUOUS",
          message: `${label} "${truncate(display)}" is ambiguous: it matches ${targetState!.binding.tabName} row ${inFile[0].row.rowNumber} and an existing ${targetDomain.entityLabel} ${targetDomain.scopePhrase} (${existingMatches[0].description}).`,
        };
      }
      if (existingMatches.length === 1) return { kind: "EXISTING", record: existingMatches[0] };
      const parent = inFile[0];
      if (!isSelf && parent.outcome !== "WOULD_CREATE") {
        return {
          kind: "MISSING",
          message: `${label} "${truncate(display)}" on ${targetState!.binding.tabName} row ${parent.row.rowNumber} has errors and would not be created. Fix that row first.`,
        };
      }
      return { kind: "WORKBOOK", sheetId: spec.target.sheetId, rowNumber: parent.row.rowNumber };
    }

    // Nothing matched on any tier — offer a case-insensitive hint.
    const lower = value.toLowerCase();
    let similar: string | undefined;
    for (let tier = tierCount - 1; tier >= 0 && !similar; tier--) {
      similar =
        existingTargets.find((e) => e.refKeys[tier]?.toLowerCase() === lower)?.refKeys[tier] ??
        fileRows.find((r) => r.refKeys[tier]?.toLowerCase() === lower)?.refKeys[tier] ??
        undefined;
    }
    const hint = similar ? ` (did you mean "${truncate(displayFromKey(similar))}"? ${capitalize(targetDomain.refKeyLabels[tierCount - 1])}s must match exactly)` : "";
    if (targetState) {
      const tab = targetState.binding.tabName;
      return {
        kind: "MISSING",
        message: `${label} "${truncate(display)}" was not found on the ${tab} sheet or ${targetDomain.scopePhrase}. Add it to ${tab} first${hint}.`,
      };
    }
    return {
      kind: "MISSING",
      message: `${label} "${truncate(display)}" was not found ${targetDomain.scopePhrase}. ${spec.target.missingHint ?? `Create it first`}${hint}.`,
    };
  }
}

// Composite keys use \u0001 as a separator; messages show only the first part.
export const KEY_SEP = "\u0001";
export function compositeKey(...parts: (string | null | undefined)[]): string {
  return parts.map((p) => p ?? "").join(KEY_SEP);
}
function displayFromKey(key: string): string {
  const parts = key.split(KEY_SEP);
  return parts[parts.length - 1] || parts[0];
}
