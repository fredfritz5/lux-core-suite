import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export const GlassPanel = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement> & { strong?: boolean }>(
  ({ className, strong, ...rest }, ref) => (
    <div
      ref={ref}
      className={cn(strong ? "glass-panel-strong" : "glass-panel", className)}
      {...rest}
    />
  ),
);
GlassPanel.displayName = "GlassPanel";
