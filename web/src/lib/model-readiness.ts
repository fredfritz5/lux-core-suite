import type { ModelReadiness } from "@/lib/api/accommodation";

// Plain wording for a model's server-derived stage. The server decides the stage (and may never be
// overridden here); this only chooses the words and tone shown to people.

export type ReadinessTone = "ready" | "pending" | "todo";

export interface ReadinessBadge {
  label: string;
  tone: ReadinessTone;
  // One sentence for the person: what the stage means, or the first thing to do.
  hint: string;
}

export function readinessBadge(r: Pick<ModelReadiness, "stage" | "blockers" | "operationsAvailable">): ReadinessBadge {
  if (r.stage === "READY") {
    return { label: "Ready to take bookings", tone: "ready", hint: "Units and prices are set, and day-to-day operations are available." };
  }
  const setupBlocker = r.blockers.find((b) => b.code !== "OPERATIONS_PENDING");
  if (setupBlocker) {
    return { label: "Needs setup", tone: "todo", hint: setupBlocker.text };
  }
  // Fully set up, but operations for this model are not built yet.
  const pending = r.blockers.find((b) => b.code === "OPERATIONS_PENDING");
  return { label: "Coming soon", tone: "pending", hint: pending?.text ?? "Day-to-day operations for this model are coming in a later update." };
}

// Whether a branch can run day-to-day operations for any of its enabled models right now.
export function anyModelReady(models: Pick<ModelReadiness, "stage">[]): boolean {
  return models.some((m) => m.stage === "READY");
}

export const READINESS_TONE_CLASS: Record<ReadinessTone, string> = {
  ready: "bg-primary-soft text-primary",
  pending: "bg-surface-secondary text-subtle",
  todo: "bg-warning-bg text-warning",
};
