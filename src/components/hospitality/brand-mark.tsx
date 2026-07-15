import { cn } from "@/lib/utils";

export function BrandMark({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <div
      className={cn(
        "grid place-items-center rounded-sm gradient-gold shadow-[0_2px_10px_-2px_color-mix(in_oklab,var(--gold)_60%,transparent)]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <div
        className="rotate-45 border-2 border-background"
        style={{ width: size / 2.4, height: size / 2.4 }}
      />
    </div>
  );
}

export function BrandLockup({ subtitle }: { subtitle?: string }) {
  return (
    <div className="flex items-center gap-3">
      <BrandMark />
      <div>
        <div className="font-display text-sm font-medium tracking-tight text-foreground">
          Hospitality<span className="text-gold">Core</span>
        </div>
        {subtitle && (
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}
