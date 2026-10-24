import { Loader2 } from "lucide-react";
import type { ModelReadiness } from "@/lib/api/accommodation";
import { READINESS_TONE_CLASS, readinessBadge } from "@/lib/model-readiness";

// One row per ENABLED model at a branch: its name, an honest status badge, and what is missing.
// Statuses come from the server (GET /accommodation/model-readiness); nothing here upgrades them.
export function ModelReadinessList({
  models,
  isLoading,
  isError,
  onRetry,
}: {
  models: ModelReadiness[] | undefined;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
}) {
  if (isLoading) {
    return <div className="flex items-center gap-2 px-4 py-3 text-xs text-subtle sm:px-5" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking which models are ready…</div>;
  }
  if (isError || !models) {
    return (
      <div className="px-4 py-3 text-xs text-subtle sm:px-5" role="status">
        Model readiness could not be loaded.{onRetry && <button type="button" onClick={onRetry} className="ml-2 font-semibold text-primary underline">Try again</button>}
      </div>
    );
  }
  if (models.length === 0) {
    return <div className="px-4 py-3 text-xs text-subtle sm:px-5">No accommodation model is switched on for this branch yet.</div>;
  }
  return (
    <ul aria-label="Model readiness" className="divide-y divide-hairline">
      {models.map((m) => {
        const badge = readinessBadge(m);
        const others = m.blockers.filter((b) => b.text !== badge.hint);
        return (
          <li key={m.model} className="px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-ink">{m.label}</span>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${READINESS_TONE_CLASS[badge.tone]}`}>{badge.label}</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-subtle">{badge.hint}</p>
            {others.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs leading-5 text-subtle">
                {others.map((b) => <li key={b.code}>{b.text}</li>)}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
