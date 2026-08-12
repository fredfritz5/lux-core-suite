import { api } from "./client";
import type { MediaAsset, MediaCategory } from "./types";

export function listMedia(params: { category?: MediaCategory; linkedToId?: string } = {}) {
  const query = new URLSearchParams();
  if (params.category) query.set("category", params.category);
  if (params.linkedToId) query.set("linkedToId", params.linkedToId);
  const qs = query.toString();
  return api.get<MediaAsset[]>(`/media${qs ? `?${qs}` : ""}`);
}

export function uploadMedia(input: {
  file: File;
  category: MediaCategory;
  linkedToId?: string;
  altText?: string;
}) {
  const formData = new FormData();
  formData.set("file", input.file);
  formData.set("category", input.category);
  if (input.linkedToId) formData.set("linkedToId", input.linkedToId);
  if (input.altText) formData.set("altText", input.altText);
  return api.upload<MediaAsset>("/media/upload", formData);
}

export function deleteMedia(id: string) {
  return api.delete<void>(`/media/${id}`);
}

// MediaAsset.url is already a full Cloudinary secure_url (see
// uploadBufferToCloudinary) — never a path relative to this API. Genuinely
// never exercised until now (zero MediaAsset rows existed anywhere in the
// database before this session's photo work), so this was quietly wrong
// since the switch to Cloudinary: prepending API_URL to an already-absolute
// URL produced an unloadable string, not a real image source.
export function mediaUrl(asset: Pick<MediaAsset, "url">): string {
  return asset.url;
}
