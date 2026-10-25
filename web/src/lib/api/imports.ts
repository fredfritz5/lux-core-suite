import { api, API_URL, ApiError } from "./client";

// Import-I / Milestone A / Import-II — Excel template download (13
// workbooks + the master onboarding workbook), upload validation/preview,
// and — for the workbooks the server marks `readiness.execution` (today:
// Accommodation only) — confirm / resume, which create the records
// (see backend/src/modules/imports/importRoutes.ts).

export type ImportRowOutcome =
  | "WOULD_CREATE"
  | "DUPLICATE_SKIP"
  | "INVALID"
  | "AMBIGUOUS_REFERENCE"
  | "MISSING_DEPENDENCY";
export type ImportJobStatus =
  | "VALIDATED"
  | "FAILED"
  | "EXPIRED"
  | "IMPORTING"
  | "COMPLETED"
  | "COMPLETED_WITH_ERRORS";
export type ImportRowStatus = "PENDING" | "SUCCEEDED" | "SKIPPED_DUPLICATE" | "FAILED" | "EXCLUDED";

export interface ImportExecutionRow {
  sheetId: string;
  sheetName: string;
  rowNumber: number;
  targetEntity: string;
  label: string;
  status: ImportRowStatus;
  createdRecordId: string | null;
  attemptCount: number;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface ImportExecutionSummary {
  total: number;
  counts: Record<ImportRowStatus, number>;
  rows: ImportExecutionRow[];
  rowsTruncated: boolean;
}

export interface ImportCatalogWorkbook {
  id: string;
  displayName: string;
  description: string;
  scope: "PROPERTY" | "TENANT";
  businessUnitId: string | null;
  availability: "AVAILABLE" | "COMING_LATER";
  unavailableReason: string | null;
  worksheets: string[];
  templateVersion: string | null;
  readiness: ImportReadiness;
  canUse: boolean;
  denialReason: string | null;
  denialMessage: string | null;
  columns: {
    sheet: string;
    columns: { header: string; required: boolean; description: string }[];
  }[];
}

export interface ImportReadiness {
  dataEntry: boolean;
  validation: boolean;
  execution: boolean;
}

export interface ImportCatalogMaster {
  templateVersion: string;
  readiness: ImportReadiness;
  canUse: boolean;
  sections: string[];
  denialReason: string | null;
  denialMessage: string | null;
  limits: { maxUploadBytes: number; maxDataRows: number; maxDataRowsPerSheet: number };
}

export const MASTER_WORKBOOK_ID = "MASTER";

export interface ImportCatalog {
  limits: { maxUploadBytes: number; maxDataRows: number; retentionDays: number };
  propertyId: string | null;
  workbooks: ImportCatalogWorkbook[];
  master: ImportCatalogMaster;
}

export interface ImportIssue {
  sheetName: string | null;
  rowNumber: number | null;
  columnName: string | null;
  cellRef: string | null;
  severity: "ERROR" | "WARNING";
  code: string;
  message: string;
}

export interface ImportPreviewRow {
  rowNumber: number;
  outcome: ImportRowOutcome;
  values: Record<string, string | number | boolean | string[] | null>;
  resolution?: string;
}

export interface ImportPreviewSheet {
  sheetId: string;
  sheetName: string;
  // Milestone A payloads (formatVersion 2) carry the owning workbook type
  // and the column labels; Import-I payloads (formatVersion 1) do not.
  workbookType?: string;
  columns?: { key: string; header: string }[];
  rows: ImportPreviewRow[];
  counts: Record<ImportRowOutcome, number>;
}

export interface ImportJobSummary {
  id: string;
  propertyId: string | null;
  businessUnitId: string | null;
  workbookType: string;
  templateVersion: string;
  includedWorkbookTypes: string[];
  initiatedByUserId: string;
  status: ImportJobStatus;
  fileName: string;
  fileSizeBytes: number;
  totalRows: number;
  createRows: number;
  duplicateRows: number;
  errorRows: number;
  errorCount: number;
  warningCount: number;
  expiresAt: string;
  createdAt: string;
  confirmedAt?: string | null;
  completedAt?: string | null;
  property: { name: string } | null;
}

export interface ImportJobDetail extends ImportJobSummary {
  previewPayload: {
    formatVersion: 1 | 2;
    workbookType: string;
    templateVersion: string;
    sections?: { workbookType: string; templateVersion: string }[];
    validatedAt: string;
    sheets: ImportPreviewSheet[];
  } | null;
  issues: ImportIssue[];
  // Null until the job is confirmed; then one entry per row.
  execution?: ImportExecutionSummary | null;
}

function withProperty(path: string, propertyId: string | undefined): string {
  if (!propertyId) return path;
  return `${path}${path.includes("?") ? "&" : "?"}propertyId=${encodeURIComponent(propertyId)}`;
}

export function getImportCatalog(propertyId?: string) {
  return api.get<ImportCatalog>(withProperty("/imports/templates", propertyId));
}

export function listImportJobs(propertyId?: string) {
  return api.get<ImportJobSummary[]>(withProperty("/imports/jobs", propertyId));
}

export function getImportJob(id: string, propertyId?: string) {
  return api.get<ImportJobDetail>(
    withProperty(`/imports/jobs/${encodeURIComponent(id)}`, propertyId),
  );
}

// The property travels in the query string (not the multipart body):
// attachPropertyContext resolves it before multer ever reads the file, so
// authorization happens before the upload is accepted.
export function validateImportFile(workbookType: string, file: File, propertyId?: string) {
  const formData = new FormData();
  formData.append("file", file);
  const path =
    workbookType === MASTER_WORKBOOK_ID
      ? "/imports/master/validate"
      : `/imports/${encodeURIComponent(workbookType)}/validate`;
  return api.upload<ImportJobDetail>(withProperty(path, propertyId), formData);
}

async function downloadBinary(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(`${API_URL}${path}`, { credentials: "include" });
  if (!res.ok) {
    let message = "Could not download the file.";
    try {
      const body = await res.json();
      if (typeof body.error === "string") message = body.error;
    } catch {
      /* non-JSON error body — keep the generic message */
    }
    throw new ApiError(res.status, message);
  }
  const disposition = res.headers.get("content-disposition") ?? "";
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadImportTemplate(workbookType: string, propertyId?: string) {
  const path =
    workbookType === MASTER_WORKBOOK_ID
      ? "/imports/master/template"
      : `/imports/templates/${encodeURIComponent(workbookType)}`;
  return downloadBinary(
    withProperty(path, propertyId),
    `${workbookType.toLowerCase()}-template.xlsx`,
  );
}

// Creates the previewed records. Safe to call twice: the server reports the
// job's current state instead of repeating anything. When some rows have
// errors, the server insists on `acknowledgeExcludedRows` (they are left out).
export function confirmImport(jobId: string, options: { acknowledgeExcludedRows?: boolean }, propertyId?: string) {
  return api.post<{ alreadyConfirmed: boolean; job: ImportJobDetail }>(
    withProperty(`/imports/jobs/${encodeURIComponent(jobId)}/confirm`, propertyId),
    { acknowledgeExcludedRows: options.acknowledgeExcludedRows === true },
  );
}

// Explicit continue/retry for an interrupted or partly failed import.
export function resumeImport(jobId: string, propertyId?: string) {
  return api.post<{ job: ImportJobDetail }>(withProperty(`/imports/jobs/${encodeURIComponent(jobId)}/resume`, propertyId), {});
}

export function downloadImportResultsCsv(jobId: string, propertyId?: string) {
  return downloadBinary(
    withProperty(`/imports/jobs/${encodeURIComponent(jobId)}/results.csv`, propertyId),
    "import-result.csv",
  );
}

export function downloadImportIssuesCsv(jobId: string, propertyId?: string) {
  return downloadBinary(
    withProperty(`/imports/jobs/${encodeURIComponent(jobId)}/issues.csv`, propertyId),
    "import-issues.csv",
  );
}
