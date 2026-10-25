import { useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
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
  RotateCcw,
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
  confirmImport,
  downloadImportIssuesCsv,
  downloadImportResultsCsv,
  downloadImportTemplate,
  getImportCatalog,
  getImportJob,
  listImportJobs,
  MASTER_WORKBOOK_ID,
  resumeImport,
  validateImportFile,
  type ImportCatalog,
  type ImportCatalogWorkbook,
  type ImportIssue,
  type ImportJobDetail,
  type ImportJobStatus,
  type ImportPreviewSheet,
  type ImportRowOutcome,
  type ImportRowStatus,
} from "@/lib/api/imports";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/data-import")({
  head: () => ({
    meta: [{ title: "Data Import | Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: DataImportPage,
});

// Import-I / Milestone A / Import-II — the permanent Data Import workspace:
// the 13 business-unit templates plus the master onboarding workbook.
// Everything can be downloaded, uploaded, validated and previewed row by
// row. Confirming (creating records) is offered ONLY where the server says
// the workbook can execute (catalog readiness.execution — today
// Accommodation); the page never decides that itself. Which workbooks a
// user can use is decided server-side (permission + business unit +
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
  IMPORTING: { label: "Importing… (can be continued)", variant: "neutral" },
  COMPLETED: { label: "Imported", variant: "success" },
  COMPLETED_WITH_ERRORS: { label: "Imported with some rows left out", variant: "error" },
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
  const navItems = useNavForRole();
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
        <AlertTitle>Check first, then import</AlertTitle>
        <AlertDescription className="text-subtle">
          Uploading a file checks it and shows, row by row, what would be created, skipped, or needs
          fixing — nothing is created by checking. For the <strong className="font-semibold text-ink">Accommodation</strong>{" "}
          template (room types and rooms) you can then confirm and create the records. Every other
          template can be filled in and checked, but importing it is not available yet.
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
              propertyId={filterPropertyId}
              onJobUpdated={(job) => {
                queryClient.setQueryData(["import-job", job.id, filterPropertyId ?? "all"], job);
                void queryClient.invalidateQueries({ queryKey: ["import-jobs"] });
                // What the import created is real inventory: refresh every list and the setup progress that read it.
                void queryClient.invalidateQueries({ queryKey: ["rooms"] });
                void queryClient.invalidateQueries({ queryKey: ["room-types"] });
                void queryClient.invalidateQueries({ queryKey: ["accommodation"] });
              }}
            />
          ) : null}
        </Panel>
      </div>

      <div className="mt-6">
        <Panel title="Import history">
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
            <div className="relative overflow-x-auto">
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
            When you confirm an Accommodation import, the file is checked <em>again</em> against
            your live data first, and only rows that are still valid are created. Existing rooms are
            never changed. If something went wrong part-way, nothing half-finished is left behind
            and you can continue from where it stopped.
          </li>
          <li>
            Imported rooms are ordinary rooms. If one was added by mistake, remove it from
            Accommodation Units — a room that already has reservations cannot be deleted; mark it
            Out of Service instead.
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
          // The label can be long ("Master onboarding workbook"); let it wrap on a 375px phone
          // instead of being clipped by the panel.
          className="h-auto max-w-full whitespace-normal py-2 text-left"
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

const ROW_RESULT_META: Record<ImportRowStatus, { label: string; variant: "success" | "neutral" | "error" | "warning" }> = {
  SUCCEEDED: { label: "Created", variant: "success" },
  SKIPPED_DUPLICATE: { label: "Already existed", variant: "neutral" },
  EXCLUDED: { label: "Not imported", variant: "warning" },
  FAILED: { label: "Failed", variant: "error" },
  PENDING: { label: "Not yet done", variant: "neutral" },
};

function JobPreview({
  job,
  workbook,
  propertyId,
  onJobUpdated,
}: {
  job: ImportJobDetail;
  workbook: ImportCatalogWorkbook | undefined;
  propertyId: string | undefined;
  onJobUpdated: (job: ImportJobDetail) => void;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  // Whether this workbook can create records is the SERVER's answer
  // (catalog readiness.execution); the page never decides that itself.
  const canExecute = Boolean(workbook?.readiness?.execution) && job.workbookType !== MASTER_WORKBOOK_ID;

  const confirm = useMutation({
    mutationFn: () => confirmImport(job.id, { acknowledgeExcludedRows: acknowledged }, propertyId),
    onSuccess: ({ job: updated, alreadyConfirmed }) => {
      onJobUpdated(updated);
      if (alreadyConfirmed) toast.info("This import was already confirmed. Showing its result.");
      else if (updated.status === "COMPLETED") toast.success("Imported. The records now exist.");
      else toast.warning("Imported, but some rows were left out or failed — see the result below.");
    },
    onError: (error) => toast.error(errorMessage(error, "Could not import. Nothing was changed.")),
  });
  const resume = useMutation({
    mutationFn: () => resumeImport(job.id, propertyId),
    onSuccess: ({ job: updated }) => {
      onJobUpdated(updated);
      toast.success(updated.status === "COMPLETED" ? "Finished. Every row is now imported." : "Continued. See the updated result below.");
    },
    onError: (error) => toast.error(errorMessage(error, "Could not continue the import.")),
  });

  const execution = job.execution ?? null;
  const executed = job.status === "IMPORTING" || job.status === "COMPLETED" || job.status === "COMPLETED_WITH_ERRORS";
  const retryable = execution ? execution.counts.FAILED > 0 || execution.counts.PENDING > 0 : false;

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
        <div className="space-y-3 rounded-lg border border-hairline bg-surface-secondary p-4" data-testid="confirm-import">
          <p className="flex items-start gap-2 text-sm text-subtle">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <span>
              The file was checked — it has <strong className="font-semibold text-ink">not</strong> been imported yet.
            </span>
          </p>
          {!canExecute ? (
            <p className="text-sm text-subtle">
              Importing this kind of file is not available yet. You can fix and re-check it now, so it is ready when it is.
            </p>
          ) : job.createRows === 0 ? (
            <p className="text-sm text-subtle">
              There is nothing new to import: everything valid in this file already exists, and existing records are never changed.
            </p>
          ) : (
            <>
              {job.errorRows > 0 && (
                <label className="flex items-start gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4"
                    checked={acknowledged}
                    onChange={(e) => setAcknowledged(e.target.checked)}
                  />
                  <span>
                    {job.errorRows} {job.errorRows === 1 ? "row has" : "rows have"} errors and will be{" "}
                    <strong>left out</strong>. Import the {job.createRows} valid {job.createRows === 1 ? "row" : "rows"} anyway.
                  </span>
                </label>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={() => confirm.mutate()} disabled={confirm.isPending || (job.errorRows > 0 && !acknowledged)}>
                  {confirm.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Import {job.createRows} new{" "}
                  {job.createRows === 1 ? "record" : "records"}
                </Button>
                <span className="text-xs text-subtle">
                  We check the file again against your live data just before creating anything.
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {executed && execution && (
        <div className="space-y-4" data-testid="import-result">
          <Alert variant={job.status === "COMPLETED" ? "default" : "destructive"}>
            {job.status === "COMPLETED" ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            <AlertTitle>
              {job.status === "COMPLETED"
                ? `Imported — ${execution.counts.SUCCEEDED} ${execution.counts.SUCCEEDED === 1 ? "record" : "records"} created`
                : job.status === "IMPORTING"
                  ? "Import not finished"
                  : "Imported, with some rows left out"}
            </AlertTitle>
            <AlertDescription className="text-subtle">
              {job.status === "IMPORTING"
                ? "It stopped before every row was done. Nothing is half-saved, and continuing will not repeat anything that was already created."
                : job.status === "COMPLETED"
                  ? "These records now exist and appear in your normal screens."
                  : "Rows with errors were never written. Fix them in your file and upload it again; rooms that now exist are skipped, not duplicated."}
            </AlertDescription>
          </Alert>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Created" value={execution.counts.SUCCEEDED} tone="success" />
            <Stat label="Already existed" value={execution.counts.SKIPPED_DUPLICATE} />
            <Stat label="Not imported (errors)" value={execution.counts.EXCLUDED} tone={execution.counts.EXCLUDED > 0 ? "error" : undefined} />
            <Stat label="Failed" value={execution.counts.FAILED} tone={execution.counts.FAILED > 0 ? "error" : undefined} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link to="/dashboard/accommodation/units">View in Accommodation Units</Link>
            </Button>
            <Button
              variant="outline"
              onClick={() => downloadImportResultsCsv(job.id, propertyId).catch((e) => toast.error(errorMessage(e, "Download failed")))}
            >
              <Download /> Result (.csv)
            </Button>
            {retryable && (
              <Button variant="outline" onClick={() => resume.mutate()} disabled={resume.isPending}>
                {resume.isPending ? <Loader2 className="animate-spin" /> : <RotateCcw />}{" "}
                {job.status === "IMPORTING" ? "Continue import" : "Retry failed rows"}
              </Button>
            )}
          </div>
          <div className="max-h-80 overflow-auto rounded-md border border-hairline">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Worksheet</TableHead>
                  <TableHead className="w-16">Row</TableHead>
                  <TableHead>Record</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead className="hidden md:table-cell">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {execution.rows.map((r) => (
                  <TableRow key={`${r.sheetId}:${r.rowNumber}`}>
                    <TableCell className="whitespace-nowrap text-sm">{r.sheetName}</TableCell>
                    <TableCell className="text-sm tabular-nums">{r.rowNumber}</TableCell>
                    <TableCell className="text-sm font-medium">{r.label}</TableCell>
                    <TableCell>
                      <Badge variant={ROW_RESULT_META[r.status].variant}>{ROW_RESULT_META[r.status].label}</Badge>
                    </TableCell>
                    <TableCell className="hidden max-w-[28rem] text-sm text-subtle md:table-cell">{r.errorMessage ?? ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {execution.rowsTruncated && (
            <p className="text-xs text-subtle">Showing the first {execution.rows.length} rows. Download the result (.csv) for all of them.</p>
          )}
        </div>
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
