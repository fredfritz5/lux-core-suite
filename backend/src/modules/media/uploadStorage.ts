import multer from "multer";
import { assertIntegrationEnabled, integrationsDisabled } from "../../config/integrations.js";
import { IntegrationDisabledError } from "../../config/runtimeMode.js";
import { v2 as cloudinary } from "cloudinary";
import { env } from "../../config/env.js";

cloudinary.config({
  cloud_name: env.cloudinary.cloudName,
  api_key: env.cloudinary.apiKey,
  api_secret: env.cloudinary.apiSecret,
});

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
]);

// Kept in memory only long enough to stream straight to Cloudinary — never
// written to this server's own disk. Render's filesystem is wiped on every
// redeploy, which is exactly what was silently destroying every previously
// uploaded photo (the local-disk version of this file even said so in its
// own comment). Cloudinary is the real, permanent store now; nothing here
// needs to survive a redeploy because nothing here holds the file at all.
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB — generous for a photo, still guards against an accidental huge video
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
      return;
    }
    cb(null, true);
  },
});

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
}

// One folder per tenant per category, same organizational shape the old
// local-disk version used (uploads/{tenantId}/{category}/...) — just a
// Cloudinary folder path instead of a real directory. `resource_type: auto`
// picks image vs. video correctly without us needing to branch on mimetype.
export function uploadBufferToCloudinary(
  buffer: Buffer,
  tenantId: string,
  category: string,
): Promise<CloudinaryUploadResult> {
  assertIntegrationEnabled("cloudinary");
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: `hospitality-core/${tenantId}/${category.toLowerCase()}`, resource_type: "auto" },
      (error, result) => {
        if (error || !result) {
          reject(error ?? new Error("Cloudinary upload returned no result"));
          return;
        }
        resolve({ url: result.secure_url, publicId: result.public_id });
      },
    );
    stream.end(buffer);
  });
}

export function deleteCloudinaryAsset(publicId: string): Promise<void> {
  // Returns a REJECTED promise (not a synchronous throw): the one caller ignores a failed remote delete with
  // .catch(), so the local row is still removed and the remote store is simply never contacted.
  if (integrationsDisabled()) return Promise.reject(new IntegrationDisabledError("cloudinary"));
  return cloudinary.uploader.destroy(publicId).then(() => undefined);
}
