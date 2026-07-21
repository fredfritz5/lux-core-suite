import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Variant = "emerald" | "gold" | "ghost" | "outline" | "ghost-dark";
const variants: Record<Variant, string> = {
  emerald:
    "gradient-brand text-primary-foreground shadow-[0_10px_30px_-12px_color-mix(in_oklab,var(--emerald)_60%,transparent)] hover:brightness-110",
  gold: "gradient-gold text-background shadow-[0_10px_30px_-12px_color-mix(in_oklab,var(--gold)_60%,transparent)] hover:brightness-110",
  ghost: "bg-muted text-foreground hover:bg-muted ring-1 ring-border",
  outline: "border border-border text-foreground hover:bg-muted",
  // Same intent as "ghost" (a quiet, secondary action) but for placement on
  // a dark-fill surface (the deep-slate sidebar/header bands) — "ghost"
  // itself is calibrated for light surfaces and would be unreadable here.
  "ghost-dark": "bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/15",
};

export const PrimaryButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg" }
>(({ variant = "emerald", size = "md", className, ...rest }, ref) => (
  <button
    ref={ref}
    className={cn(
      "inline-flex items-center justify-center gap-2 rounded-full font-medium tracking-tight transition-all duration-200 active:scale-[0.98] disabled:opacity-50",
      size === "sm" && "px-4 py-2 text-xs",
      size === "md" && "px-5 py-2.5 text-sm",
      size === "lg" && "px-7 py-3.5 text-[15px]",
      variants[variant],
      className,
    )}
    {...rest}
  />
));
PrimaryButton.displayName = "PrimaryButton";
