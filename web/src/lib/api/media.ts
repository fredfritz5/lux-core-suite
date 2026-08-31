import { api, API_URL } from "./client";
import type { MediaAsset, MediaCategory } from "./types";

export function listMedia(params: { category?: MediaCategory; linkedToId?: string } = {}) {
  const query = new URLSearchParams();
  if (params.category) query.set("category", params.category);
  if (params.linkedToId) query.set("linkedToId", params.linkedToId);
  const qs = query.toString();
  return api.get<MediaAsset[]>(`/media${qs ? `?${qs}` : ""}`);
}

export function uploadMedia(input: { file: File; category: MediaCategory; linkedToId?: string; altText?: string }) {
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

// MediaAsset.url is a relative path served by the backend, not the frontend —
// always resolve it against the API's own origin before using it in an <img src>.
export function mediaUrl(asset: Pick<MediaAsset, "url">): string {
  return `${API_URL}${asset.url}`;
}
