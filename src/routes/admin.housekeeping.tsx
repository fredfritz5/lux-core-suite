import { createFileRoute } from "@tanstack/react-router";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { StatusPill } from "@/components/hospitality/status-pill";
import { housekeepingTasks } from "@/lib/mock-data";

export const Route = createFileRoute("/admin/housekeeping")({
  component: Housekeeping,
});

const columns = [
  { key: "pending", label: "To do", tone: "amber" as const },
  { key: "queued", label: "Queued", tone: "muted" as const },
  { key: "in-progress", label: "In progress", tone: "emerald" as const },
  { key: "done", label: "Complete", tone: "muted" as const },
];

function Housekeeping() {
  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Live board"
        title="Housekeeping"
        description="Room servicing across 14 attendants. Drag to reassign; tap a card to open the room."
      />

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {columns.map((col) => {
          const items = housekeepingTasks.filter((t) => t.status === col.key);
          return (
            <GlassPanel key={col.key} className="flex flex-col p-4">
              <div className="mb-4 flex items-center justify-between border-b border-white/5 pb-3">
                <div className="flex items-center gap-2">
                  <StatusPill tone={col.tone}>{col.label}</StatusPill>
                  <span className="text-xs text-muted-foreground">{items.length}</span>
                </div>
              </div>
              <div className="space-y-3">
                {items.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-md bg-white/[0.03] p-3 ring-1 ring-white/5 transition-colors hover:bg-white/[0.06]"
                  >
                    <div className="flex items-center justify-between">
                      <div className="font-mono text-xs font-semibold text-foreground">Room {t.room}</div>
                      {t.priority === "high" && <StatusPill tone="gold">Priority</StatusPill>}
                    </div>
                    <div className="mt-2 text-sm font-medium">{t.type}</div>
                    <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>{t.assignee}</span>
                      <span>{t.elapsed}</span>
                    </div>
                  </div>
                ))}
                {items.length === 0 && (
                  <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-muted-foreground">
                    Nothing here
                  </div>
                )}
              </div>
            </GlassPanel>
          );
        })}
      </div>
    </div>
  );
}
