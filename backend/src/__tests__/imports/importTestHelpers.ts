import ExcelJS from "exceljs";
import { crc32, deflateRawSync } from "node:zlib";
import { findWorkbook, META_SHEET, type AvailableWorkbookDef, type ImportSheetDef } from "../../modules/imports/importRegistry.js";
import { generateMasterTemplate, generateTemplate } from "../../modules/imports/importTemplate.js";

// Import-I test helpers. Workbooks are built the way a customer would:
// download the real generated template, type values into it, save. No
// hand-written XML for the happy paths — so a test passing means the real
// template round-trips through the real parser.

export const ACCOMMODATION = findWorkbook("ACCOMMODATION") as AvailableWorkbookDef;

export type CellInput = string | number | null | { formula: string; result?: unknown };

export interface FillOptions {
  roomTypes?: CellInput[][];
  rooms?: CellInput[][];
  mutate?: (workbook: ExcelJS.Workbook) => void;
}

// Generated once per test worker and reused: template generation is the
// most CPU-heavy step, and these suites run in parallel with the existing
// real-database security suites, whose fixtures are sensitive to CPU/DB
// contention (see the WP-1 investigation in the Import-I report).
let cachedTemplate: Promise<Buffer> | undefined;
export function accommodationTemplateBuffer(): Promise<Buffer> {
  cachedTemplate ??= generateTemplate(ACCOMMODATION, { organizationName: "Test Org", propertyName: "Test Property" });
  return cachedTemplate;
}

export async function templateWorkbook(): Promise<ExcelJS.Workbook> {
  const buffer = await accommodationTemplateBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  return workbook;
}

export async function filledAccommodation(options: FillOptions = {}): Promise<Buffer> {
  const workbook = await templateWorkbook();
  const write = (sheetName: string, rows: CellInput[][] | undefined) => {
    if (!rows) return;
    const sheet = workbook.getWorksheet(sheetName)!;
    rows.forEach((values, i) => {
      values.forEach((value, j) => {
        if (value === null) return;
        sheet.getCell(i + 2, j + 1).value = value as ExcelJS.CellValue;
      });
    });
  };
  write("Room Types", options.roomTypes);
  write("Rooms", options.rooms);
  options.mutate?.(workbook);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

// ---------------------------------------------------------------------------
// Milestone A — any workbook, and the master onboarding workbook. Rows are
// given per registry sheet id as { columnKey: value }, written into the
// column the registry assigns, so tests never hardcode column positions.
// ---------------------------------------------------------------------------
export type KeyedRow = Record<string, CellInput>;

const templateCache = new Map<string, Promise<Buffer>>();
export function workbookTemplateBuffer(workbook: AvailableWorkbookDef): Promise<Buffer> {
  let cached = templateCache.get(workbook.id);
  if (!cached) {
    cached = generateTemplate(workbook, { organizationName: "Test Org", propertyName: "Test Property" });
    templateCache.set(workbook.id, cached);
  }
  return cached;
}

export function masterTemplateBuffer(sections: AvailableWorkbookDef[]): Promise<Buffer> {
  const key = `MASTER:${sections.map((s) => s.id).join(",")}`;
  let cached = templateCache.get(key);
  if (!cached) {
    cached = generateMasterTemplate(sections, { organizationName: "Test Org", propertyName: "Test Property" });
    templateCache.set(key, cached);
  }
  return cached;
}

async function fillInto(buffer: Buffer, tabFor: (sheetId: string) => { tab: string; keys: string[] }, rows: Record<string, KeyedRow[]>, mutate?: (wb: ExcelJS.Workbook) => void): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  for (const [sheetId, sheetRows] of Object.entries(rows)) {
    const { tab, keys } = tabFor(sheetId);
    const sheet = workbook.getWorksheet(tab)!;
    sheetRows.forEach((row, i) => {
      for (const [key, value] of Object.entries(row)) {
        if (value === null) continue;
        const col = keys.indexOf(key);
        if (col < 0) throw new Error(`test bug: no column ${key} on ${sheetId}`);
        sheet.getCell(i + 2, col + 1).value = value as ExcelJS.CellValue;
      }
    });
  }
  mutate?.(workbook);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function fillWorkbook(workbook: AvailableWorkbookDef, rows: Record<string, KeyedRow[]>, mutate?: (wb: ExcelJS.Workbook) => void): Promise<Buffer> {
  return fillInto(
    await workbookTemplateBuffer(workbook),
    (sheetId) => {
      const s = workbook.sheets.find((x) => x.id === sheetId)!;
      return { tab: s.name, keys: s.columns.map((c) => c.key) };
    },
    rows,
    mutate,
  );
}

export async function fillMaster(sections: AvailableWorkbookDef[], rows: Record<string, KeyedRow[]>, mutate?: (wb: ExcelJS.Workbook) => void): Promise<Buffer> {
  return fillInto(
    await masterTemplateBuffer(sections),
    (sheetId) => {
      const s = sections.flatMap((w) => w.sheets).find((x) => x.id === sheetId)!;
      return { tab: s.masterName, keys: s.columns.map((c) => c.key) };
    },
    rows,
    mutate,
  );
}

// One row per column built from each column's own registry example — the
// examples are written to be individually valid at stage 2.
export function exampleRow(sheet: ImportSheetDef): KeyedRow {
  return Object.fromEntries(sheet.columns.map((c) => [c.key, c.example === "" ? null : c.example]));
}

export function setMetaValue(workbook: ExcelJS.Workbook, key: string, value: string) {
  const meta = workbook.getWorksheet(META_SHEET)!;
  let found = false;
  meta.eachRow((row) => {
    if (row.getCell(1).value === key) {
      row.getCell(2).value = value;
      found = true;
    }
  });
  if (!found) meta.addRow([key, value]);
}

export function setMeta(workbook: ExcelJS.Workbook, key: "workbookType" | "templateVersion", value: string) {
  const meta = workbook.getWorksheet(META_SHEET)!;
  meta.eachRow((row) => {
    if (row.getCell(1).value === key) row.getCell(2).value = value;
  });
}

// Minimal ZIP writer for crafting hostile archives the real template
// generator would never produce (bombs, lying sizes, external links).
export interface ZipEntrySpec {
  name: string;
  data: Buffer;
  method?: 0 | 8;
  // Override what the central directory claims (to simulate a lying archive).
  declaredUncompressedSize?: number;
  flags?: number;
}

export function buildZip(specs: ZipEntrySpec[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const spec of specs) {
    const method = spec.method ?? 8;
    const compressed = method === 8 ? deflateRawSync(spec.data) : spec.data;
    const name = Buffer.from(spec.name, "utf8");
    const crc = crc32(spec.data) >>> 0;
    const uncompressed = spec.declaredUncompressedSize ?? spec.data.length;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(spec.flags ?? 0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(uncompressed, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(spec.flags ?? 0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(uncompressed, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(specs.length, 8);
  eocd.writeUInt16LE(specs.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

export const XLSX_CONTENT_TYPES = Buffer.from(
  `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
);
export const MINIMAL_WORKBOOK_XML = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><workbook/>`);
