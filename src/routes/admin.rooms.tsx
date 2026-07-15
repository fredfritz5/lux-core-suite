import { createFileRoute } from "@tanstack/react-router";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { roomInventory } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/rooms")({
  component: Rooms,
});

// Simulate multiple floors
const floors = [4, 3, 2, 1].map((f) => ({
  floor: f,
  rooms: roomInventory.map((r) => ({
    ...r,
    number: `${f}${r.number.slice(1)}`,
    status:
      Math.random() > 0.4
        ? "occupied"
        : Math.random() > 0.5
          ? "vacant-ready"
          : Math.random() > 0.5
            ? "vacant-dirty"
            : ("ooo" as const),
  })),
}));

function Rooms() {
  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Inventory"
        title="Rooms"
        description="Live floor map across all four floors. Click a tile to open the folio."
      />

      <div className="grid gap-3 md:grid-cols-4">
        {[
          { label: "Occupied", value: "112", tone: "text-emerald" },
          { label: "Vacant ready", value: "26", tone: "text-foreground" },
          { label: "Vacant dirty", value: "8", tone: "text-amber" },
          { label: "Out of order", value: "2", tone: "text-danger" },
        ].map((s) => (
          <GlassPanel key={s.label} className="p-5">
            <div className="text-eyebrow">{s.label}</div>
            <div className={cn("mt-1 font-display text-3xl font-medium tabular-nums", s.tone)}>
              {s.value}
            </div>
          </GlassPanel>
        ))}
      </div>

      <div className="mt-8 space-y-8">
        {floors.map((f) => (
          <GlassPanel key={f.floor} className="p-6">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-lg font-medium">Floor {f.floor}</h2>
              <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
                32 rooms
              </span>
            </div>
            <div className="grid grid-cols-8 gap-2 md:grid-cols-16">
              {f.rooms.map((r) => (
                <div
                  key={r.number}
                  className={cn(
                    "aspect-square cursor-pointer rounded-md p-2 text-[10px] font-semibold ring-1 transition-all hover:scale-105",
                    r.status === "occupied" && "bg-emerald-soft text-emerald ring-emerald/30",
                    r.status === "vacant-ready" && "bg-white/[0.03] text-muted-foreground ring-white/10",
                    r.status === "vacant-dirty" && "bg-amber/10 text-amber ring-amber/30",
                    r.status === "ooo" && "bg-danger/10 text-danger ring-danger/40",
                  )}
                >
                  {r.number}
                </div>
              ))}
            </div>
          </GlassPanel>
        ))}
      </div>
    </div>
  );
}
