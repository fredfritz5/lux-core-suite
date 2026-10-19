import { cn } from "@/lib/utils";
import { MODEL_LABEL, MODEL_SHORT_LABEL } from "@/lib/accommodation-taxonomy";
import type { AccommodationOperatingModel } from "@/lib/api/types";
import { MODEL_ICON } from "./model-icons";

// Outline chip (card surface, hairline border, ink text, emerald icon).
// `active` adds the emerald wash and a 3 px emerald left rule. `note`
// renders a trailing qualifier such as "off at this branch".
export function ModelChip({
  model,
  active = false,
  short = false,
  note,
  className,
}: {
  model: AccommodationOperatingModel;
  active?: boolean;
  short?: boolean;
  note?: string;
  className?: string;
}) {
  const Icon = MODEL_ICON[model];
  return (
    <span
      className={cn(
        "inline-flex min-h-7 items-center gap-1.5 rounded-full border border-hairline bg-card px-2.5 py-1 text-xs font-medium text-ink",
        active && "border-l-[3px] border-l-primary bg-primary-wash",
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
      <span>{short ? MODEL_SHORT_LABEL[model] : MODEL_LABEL[model]}</span>
      {note && <span className="font-normal text-subtle">· {note}</span>}
    </span>
  );
}
