import { useRef, type ReactNode } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { Check, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { stepStatus, type StepTone } from "@/lib/accommodation-taxonomy";
import type { SetupStepStatus } from "@/lib/api/types";

gsap.registerPlugin(useGSAP);

// Status pill classes. Meaningful text is ink/subtle or a semantic colour
// with >= 4.5:1 on its tint; brass is never used as text (F11).
const PILL: Record<StepTone, string> = {
  done: "bg-success-bg text-success",
  default: "bg-gold-soft text-ink",
  todo: "bg-neutral-bg text-ink",
  optional: "bg-surface-subtle text-subtle",
  pending: "bg-info-bg text-info",
};

// The marker that sits on the Brass Thread. The number is the step's
// Bebas Neue numeral; completed steps show a check.
function Marker({ number, status }: { number: number; status: SetupStepStatus }) {
  const base = "relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full";
  switch (status) {
    case "DONE":
      return (
        <span className={cn(base, "bg-primary text-primary-foreground")}>
          <Check className="h-4 w-4" aria-hidden="true" />
        </span>
      );
    case "DEFAULTED":
      return (
        <span className={cn(base, "border-2 border-gold bg-card")}>
          <span className="h-2.5 w-2.5 rounded-full bg-gold" />
        </span>
      );
    case "BASE_PRICE_ONLY":
      return (
        <span className={cn(base, "border-2 border-info bg-card")}>
          <span className="h-2.5 w-2.5 rounded-full bg-info" />
        </span>
      );
    case "NOT_AVAILABLE_YET":
      return (
        <span className={cn(base, "bg-info-bg text-info")}>
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      );
    case "OPTIONAL":
      return (
        <span
          className={cn(
            base,
            "border-2 border-dashed border-border-strong bg-card font-display text-[15px] text-subtle",
          )}
        >
          {number}
        </span>
      );
    default:
      return (
        <span
          className={cn(
            base,
            "border-2 border-border-strong bg-card font-display text-[15px] text-ink",
          )}
        >
          {number}
        </span>
      );
  }
}

// One row of the Accommodation Setup checklist: marker on the thread,
// title, one plain-language line, the status in words, and the row's
// action (rendered only when the caller decided the user may take it).
export function SetupStepRow({
  number,
  title,
  description,
  status,
  detail,
  action,
}: {
  number: number;
  title: string;
  description: string;
  status: SetupStepStatus;
  // Extra state line (e.g. "Hotel / Lodge, Serviced Apartment").
  detail?: ReactNode;
  action?: ReactNode;
}) {
  const markerRef = useRef<HTMLSpanElement>(null);
  const previous = useRef<SetupStepStatus | null>(null);
  const presentation = stepStatus(status);

  // When a step becomes complete while the page is open, its check fades
  // and scales in (opacity + transform only, 200 ms). Not on first paint
  // (the list's own reveal covers that) and never with reduced motion.
  useGSAP(
    () => {
      const was = previous.current;
      previous.current = status;
      if (was === null || was === status || status !== "DONE") return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      if (markerRef.current)
        gsap.fromTo(
          markerRef.current,
          { autoAlpha: 0, scale: 0.8 },
          { autoAlpha: 1, scale: 1, duration: 0.2, ease: "power2.out" },
        );
    },
    { dependencies: [status] },
  );

  return (
    <li data-reveal className="relative flex gap-3.5 px-4 py-4 sm:px-5">
      <span ref={markerRef} className="pt-0.5">
        <Marker number={number} status={status} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="text-[15px] font-semibold text-ink">
            <span className="sr-only">Step {number}: </span>
            {title}
          </h3>
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
              PILL[presentation.tone],
            )}
          >
            {presentation.label}
          </span>
        </div>
        <p className="mt-0.5 text-[13px] leading-5 text-subtle">{description}</p>
        {detail && <div className="mt-1.5 text-[13px] leading-5 text-ink">{detail}</div>}
        {action && <div className="mt-2.5 flex flex-wrap items-center gap-2">{action}</div>}
      </div>
    </li>
  );
}
