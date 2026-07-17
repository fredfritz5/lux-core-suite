import { cn } from "@/lib/utils";

const tones = {
  emerald: "bg-emerald-soft text-emerald ring-emerald/20",
  gold: "bg-gold-soft text-gold ring-gold/25",
  amber: "bg-amber/10 text-amber ring-amber/25",
  danger: "bg-danger/10 text-danger ring-danger/25",
  muted: "bg-muted text-muted-foreground ring-border",
} as const;

export function StatusPill({
  children,
  tone = "muted",
  className,
}: {
  children: React.ReactNode;
  tone?: keyof typeof tones;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ring-1",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
