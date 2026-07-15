import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { GlassPanel } from "./glass-panel";
import { cn } from "@/lib/utils";

export function KpiCard({
  label,
  value,
  delta,
  hint,
  accent,
  progress,
}: {
  label: string;
  value: string;
  delta?: number;
  hint?: string;
  accent?: "gold" | "emerald";
  progress?: number;
}) {
  const up = delta !== undefined && delta >= 0;
  return (
    <GlassPanel className={cn("p-6 animate-fade-up", accent === "gold" && "border-l-2 border-l-gold")}>
      <div className="flex items-start justify-between">
        <span className="text-eyebrow">{label}</span>
        {delta !== undefined && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
              up ? "bg-emerald-soft text-emerald" : "bg-danger/15 text-danger",
            )}
          >
            {up ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {up ? "+" : ""}
            {delta}%
          </span>
        )}
      </div>
      <div className="mt-4 flex items-baseline gap-2">
        <span
          className={cn(
            "font-display text-3xl font-medium tracking-tight text-foreground tabular-nums",
            accent === "gold" && "text-gold",
          )}
        >
          {value}
        </span>
      </div>
      {progress !== undefined && (
        <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-white/5">
          <div
            className="h-full rounded-full bg-emerald transition-[width] duration-1000"
            style={{ width: `${Math.min(100, progress)}%` }}
          />
        </div>
      )}
      {hint && <p className="mt-2 text-[11px] text-muted-foreground">{hint}</p>}
    </GlassPanel>
  );
}
