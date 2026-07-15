import { cn } from "@/lib/utils";

const tones = {
  emerald: "bg-emerald-soft text-emerald ring-emerald/30",
  gold: "bg-gold-soft text-gold ring-gold/40",
  amber: "bg-amber/15 text-amber ring-amber/30",
  danger: "bg-danger/15 text-danger ring-danger/30",
  muted: "bg-white/5 text-muted-foreground ring-white/10",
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
