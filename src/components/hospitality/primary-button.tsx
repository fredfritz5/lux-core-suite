import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Variant = "emerald" | "gold" | "ghost" | "outline";
const variants: Record<Variant, string> = {
  emerald:
    "gradient-brand text-primary-foreground shadow-[0_10px_30px_-12px_color-mix(in_oklab,var(--emerald)_60%,transparent)] hover:brightness-110",
  gold: "gradient-gold text-background shadow-[0_10px_30px_-12px_color-mix(in_oklab,var(--gold)_60%,transparent)] hover:brightness-110",
  ghost: "bg-white/5 text-foreground hover:bg-white/10 ring-1 ring-white/10",
  outline: "border border-white/15 text-foreground hover:bg-white/5",
};

export const PrimaryButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg" }
>(({ variant = "emerald", size = "md", className, ...rest }, ref) => (
  <button
    ref={ref}
    className={cn(
      "inline-flex items-center justify-center gap-2 rounded-md font-medium tracking-tight transition-all active:scale-[0.98] disabled:opacity-50",
      size === "sm" && "px-3 py-1.5 text-xs",
      size === "md" && "px-4 py-2 text-sm",
      size === "lg" && "px-6 py-3 text-sm",
      variants[variant],
      className,
    )}
    {...rest}
  />
));
PrimaryButton.displayName = "PrimaryButton";
