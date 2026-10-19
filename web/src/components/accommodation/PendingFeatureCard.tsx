import type { ReactNode } from "react";
import { Clock } from "lucide-react";

// An honest "arrives later" state (design plan §1.4 "no pretend controls"):
// Harbor Teal tint, a title, what works today, and at most a link to the
// page that already does the job. Never contains an input.
export function PendingFeatureCard({
  title,
  children,
  footer,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-info/25 bg-info-bg p-4">
      <div className="flex items-start gap-2.5">
        <Clock className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">
            {title}{" "}
            <span className="ml-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-info">
              Coming later
            </span>
          </p>
          <div className="mt-1 text-[13px] leading-5 text-ink">{children}</div>
          {footer && <div className="mt-2.5">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
