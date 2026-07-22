import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Request } from "express";

// Local disk today, one folder per tenant — a deliberate stopgap (Render's
// filesystem is wiped on every redeploy, so this does NOT survive a
// production deploy) until a real object-storage provider (Cloudflare R2)
// is set up. Every consumer only ever reads MediaAsset.url, so swapping
// the actual storage later never requires changing this shape.
export const UPLOADS_ROOT = path.join(process.cwd(), "uploads");

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
]);

const storage = multer.diskStorage({
  destination: (req: Request, _file, cb) => {
    const tenantId = req.auth?.tenantId ?? req.publicTenantId;
    if (!tenantId) {
      cb(new Error("No tenant context for this upload"), "");
      return;
    }
    const category = typeof req.body?.category === "string" ? req.body.category.toLowerCase() : "other";
    const dir = path.join(UPLOADS_ROOT, tenantId, category);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB — generous for a photo, still guards against an accidental huge video
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
      return;
    }
    cb(null, true);
  },
});

// Turns a saved file's absolute disk path into the relative URL stored on
// MediaAsset and served by server.ts's /uploads static route.
export function toPublicUrl(absolutePath: string): string {
  const relative = path.relative(UPLOADS_ROOT, absolutePath).split(path.sep).join("/");
  return `/uploads/${relative}`;
}
