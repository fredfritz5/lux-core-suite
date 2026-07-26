import { Info } from "lucide-react";

// Several Website Builder modules are UI-only scaffolding for now — the
// backend has no fields yet to persist them to. Rather than silently no-op
// a "Save" click (which would read as a bug the moment someone refreshes
// the page and finds their change gone), every such module says so plainly.
export function NotConnectedNotice() {
  return (
    <div className="flex items-start gap-2.5 border border-hairline bg-stone/40 px-4 py-3 text-sm text-subtle">
      <Info className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
      <p>
        Not yet connected to the backend — nothing here is saved. The fields match what this module will
        eventually control; wiring it up to real storage is a separate follow-up.
      </p>
    </div>
  );
}
