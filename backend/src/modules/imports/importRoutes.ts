import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { checkMasterAccess, checkWorkbookAccess, type ImportActor } from "./importAuthorization.js";
import {
  getImportJob,
  ImportJobNotFoundError,
  issuesToCsv,
  listImportIssues,
  listImportJobs,
  runImportValidation,
  runMasterValidation,
} from "./importJobService.js";
import {
  IMPORT_LIMITS,
  IMPORT_WORKBOOKS,
  MASTER_LIMITS,
  MASTER_TEMPLATE_VERSION,
  findWorkbook,
  isAvailableWorkbook,
  type AvailableWorkbookDef,
} from "./importRegistry.js";
import { generateMasterTemplate, generateTemplate, masterTemplateFileName, templateFileName } from "./importTemplate.js";

// Import-I / Milestone A HTTP surface — template catalog/download (each of
// the 13 workbooks plus the master onboarding workbook), upload-to-
// validate, and preview/history retrieval. There is deliberately NO
// confirm/execute endpoint: nothing here creates operational records.
//
// Platform-level (mounted in server.ts like inventory/suppliers), not
// wrapped in a single Business Unit's gateRouter — the catalog spans many
// units, so the BU entitlement check is done per workbook, server-side, by
// checkWorkbookAccess on every request. Every route runs requireAuth then
// attachPropertyContext (branch isolation + tenant ownership of any
// requested propertyId) before anything else.

const router = Router();

function actorFrom(req: Request): ImportActor {
  return {
    tenantId: req.auth!.tenantId,
    userId: req.auth!.userId,
    role: req.auth!.role,
    contextPropertyId: req.propertyContext?.propertyId,
  };
}

// --------------------------------------------------------------------------
// GET /imports/templates — the catalog, with per-caller availability.
// Workbook types are static product information; nothing tenant-specific
// is revealed beyond "can you use it here".
// --------------------------------------------------------------------------
router.get(
  "/imports/templates",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const actor = actorFrom(req);
    const workbooks = [];
    for (const wb of IMPORT_WORKBOOKS) {
      const access = await checkWorkbookAccess(actor, wb, { requireAvailable: true });
      workbooks.push({
        id: wb.id,
        displayName: wb.displayName,
        description: wb.description,
        scope: wb.scope,
        businessUnitId: wb.businessUnitId,
        availability: wb.availability,
        unavailableReason: wb.unavailableReason ?? null,
        worksheets: wb.plannedWorksheets,
        templateVersion: wb.templateVersion ?? null,
        // Ready for data entry / validation / execution (creating records).
        // execution is false for every workbook in Milestone A.
        readiness: wb.readiness,
        canUse: access.allowed,
        denialReason: access.allowed ? null : access.reason,
        denialMessage: access.allowed ? null : access.message,
        columns: isAvailableWorkbook(wb)
          ? wb.sheets.map((s) => ({
              sheet: s.name,
              columns: s.columns.map((c) => ({ header: c.header, required: c.required, description: c.description })),
            }))
          : [],
      });
    }
    const master = await checkMasterAccess(actor);
    res.json({
      limits: { maxUploadBytes: IMPORT_LIMITS.maxUploadBytes, maxDataRows: IMPORT_LIMITS.maxDataRowsPerJob, retentionDays: IMPORT_LIMITS.previewRetentionDays },
      propertyId: req.propertyContext?.propertyId ?? null,
      workbooks,
      // The master onboarding workbook: exactly the sections this caller
      // could use individually at the selected property.
      master: {
        templateVersion: MASTER_TEMPLATE_VERSION,
        readiness: { dataEntry: true, validation: true, execution: false },
        canUse: master.allowed,
        sections: master.allowed ? master.sections.map((s) => s.id) : [],
        denialReason: master.allowed ? null : master.reason,
        denialMessage: master.allowed ? null : master.message,
        limits: { maxUploadBytes: MASTER_LIMITS.maxUploadBytes, maxDataRows: MASTER_LIMITS.maxDataRowsPerJob, maxDataRowsPerSheet: MASTER_LIMITS.maxDataRowsPerSheet },
      },
    });
  }),
);

// --------------------------------------------------------------------------
// GET /imports/master/template — the master onboarding workbook for the
// selected property, containing only the sections this caller may use.
// --------------------------------------------------------------------------
router.get(
  "/imports/master/template",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const actor = actorFrom(req);
    const access = await checkMasterAccess(actor);
    if (!access.allowed) {
      res.status(access.status).json({ error: access.message });
      return;
    }
    const context = await withTenant(actor.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: actor.tenantId }, select: { name: true } });
      const property = await tx.property.findFirst({ where: { id: access.propertyId }, select: { name: true } });
      return { organizationName: tenant?.name ?? "Your organization", propertyName: property?.name ?? null };
    });
    const buffer = await generateMasterTemplate(access.sections, context);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${masterTemplateFileName()}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buffer);
  }),
);

// --------------------------------------------------------------------------
// GET /imports/templates/:workbookType — download the .xlsx template.
// --------------------------------------------------------------------------
router.get(
  "/imports/templates/:workbookType",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const actor = actorFrom(req);
    const workbook = findWorkbook(req.params.workbookType);
    const access = await checkWorkbookAccess(actor, workbook);
    if (!access.allowed) {
      res.status(access.status).json({ error: access.message });
      return;
    }
    const wb = workbook as AvailableWorkbookDef;
    const context = await withTenant(actor.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: actor.tenantId }, select: { name: true } });
      const property = access.propertyId ? await tx.property.findFirst({ where: { id: access.propertyId }, select: { name: true } }) : null;
      return { organizationName: tenant?.name ?? "Your organization", propertyName: property?.name ?? null };
    });
    const buffer = await generateTemplate(wb, context);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${templateFileName(wb)}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buffer);
  }),
);

// --------------------------------------------------------------------------
// POST /imports/:workbookType/validate — upload a filled template and get a
// validation preview. Authorization (permission, BU, property) runs BEFORE
// multer reads a single byte of the file body.
// --------------------------------------------------------------------------
const uploadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });

const upload = multer({
  storage: multer.memoryStorage(), // never written to disk; nothing to clean up, nothing another process can reach
  limits: { fileSize: IMPORT_LIMITS.maxUploadBytes, files: 1, fields: 2, parts: 3, fieldSize: 1024, fieldNameSize: 64 },
});

async function authorizeUpload(req: Request, res: Response, next: NextFunction) {
  const actor = actorFrom(req);
  const workbook = findWorkbook(req.params.workbookType);
  const access = await checkWorkbookAccess(actor, workbook);
  if (!access.allowed) {
    res.status(access.status).json({ error: access.message });
    return;
  }
  res.locals.importWorkbook = workbook;
  res.locals.importPropertyId = access.propertyId;
  next();
}

function receiveFile(req: Request, res: Response, next: NextFunction) {
  upload.single("file")(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({ error: `This file is larger than the ${Math.round(IMPORT_LIMITS.maxUploadBytes / 1024 / 1024)} MB import limit.` });
        return;
      }
      res.status(400).json({ error: "Upload exactly one .xlsx file in the \"file\" field." });
      return;
    }
    next(err);
  });
}

// The master workbook: authorized (property + the caller's usable
// sections) before multer reads the body, exactly like an individual one.
// Declared before /imports/:workbookType/validate so "master" is never
// treated as a workbook id.
async function authorizeMasterUpload(req: Request, res: Response, next: NextFunction) {
  const access = await checkMasterAccess(actorFrom(req));
  if (!access.allowed) {
    res.status(access.status).json({ error: access.message });
    return;
  }
  res.locals.importMasterSections = access.sections;
  res.locals.importPropertyId = access.propertyId;
  next();
}

router.post(
  "/imports/master/validate",
  requireAuth,
  attachPropertyContext,
  uploadLimiter,
  asyncHandler(authorizeMasterUpload),
  receiveFile,
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "Choose an .xlsx file to upload." });
      return;
    }
    const actor = actorFrom(req);
    const jobId = await runMasterValidation(actor, res.locals.importMasterSections as AvailableWorkbookDef[], res.locals.importPropertyId as string, {
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      size: req.file.size,
    });
    const job = await getImportJob(actor, jobId);
    res.status(201).json(job);
  }),
);

router.post(
  "/imports/:workbookType/validate",
  requireAuth,
  attachPropertyContext,
  uploadLimiter,
  asyncHandler(authorizeUpload),
  receiveFile,
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "Choose an .xlsx file to upload." });
      return;
    }
    const actor = actorFrom(req);
    const jobId = await runImportValidation(actor, res.locals.importWorkbook as AvailableWorkbookDef, res.locals.importPropertyId as string | null, {
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      size: req.file.size,
    });
    const job = await getImportJob(actor, jobId);
    res.status(201).json(job);
  }),
);

// --------------------------------------------------------------------------
// History / preview / issues — re-authorized on every request.
// --------------------------------------------------------------------------
router.get(
  "/imports/jobs",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const limit = z.coerce.number().int().min(1).max(100).catch(50).parse(req.query.limit);
    res.json(await listImportJobs(actorFrom(req), limit));
  }),
);

function notFound(res: Response) {
  res.status(404).json({ error: "Import not found" });
}

router.get(
  "/imports/jobs/:id",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    try {
      res.json(await getImportJob(actorFrom(req), req.params.id));
    } catch (error) {
      if (error instanceof ImportJobNotFoundError) return notFound(res);
      throw error;
    }
  }),
);

router.get(
  "/imports/jobs/:id/issues",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const severity = req.query.severity === "ERROR" || req.query.severity === "WARNING" ? req.query.severity : undefined;
    try {
      res.json(await listImportIssues(actorFrom(req), req.params.id, { severity }));
    } catch (error) {
      if (error instanceof ImportJobNotFoundError) return notFound(res);
      throw error;
    }
  }),
);

router.get(
  "/imports/jobs/:id/issues.csv",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    try {
      const issues = await listImportIssues(actorFrom(req), req.params.id);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="import-issues-${req.params.id.replace(/[^a-zA-Z0-9_-]/g, "")}.csv"`);
      res.setHeader("Cache-Control", "no-store");
      res.send(issuesToCsv(issues));
    } catch (error) {
      if (error instanceof ImportJobNotFoundError) return notFound(res);
      throw error;
    }
  }),
);

export default router;
