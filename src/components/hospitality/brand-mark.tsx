import { cn } from "@/lib/utils";

export function BrandMark({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <div
      className={cn(
        "relative grid place-items-center rounded-lg gradient-brand shadow-[0_4px_14px_-4px_color-mix(in_oklab,var(--primary)_55%,transparent)]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <div
        className="rounded-[3px] bg-white/95"
        style={{ width: size / 3, height: size / 3 }}
      />
    </div>
  );
}

// dark: for placement on the deep-slate sidebar (or any other dark-fill
// surface) — swaps the light-background text tokens for readable ones,
// since --foreground/--muted-foreground are calibrated for the warm-white
// surfaces this component sits on everywhere else.
export function BrandLockup({ subtitle, dark }: { subtitle?: string; dark?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <BrandMark />
      <div>
        <div
          className={cn(
            "font-display text-[15px] font-semibold tracking-tight",
            dark ? "text-white" : "text-foreground",
          )}
        >
          Hospitality<span className="text-primary">Core</span>
        </div>
        {subtitle && (
          <div
            className={cn(
              "text-[10px] font-medium uppercase tracking-[0.18em]",
              dark ? "text-white/50" : "text-muted-foreground",
            )}
          >
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}

