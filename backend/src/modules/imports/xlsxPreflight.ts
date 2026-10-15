import { inflateRawSync } from "node:zlib";

// Import-I — the security gate every uploaded workbook passes BEFORE
// ExcelJS is allowed to touch it (approval spec §11, brief Part G §13).
//
// Why a hand-rolled ZIP walk instead of trusting ExcelJS/JSZip: ExcelJS's
// xlsx.load() hands the buffer to JSZip, which fully inflates every entry
// into memory. A "zip bomb" workbook that is a few hundred KB on disk can
// declare (or simply contain) hundreds of MB of XML, and by the time a
// post-load row count could reject it the memory is already spent. This
// module reads only the ZIP central directory, refuses anything whose
// declared sizes exceed the ceilings, then inflates each entry with
// zlib's maxOutputLength — a HARD cap enforced by zlib itself, so an
// entry that lies about its size in the directory still cannot expand
// past the limit. Only after every check passes does the caller hand the
// same buffer to ExcelJS, which is then bounded by construction.
//
// No new dependency: node:zlib is built in.

export interface PreflightLimits {
  maxEntries: number;
  maxEntryUncompressedBytes: number;
  maxTotalUncompressedBytes: number;
  maxCompressionRatio: number;
  ratioCheckMinBytes: number;
  maxWorksheets: number;
  maxCellElements: number;
  maxRowElementsPerSheet: number;
  maxSharedStrings: number;
}

export const PREFLIGHT_LIMITS: PreflightLimits = {
  maxEntries: 200,
  maxEntryUncompressedBytes: 15 * 1024 * 1024,
  maxTotalUncompressedBytes: 20 * 1024 * 1024,
  // Legit XLSX XML compresses roughly 5-30x. A higher ratio on a
  // non-trivial entry is the signature of a decompression bomb.
  maxCompressionRatio: 120,
  ratioCheckMinBytes: 256 * 1024,
  maxWorksheets: 12,
  maxCellElements: 60_000, // all worksheets combined (500 data rows x a few dozen columns, plus styled template cells)
  maxRowElementsPerSheet: 5_000,
  maxSharedStrings: 60_000,
};

export type PreflightErrorCode =
  | "NOT_XLSX_EXTENSION"
  | "LEGACY_OR_ENCRYPTED_FILE"
  | "NOT_A_ZIP"
  | "MALFORMED_ZIP"
  | "ZIP64_UNSUPPORTED"
  | "ENCRYPTED_ENTRY"
  | "UNSUPPORTED_COMPRESSION"
  | "TOO_MANY_ENTRIES"
  | "DECOMPRESSION_LIMIT"
  | "SUSPICIOUS_COMPRESSION_RATIO"
  | "NOT_XLSX_CONTENT"
  | "MACRO_ENABLED"
  | "EXTERNAL_LINKS"
  | "UNSUPPORTED_STRUCTURE"
  | "TOO_MANY_WORKSHEETS"
  | "TOO_MANY_CELLS"
  | "TOO_MANY_ROWS"
  | "FORMULA_PRESENT";

export class XlsxPreflightError extends Error {
  constructor(
    public readonly code: PreflightErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface PreflightResult {
  entryNames: string[];
  worksheetXmlEntries: string[];
  totalUncompressedBytes: number;
  // Set when a raw <f> element appears in any worksheet XML. The parser
  // pinpoints the exact cell(s) via ExcelJS; this flag is the fail-closed
  // backstop in case a formula is encoded in a shape ExcelJS doesn't
  // surface as a formula cell.
  rawFormulaDetected: boolean;
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;

// Parts that have no legitimate place in a data-entry template. Each is
// either an exfiltration/SSRF-adjacent vector (external links, data
// connections, query tables), executable content (VBA, ActiveX), or an
// opaque embedded object we would have no way to validate.
const FORBIDDEN_PARTS: { pattern: RegExp; code: PreflightErrorCode; message: string }[] = [
  { pattern: /^xl\/externalLinks\//i, code: "EXTERNAL_LINKS", message: "This workbook links to other workbooks (external references). Remove the links and upload again." },
  { pattern: /^xl\/connections\.xml$/i, code: "EXTERNAL_LINKS", message: "This workbook contains external data connections, which are not allowed." },
  { pattern: /^xl\/queryTables\//i, code: "EXTERNAL_LINKS", message: "This workbook contains external query tables, which are not allowed." },
  { pattern: /vbaProject\.bin$/i, code: "MACRO_ENABLED", message: "This workbook contains macros. Save it as a plain Excel Workbook (.xlsx) and upload again." },
  { pattern: /^xl\/activeX\//i, code: "UNSUPPORTED_STRUCTURE", message: "This workbook contains ActiveX controls, which are not allowed." },
  { pattern: /^xl\/embeddings\//i, code: "UNSUPPORTED_STRUCTURE", message: "This workbook contains embedded files or objects, which are not allowed." },
];

function findEndOfCentralDirectory(buf: Buffer): number {
  // EOCD is 22 bytes + up to 65535 bytes of trailing comment.
  const minPos = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  return -1;
}

export function preflightXlsx(buffer: Buffer, originalName: string, limits: PreflightLimits = PREFLIGHT_LIMITS): PreflightResult {
  if (!/\.xlsx$/i.test(originalName.trim())) {
    throw new XlsxPreflightError("NOT_XLSX_EXTENSION", "Only Excel .xlsx files are accepted (not .xls, .xlsm, or .csv).");
  }
  if (buffer.length >= 8 && buffer.readUInt32BE(0) === 0xd0cf11e0) {
    // OLE compound file: legacy .xls, or a password-protected .xlsx.
    throw new XlsxPreflightError(
      "LEGACY_OR_ENCRYPTED_FILE",
      "This file is either a legacy .xls workbook or password-protected. Save it as an unprotected Excel Workbook (.xlsx).",
    );
  }
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== SIG_LOCAL) {
    throw new XlsxPreflightError("NOT_A_ZIP", "This file is not a valid Excel .xlsx workbook (the file contents do not match the extension).");
  }

  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook file is damaged or incomplete.");

  const diskNumber = buffer.readUInt16LE(eocd + 4);
  const cdDisk = buffer.readUInt16LE(eocd + 6);
  const entriesOnDisk = buffer.readUInt16LE(eocd + 8);
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const cdSize = buffer.readUInt32LE(eocd + 12);
  const cdOffset = buffer.readUInt32LE(eocd + 16);

  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new XlsxPreflightError("ZIP64_UNSUPPORTED", "This workbook is too large or uses an unsupported archive format.");
  }
  if (diskNumber !== 0 || cdDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook file is damaged or uses an unsupported archive layout.");
  }
  if (totalEntries > limits.maxEntries) {
    throw new XlsxPreflightError("TOO_MANY_ENTRIES", "This workbook has an unusually complex internal structure and was rejected.");
  }
  if (cdOffset + cdSize > eocd || cdOffset + cdSize > buffer.length) {
    throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook file is damaged or incomplete.");
  }

  const entries = new Map<string, Buffer>();
  let totalUncompressed = 0;
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== SIG_CENTRAL) {
      throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook file is damaged or incomplete.");
    }
    const flags = buffer.readUInt16LE(pos + 8);
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const uncompressedSize = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new XlsxPreflightError("ZIP64_UNSUPPORTED", "This workbook is too large or uses an unsupported archive format.");
    }
    if (flags & 0x1) {
      throw new XlsxPreflightError("ENCRYPTED_ENTRY", "This workbook is encrypted. Remove the password and upload again.");
    }
    if (name.includes("..") || name.startsWith("/") || name.includes("\\") || name.includes("\0")) {
      throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook contains invalid internal paths.");
    }
    if (entries.has(name)) {
      // Two entries with the same name is a classic parser-confusion trick
      // (one reader sees the first, another the second).
      throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook contains duplicate internal parts.");
    }
    for (const forbidden of FORBIDDEN_PARTS) {
      if (forbidden.pattern.test(name)) throw new XlsxPreflightError(forbidden.code, forbidden.message);
    }
    if (name.endsWith("/")) {
      entries.set(name, Buffer.alloc(0));
      continue;
    }

    if (uncompressedSize > limits.maxEntryUncompressedBytes) {
      throw new XlsxPreflightError("DECOMPRESSION_LIMIT", "This workbook expands to more data than the import limit allows.");
    }
    if (totalUncompressed + uncompressedSize > limits.maxTotalUncompressedBytes) {
      throw new XlsxPreflightError("DECOMPRESSION_LIMIT", "This workbook expands to more data than the import limit allows.");
    }
    if (
      uncompressedSize >= limits.ratioCheckMinBytes &&
      uncompressedSize / Math.max(compressedSize, 1) > limits.maxCompressionRatio
    ) {
      throw new XlsxPreflightError("SUSPICIOUS_COMPRESSION_RATIO", "This workbook's internal compression looks abnormal and it was rejected for safety.");
    }

    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== SIG_LOCAL) {
      throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook file is damaged or incomplete.");
    }
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) {
      throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook file is damaged or incomplete.");
    }
    const raw = buffer.subarray(dataStart, dataEnd);

    let data: Buffer;
    if (method === 0) {
      if (compressedSize !== uncompressedSize) throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook file is damaged or incomplete.");
      data = raw;
    } else if (method === 8) {
      try {
        // maxOutputLength is the hard cap: zlib aborts the moment output
        // would exceed the declared size, so a lying directory entry
        // cannot expand further than what was already budgeted above.
        data = inflateRawSync(raw, { maxOutputLength: Math.max(uncompressedSize, 1) });
      } catch {
        throw new XlsxPreflightError("DECOMPRESSION_LIMIT", "This workbook file is damaged, or expands to more data than it declares.");
      }
      if (data.length !== uncompressedSize) {
        throw new XlsxPreflightError("MALFORMED_ZIP", "This workbook file is damaged (internal sizes do not match).");
      }
    } else {
      throw new XlsxPreflightError("UNSUPPORTED_COMPRESSION", "This workbook uses an unsupported compression method.");
    }

    totalUncompressed += data.length;
    entries.set(name, data);
  }

  const contentTypes = entries.get("[Content_Types].xml")?.toString("utf8");
  if (!contentTypes || !entries.has("xl/workbook.xml")) {
    throw new XlsxPreflightError("NOT_XLSX_CONTENT", "This file is a ZIP archive but not an Excel workbook.");
  }
  if (/macroEnabled/i.test(contentTypes)) {
    throw new XlsxPreflightError("MACRO_ENABLED", "Macro-enabled workbooks (.xlsm) are not accepted. Save as a plain Excel Workbook (.xlsx).");
  }
  if (!contentTypes.includes("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")) {
    // .xltx templates and other OOXML variants carry a different main
    // content type — only a regular workbook is accepted.
    throw new XlsxPreflightError("NOT_XLSX_CONTENT", "Only a regular Excel Workbook (.xlsx) is accepted.");
  }
  const workbookRels = entries.get("xl/_rels/workbook.xml.rels")?.toString("utf8") ?? "";
  if (/relationships\/externalLink"/i.test(workbookRels)) {
    throw new XlsxPreflightError("EXTERNAL_LINKS", "This workbook links to other workbooks (external references). Remove the links and upload again.");
  }

  const worksheetXmlEntries = [...entries.keys()].filter((n) => /^xl\/worksheets\/[^/]+\.xml$/i.test(n));
  if (worksheetXmlEntries.length > limits.maxWorksheets) {
    throw new XlsxPreflightError("TOO_MANY_WORKSHEETS", `This workbook has ${worksheetXmlEntries.length} worksheets; the template only uses a few. Remove extra worksheets.`);
  }
  // Chart sheets / dialog sheets are not data and not part of any template.
  if ([...entries.keys()].some((n) => /^xl\/(chartsheets|dialogsheets|macrosheets)\//i.test(n))) {
    throw new XlsxPreflightError("UNSUPPORTED_STRUCTURE", "This workbook contains chart, dialog, or macro sheets, which are not part of the template.");
  }

  let cellCount = 0;
  let rawFormulaDetected = false;
  for (const name of worksheetXmlEntries) {
    const xml = entries.get(name)!.toString("utf8");
    cellCount += countMatches(xml, /<c[\s>]/g);
    const rowCount = countMatches(xml, /<row[\s>]/g);
    if (rowCount > limits.maxRowElementsPerSheet) {
      throw new XlsxPreflightError("TOO_MANY_ROWS", "A worksheet in this file has far more rows than the import limit allows (500 data rows per upload).");
    }
    if (/<f[\s>/]/.test(xml)) rawFormulaDetected = true;
  }
  if (cellCount > limits.maxCellElements) {
    throw new XlsxPreflightError("TOO_MANY_CELLS", "This workbook contains far more cells than the import limit allows.");
  }
  const sharedStrings = entries.get("xl/sharedStrings.xml")?.toString("utf8");
  if (sharedStrings && countMatches(sharedStrings, /<si[\s>]/g) > limits.maxSharedStrings) {
    throw new XlsxPreflightError("TOO_MANY_CELLS", "This workbook contains far more text than the import limit allows.");
  }

  return { entryNames: [...entries.keys()], worksheetXmlEntries, totalUncompressedBytes: totalUncompressed, rawFormulaDetected };
}

function countMatches(text: string, pattern: RegExp): number {
  let count = 0;
  pattern.lastIndex = 0;
  while (pattern.exec(text) !== null) count++;
  return count;
}
