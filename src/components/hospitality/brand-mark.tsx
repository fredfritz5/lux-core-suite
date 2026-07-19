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

export function BrandLockup({ subtitle }: { subtitle?: string }) {
  return (
    <div className="flex items-center gap-3">
      <BrandMark />
      <div>
        <div className="font-display text-[15px] font-semibold tracking-tight text-foreground">
          Hospitality<span className="text-primary">Core</span>
        </div>
        {subtitle && (
          <div className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}

