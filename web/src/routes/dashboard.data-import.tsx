import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  ShieldCheck,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { PageSpinner, PanelSpinner } from "@/components/shared/LoadingState";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { ApiError } from "@/lib/api/client";
import {
  downloadImportIssuesCsv,
  downloadImportTemplate,
  getImportCatalog,
  getImportJob,
  listImportJobs,
  MASTER_WORKBOOK_ID,
  validateImportFile,
  type ImportCatalog,
  type ImportCatalogWorkbook,
  type ImportIssue,
  type ImportJobDetail,
  type ImportJobStatus,
  type ImportPreviewSheet,
  type ImportRowOutcome,
} from "@/lib/api/imports";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/data-import")({
  head: () => ({
    meta: [{ title: "Data Import | Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: DataImportPage,
});

// Import-I / Milestone A — the permanent Data Import workspace: the 13
// business-unit templates plus the master onboarding workbook. This phase
// supports template download, upload, validation, and a row-by-row
// preview ONLY.
// There is deliberately no "Import now" action anywhere on this page:
// nothing here creates, changes, or deletes hotel records. Which workbooks
// a user can use is decided server-side (permission + business unit +
// property) and simply reflected here.

const OUTCOME_META: Record<
  ImportRowOutcome,
  { label: string; variant: "success" | "neutral" | "error" | "warning" }
> = {
  WOULD_CREATE: { label: "Would create", variant: "success" },
  DUPLICATE_SKIP: { label: "Already exists — would skip", variant: "neutral" },
  INVALID: { label: "Needs fixing", variant: "error" },
  AMBIGUOUS_REFERENCE: { label: "Ambiguous reference", variant: "warning" },
  MISSING_DEPENDENCY: { label: "Missing dependency", variant: "warning" },
};

const STATUS_META: Record<
  ImportJobStatus,
  { label: string; variant: "success" | "error" | "neutral" }
> = {
  VALIDATED: { label: "Validated · not imported", variant: "success" },
  FAILED: { label: "File rejected", variant: "error" },
  EXPIRED: { label: "Preview expired", variant: "neutral" },
};

// Import-I payloads (formatVersion 1) carry no column labels, so their two
// Accommodation sheets keep this fallback. Milestone A payloads carry
// sheet.columns from the server registry and never use it.
const PREVIEW_KEYS: Record<string, string[]> = {
  ROOM_TYPES: ["name", "basePrice", "category", "maxAdults", "maxChildren"],
  ROOMS: ["label", "roomTypeName", "floor", "wing"],
};
const KEY_LABELS: Record<string, string> = {
  name: "Room Type Name",
  basePrice: "Nightly Rate (KSh)",
  category: "Category",
  maxAdults: "Max Adults",
  maxChildren: "Max Children",
  label: "Room Label",
  roomTypeName: "Room Type Name",
  floor: "Floor",
  wing: "Wing",
};

// The master onboarding workbook, presented as one more entry in the
// template list. Its sections are exactly the workbooks the server says
// this user may use at the selected property.
function masterEntry(catalog: ImportCatalog): ImportCatalogWorkbook {
  const names = catalog.master.sections.map(
    (id) => catalog.workbooks.find((w) => w.id === id)?.displayName ?? id,
  );
  return {
    id: MASTER_WORKBOOK_ID,
    displayName: "Master onboarding workbook",
    description: "Every business unit you can manage here, in one file.",
    scope: "PROPERTY",
    businessUnitId: null,
    availability: "AVAILABLE",
    unavailableReason: null,
    worksheets: names.length > 0 ? names : ["All of your sections"],
    templateVersion: catalog.master.templateVersion,
    readiness: catalog.master.readiness,
    canUse: catalog.master.canUse,
    denialReason: catalog.master.denialReason,
    denialMessage: catalog.master.denialMessage,
    columns: [],
  };
}

function formatValue(value: unknown): string {
  if (Array.isArray(value)) return value.join("; ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError || error instanceof Error ? error.message : fallback;
}

function DataImportPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { properties, filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();
  const [selectedWorkbookId, setSelectedWorkbookId] = useState<string | null>(null);
  const [openJobId, setOpenJobId] = useState<string | null>(null);

  const catalog = useQuery({
    queryKey: ["import-catalog", filterPropertyId ?? "all"],
    queryFn: () => getImportCatalog(filterPropertyId),
    enabled: isReady,
  });
  const history = useQuery({
    queryKey: ["import-jobs", filterPropertyId ?? "all"],
    queryFn: () => listImportJobs(filterPropertyId),
    enabled: isReady,
  });
  const openJob = useQuery({
    queryKey: ["import-job", openJobId, filterPropertyId ?? "all"],
    queryFn: () => getImportJob(openJobId!, filterPropertyId),
    enabled: isReady && Boolean(openJobId),
  });

  const workbooks = useMemo(
    () => (catalog.data ? [masterEntry(catalog.data), ...catalog.data.workbooks] : []),
    [catalog.data],
  );
  const usable = workbooks.filter((w) => w.canUse);
  const needsPropertySelection =
    usable.length === 0 && workbooks.some((w) => w.denialReason === "PROPERTY_REQUIRED");
  const selected = workbooks.find((w) => w.id === selectedWorkbookId) ?? usable[0] ?? null;
  const currentProperty = properties.find(
    (p) => p.id === (catalog.data?.propertyId ?? filterPropertyId),
  );

  if (isLoading || !isReady) return <PageSpinner />;

  return (
    <OpsShell
      brand="Hospitality"
      role={`Data Import · ${user!.email}`}
      items={navItems}
      propertySwitcher
    >
      <PageHeader
        title="Data Import"
        subtitle="Download a template, fill it in, and upload it to check your data before anything is created."
      />

      <Alert className="mt-5 border-gold/40 bg-gold-soft/60">
        <ShieldCheck className="h-4 w-4" />
        <AlertTitle>Validation and preview only</AlertTitle>
        <AlertDescription className="text-subtle">
          Uploading a file checks it and shows, row by row, what would be created, skipped, or needs
          fixing. No records of any kind — rooms, menus, staff, suppliers, stock, or anything else —
          are created or changed in this phase. Every template is ready for data entry and
          validation; importing (creating records) is not available yet.
        </AlertDescription>
      </Alert>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel title="1 · Choose a template">
          {catalog.isLoading ? (
            <PanelSpinner />
          ) : catalog.isError ? (
            <ErrorState
              title="Could not load templates"
              description={errorMessage(catalog.error, "Try again.")}
              onRetry={() => catalog.refetch()}
            />
          ) : (
            <WorkbookList
              workbooks={workbooks}
              selectedId={selected?.id ?? null}
              onSelect={setSelectedWorkbookId}
            />
          )}
        </Panel>

        <Panel title="2 · Download, fill in, upload">
          {catalog.isLoading ? (
            <PanelSpinner />
          ) : !selected || !selected.canUse ? (
            <EmptyState
              icon={FileSpreadsheet}
              title={
                needsPropertySelection
                  ? "Select a property first"
                  : usable.length === 0
                    ? "No templates available to you here"
                    : "Choose an available template"
              }
              description={
                needsPropertySelection
                  ? "Imports are bound to one property. Choose it in the property switcher at the top of the page."
                  : usable.length === 0
                    ? "Templates appear when the matching business unit is active for the selected property and your role can manage that data."
                    : "Pick one of the available templates on the left."
              }
            />
          ) : (
            <UploadStep
              workbook={selected}
              propertyName={currentProperty?.name ?? null}
              needsProperty={
                selected.scope === "PROPERTY" && !filterPropertyId && properties.length > 1
              }
              propertyId={filterPropertyId}
              maxBytes={
                selected.id === MASTER_WORKBOOK_ID
                  ? catalog.data!.master.limits.maxUploadBytes
                  : catalog.data!.limits.maxUploadBytes
              }
              maxRows={
                selected.id === MASTER_WORKBOOK_ID
                  ? catalog.data!.master.limits.maxDataRows
                  : catalog.data!.limits.maxDataRows
              }
              onValidated={(job) => {
                setOpenJobId(job.id);
                queryClient.setQueryData(["import-job", job.id, filterPropertyId ?? "all"], job);
                queryClient.invalidateQueries({ queryKey: ["import-jobs"] });
              }}
            />
          )}
        </Panel>
      </div>

      <div className="mt-6">
        <Panel
          title="3 · Validation preview"
          action={
            openJob.data && openJob.data.issues.length > 0 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadImportIssuesCsv(openJob.data!.id, filterPropertyId).catch((e) =>
                    toast.error(errorMessage(e, "Download failed")),
                  )
                }
              >
                <Download /> Issues (.csv)
              </Button>
            ) : undefined
          }
        >
          {!openJobId ? (
            <EmptyState
              icon={UploadCloud}
              title="No file validated yet"
              description="Upload a filled-in template above, or open a previous validation from the history below."
            />
          ) : openJob.isLoading ? (
            <PanelSpinner />
          ) : openJob.isError ? (
            <ErrorState
              title="Could not open this validation"
              description={errorMessage(
                openJob.error,
                "It may have been removed or you may no longer have access.",
              )}
            />
          ) : openJob.data ? (
            <JobPreview
              job={openJob.data}
              workbook={workbooks.find((w) => w.id === openJob.data!.workbookType)}
            />
          ) : null}
        </Panel>
      </div>

      <div className="mt-6">
        <Panel title="Validation history">
          {history.isLoading ? (
            <PanelSpinner />
          ) : history.isError ? (
            <ErrorState
              description={errorMessage(history.error, "Try again.")}
              onRetry={() => history.refetch()}
            />
          ) : (history.data ?? []).length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No validations yet"
              description="Every file you validate is listed here so you can reopen its preview."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Template</TableHead>
                    <TableHead className="hidden md:table-cell">Property</TableHead>
                    <TableHead className="hidden sm:table-cell">File</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead className="text-right">Rows</TableHead>
                    <TableHead className="sr-only">Open</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.data!.map((job) => (
                    <TableRow
                      key={job.id}
                      data-state={job.id === openJobId ? "selected" : undefined}
                    >
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDate(job.createdAt)}
                      </TableCell>
                      <TableCell className="text-sm">
                        {workbooks.find((w) => w.id === job.workbookType)?.displayName ??
                          job.workbookType}
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">
                        {job.property?.name ?? "Organization-wide"}
                      </TableCell>
                      <TableCell
                        className="hidden max-w-[16rem] truncate text-sm sm:table-cell"
                        title={job.fileName}
                      >
                        {job.fileName}
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_META[job.status].variant}>
                          {STATUS_META[job.status].label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums">
                        {job.status === "FAILED" ? "—" : `${job.createRows}/${job.totalRows}`}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => setOpenJobId(job.id)}>
                          Open
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Panel>
      </div>

      <section className="mt-6 rounded-xl border border-hairline bg-surface-secondary p-5">
        <h2 className="flex items-center gap-2 font-display text-lg tracking-[0.02em] text-ink">
          <Info className="h-4 w-4 text-gold-dark" /> What happens next
        </h2>
        <ul className="mt-3 grid gap-2 text-sm text-subtle sm:grid-cols-2">
          <li>
            Fix any rows marked “Needs fixing”, “Ambiguous reference”, or “Missing dependency” in
            your file, then upload it again.
          </li>
          <li>
            Rows marked “Already exists” are never overwritten — existing records stay exactly as
            they are.
          </li>
          <li>
            Importing (actually creating records) will arrive in a later release. When it does, your
            file will be validated again against the live data and you will be asked to confirm
            before anything is created.
          </li>
          <li>
            Previews are kept for {catalog.data?.limits.retentionDays ?? 7} days; after that the
            stored rows are removed and you can simply upload again.
          </li>
        </ul>
      </section>
    </OpsShell>
  );
}

function WorkbookList({
  workbooks,
  selectedId,
  onSelect,
}: {
  workbooks: ImportCatalogWorkbook[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const ordered = useMemo(
    () =>
      [...workbooks].sort(
        (a, b) =>
          Number(b.canUse) - Number(a.canUse) ||
          Number(a.availability === "COMING_LATER") - Number(b.availability === "COMING_LATER"),
      ),
    [workbooks],
  );
  return (
    <ul className="divide-y divide-hairline">
      {ordered.map((w) => {
        const comingLater = w.availability === "COMING_LATER";
        const active = w.id === selectedId;
        return (
          <li key={w.id}>
            <button
              type="button"
              disabled={!w.canUse}
              onClick={() => onSelect(w.id)}
              aria-pressed={active}
              className={`flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                active
                  ? "bg-primary-wash"
                  : w.canUse
                    ? "hover:bg-surface-subtle"
                    : "cursor-default opacity-70"
              }`}
            >
              <FileSpreadsheet
                className={`mt-0.5 h-4 w-4 shrink-0 ${w.canUse ? "text-primary" : "text-text-faint"}`}
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ink">{w.displayName}</span>
                  {comingLater ? (
                    <Badge variant="neutral">Coming later</Badge>
                  ) : w.canUse ? (
                    <Badge variant="success">Available</Badge>
                  ) : (
                    <Badge variant="warning">Not available here</Badge>
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-subtle">
                  {w.worksheets.join(" → ")}
                  {!comingLater && !w.canUse && w.denialMessage ? ` · ${w.denialMessage}` : ""}
                </span>
                {!comingLater && (
                  <span className="mt-1 block text-[11px] text-subtle">
                    Data entry: {w.readiness?.dataEntry ? "ready" : "not yet"} · Validation:{" "}
                    {w.readiness?.validation ? "ready" : "not yet"} · Import:{" "}
                    {w.readiness?.execution ? "ready" : "not yet"}
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function UploadStep({
  workbook,
  propertyName,
  needsProperty,
  propertyId,
  maxBytes,
  maxRows,
  onValidated,
}: {
  workbook: ImportCatalogWorkbook;
  propertyName: string | null;
  needsProperty: boolean;
  propertyId: string | undefined;
  maxBytes: number;
  maxRows: number;
  onValidated: (job: ImportJobDetail) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [downloading, setDownloading] = useState(false);

  const validate = useMutation({
    mutationFn: () => validateImportFile(workbook.id, file!, propertyId),
    onSuccess: (job) => {
      onValidated(job);
      if (job.status === "FAILED") toast.error("The file was rejected — see the preview for why.");
      else toast.success("Validated. Nothing was imported — review the preview below.");
    },
    onError: (e) => toast.error(errorMessage(e, "Validation failed.")),
  });

  const tooBig = file !== null && file.size > maxBytes;

  return (
    <div className="space-y-5 p-5">
      <div className="rounded-lg border border-hairline bg-card px-4 py-3 text-sm">
        <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-gold-dark">
          Importing into
        </div>
        <div className="mt-1 font-medium text-ink">
          {workbook.scope === "PROPERTY"
            ? needsProperty
              ? "No property selected"
              : (propertyName ?? "Your property")
            : "Whole organization"}
        </div>
        {needsProperty && (
          <p className="mt-1 text-xs text-warning">
            Select a property in the switcher at the top before downloading or uploading.
          </p>
        )}
        <p className="mt-1 text-xs text-subtle">
          The property always comes from your sign-in and selection here — never from the file.
        </p>
      </div>

      <div>
        <Button
          variant="outline"
          disabled={needsProperty || downloading}
          onClick={async () => {
            setDownloading(true);
            try {
              await downloadImportTemplate(workbook.id, propertyId);
            } catch (e) {
              toast.error(errorMessage(e, "Could not download the template."));
            } finally {
              setDownloading(false);
            }
          }}
        >
          {downloading ? <Loader2 className="animate-spin" /> : <Download />} Download{" "}
          {workbook.displayName} template
        </Button>
        <p className="mt-2 text-xs text-subtle">
          {workbook.id === MASTER_WORKBOOK_ID
            ? `Sections included: ${workbook.worksheets.join(", ")}. Leave any sheet empty if it doesn't apply.`
            : `Fill in ${workbook.worksheets.join(", then ")}.`}{" "}
          Required columns end with “*”. Read the START HERE sheet first.
        </p>
      </div>

      <div>
        <label
          htmlFor="import-file"
          className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-hairline bg-surface-secondary px-4 py-6 text-center transition-colors hover:border-primary/40 focus-within:ring-2 focus-within:ring-ring"
        >
          <UploadCloud className="h-6 w-6 text-primary" />
          <span className="text-sm font-medium text-ink">
            {file ? file.name : "Choose your filled-in .xlsx file"}
          </span>
          <span className="text-xs text-subtle">
            .xlsx only · up to {Math.round(maxBytes / 1024 / 1024)} MB · up to {maxRows} rows · no
            formulas
          </span>
          <input
            ref={inputRef}
            id="import-file"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        {tooBig && (
          <p className="mt-2 text-xs text-error">
            This file is larger than the {Math.round(maxBytes / 1024 / 1024)} MB limit.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={!file || tooBig || needsProperty || validate.isPending}
          onClick={() => validate.mutate()}
        >
          {validate.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
          {validate.isPending ? "Checking your file…" : "Validate file"}
        </Button>
        {file && !validate.isPending && (
          <Button
            variant="ghost"
            onClick={() => {
              setFile(null);
              if (inputRef.current) inputRef.current.value = "";
            }}
          >
            Clear
          </Button>
        )}
      </div>
    </div>
  );
}

function JobPreview({
  job,
  workbook,
}: {
  job: ImportJobDetail;
  workbook: ImportCatalogWorkbook | undefined;
}) {
  // A rejected file has no row preview, so every issue is shown here;
  // otherwise only file/header-level issues (row-level ones sit in the
  // per-sheet tables below).
  const fileIssues =
    job.status === "FAILED"
      ? job.issues
      : job.issues.filter((i) => i.rowNumber === null || i.rowNumber === 1);
  const sheets = job.previewPayload?.sheets ?? [];

  return (
    <div className="space-y-5 p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Badge variant={STATUS_META[job.status].variant}>{STATUS_META[job.status].label}</Badge>
        <span className="text-sm text-subtle">
          {workbook?.displayName ?? job.workbookType} · {job.fileName} ·{" "}
          {job.property?.name ?? "Organization-wide"} · {formatDate(job.createdAt)}
        </span>
      </div>

      {job.status === "FAILED" && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>This file could not be previewed</AlertTitle>
          <AlertDescription>
            Fix the problems below and upload the file again. Nothing was imported.
          </AlertDescription>
        </Alert>
      )}
      {job.status === "EXPIRED" && (
        <Alert>
          <Clock className="h-4 w-4" />
          <AlertTitle>This preview has expired</AlertTitle>
          <AlertDescription className="text-subtle">
            The stored rows were removed after the retention period. Upload the file again to
            re-validate it.
          </AlertDescription>
        </Alert>
      )}

      {job.status !== "FAILED" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Rows checked" value={job.totalRows} />
          <Stat label="Would create" value={job.createRows} tone="success" />
          <Stat label="Already exist (skip)" value={job.duplicateRows} />
          <Stat
            label="Need attention"
            value={job.errorRows}
            tone={job.errorRows > 0 ? "error" : undefined}
          />
        </div>
      )}

      {job.status === "VALIDATED" && (
        <p className="flex items-start gap-2 text-sm text-subtle">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
          Validated successfully means the file was checked — it has{" "}
          <strong className="font-semibold text-ink">not</strong> been imported.
        </p>
      )}

      {fileIssues.length > 0 && <IssueList title="File and header checks" issues={fileIssues} />}

      {sheets.length > 0 && (
        <Tabs defaultValue={sheets[0].sheetId}>
          <TabsList className="flex-wrap">
            {sheets.map((s) => (
              <TabsTrigger key={s.sheetId} value={s.sheetId}>
                {s.sheetName} ({s.rows.length})
              </TabsTrigger>
            ))}
          </TabsList>
          {sheets.map((s) => (
            <TabsContent key={s.sheetId} value={s.sheetId}>
              <SheetPreview
                sheet={s}
                issues={job.issues.filter(
                  (i) => i.sheetName === s.sheetName && i.rowNumber !== null && i.rowNumber > 1,
                )}
              />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "success" | "error";
}) {
  const color = tone === "success" ? "text-success" : tone === "error" ? "text-error" : "text-ink";
  return (
    <div className="rounded-lg border border-hairline bg-card px-4 py-3">
      <div className="text-xs text-subtle">{label}</div>
      <div className={`mt-1 font-display text-2xl tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

function IssueList({ title, issues }: { title: string; issues: ImportIssue[] }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <ul className="mt-2 space-y-1.5">
        {issues.map((i, idx) => (
          <li key={idx} className="flex items-start gap-2 text-sm">
            {i.severity === "ERROR" ? (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-error" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            )}
            <span className="text-foreground">
              {i.sheetName && (
                <span className="font-medium">
                  {i.sheetName}
                  {i.cellRef ? ` ${i.cellRef}` : ""}:{" "}
                </span>
              )}
              {i.message}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SheetPreview({ sheet, issues }: { sheet: ImportPreviewSheet; issues: ImportIssue[] }) {
  const columns =
    sheet.columns ??
    (PREVIEW_KEYS[sheet.sheetId] ?? Object.keys(sheet.rows[0]?.values ?? {})).map((key) => ({
      key,
      header: KEY_LABELS[key] ?? key,
    }));
  const issuesByRow = new Map<number, ImportIssue[]>();
  for (const i of issues) {
    const list = issuesByRow.get(i.rowNumber!) ?? [];
    list.push(i);
    issuesByRow.set(i.rowNumber!, list);
  }

  if (sheet.rows.length === 0) {
    return (
      <EmptyState
        icon={FileSpreadsheet}
        title={`No rows on ${sheet.sheetName}`}
        description="That worksheet was left empty, which is fine if you have nothing to add there."
      />
    );
  }

  return (
    <div className="mt-3">
      <div className="mb-3 flex flex-wrap gap-2">
        {(Object.keys(OUTCOME_META) as ImportRowOutcome[])
          .filter((o) => sheet.counts[o] > 0)
          .map((o) => (
            <Badge key={o} variant={OUTCOME_META[o].variant}>
              {OUTCOME_META[o].label}: {sheet.counts[o]}
            </Badge>
          ))}
      </div>
      <div className="overflow-x-auto rounded-lg border border-hairline">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14">Row</TableHead>
              <TableHead>Result</TableHead>
              {columns.map((c) => (
                <TableHead key={c.key} className="whitespace-nowrap">
                  {c.header}
                </TableHead>
              ))}
              <TableHead className="min-w-[16rem]">Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sheet.rows.map((r) => (
              <TableRow key={r.rowNumber}>
                <TableCell className="tabular-nums text-subtle">{r.rowNumber}</TableCell>
                <TableCell>
                  <Badge variant={OUTCOME_META[r.outcome].variant} className="whitespace-nowrap">
                    {OUTCOME_META[r.outcome].label}
                  </Badge>
                </TableCell>
                {columns.map(({ key: k }) => (
                  <TableCell key={k} className="whitespace-nowrap text-sm">
                    {r.values[k] === null || r.values[k] === undefined ? (
                      <span className="text-text-faint">—</span>
                    ) : (
                      formatValue(r.values[k])
                    )}
                  </TableCell>
                ))}
                <TableCell className="text-xs">
                  {r.resolution && <div className="text-subtle">{r.resolution}</div>}
                  {(issuesByRow.get(r.rowNumber) ?? []).map((i, idx) => (
                    <div
                      key={idx}
                      className={i.severity === "ERROR" ? "text-error" : "text-warning"}
                    >
                      {i.columnName ? `${i.columnName}: ` : ""}
                      {i.message}
                    </div>
                  ))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
