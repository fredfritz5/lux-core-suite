import { MODEL_LABEL } from "@/lib/accommodation-taxonomy";
import type { AccommodationOperatingModel } from "@/lib/api/types";

// An audit row for a model change used to read just "Accommodation model disabled" four times for one
// save, because the model is carried in resourceId but only actionLabel was shown. This names it.
export function auditEntryTitle(entry: { actionLabel: string; resourceType: string; resourceId: string | null }): string {
  if (entry.resourceType === "accommodation_model" && entry.resourceId && entry.resourceId in MODEL_LABEL) {
    return `${entry.actionLabel} — ${MODEL_LABEL[entry.resourceId as AccommodationOperatingModel]}`;
  }
  return entry.actionLabel;
}
