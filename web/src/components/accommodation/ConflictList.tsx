import { AlertOctagon } from "lucide-react";
import { formatStayDate, occupancyKindLabel } from "@/lib/accommodation-taxonomy";
import type { ConflictCommitment } from "@/lib/api/types";

// The answer to a 409 that names what is in the way (design plan §2.9):
// the server's own sentence, then up to 20 commitments as
// "Stay · 12 Nov 2026 → 15 Nov 2026 · Unit 29A" (kinds and dates only —
// the API is guest-free), then what to do. Never a silent failure and
// never only a toast.
export function ConflictList({
  message,
  commitments,
  unitLabel,
  guidance = "Cancel, move or end these first, then try again.",
  title = "This change can't be made yet",
}: {
  message: string;
  commitments: readonly ConflictCommitment[];
  // Resolves a roomId to its label when the caller has the unit list.
  unitLabel?: (roomId: string) => string | undefined;
  guidance?: string;
  title?: string;
}) {
  const shown = commitments.slice(0, 20);
  return (
    <div
      role="alert"
      className="rounded-lg border border-error/30 bg-error-bg p-4 text-sm text-ink"
    >
      <div className="flex items-start gap-2.5">
        <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-error" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{title}</p>
          <p className="mt-1 leading-5">{message}</p>
        </div>
      </div>
      {shown.length > 0 && (
        <ul
          className="mt-3 divide-y divide-error/15 rounded-md border border-error/20 bg-card"
          aria-label="Commitments in the way"
        >
          {shown.map((c, i) => {
            const label = c.roomId ? (unitLabel?.(c.roomId) ?? null) : null;
            return (
              <li
                key={`${c.roomId}-${c.startDate}-${i}`}
                className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-[13px]"
              >
                <span className="font-semibold">{occupancyKindLabel(c.kind)}</span>
                <span aria-hidden="true" className="text-subtle">
                  ·
                </span>
                <span className="tabular-nums">
                  {formatStayDate(c.startDate)} →{" "}
                  {c.endDate ? formatStayDate(c.endDate) : "open-ended"}
                </span>
                {label && (
                  <>
                    <span aria-hidden="true" className="text-subtle">
                      ·
                    </span>
                    <span>Unit {label}</span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {commitments.length > shown.length && (
        <p className="mt-2 text-xs text-subtle">…and {commitments.length - shown.length} more.</p>
      )}
      <p className="mt-3 text-[13px] leading-5">{guidance}</p>
    </div>
  );
}
