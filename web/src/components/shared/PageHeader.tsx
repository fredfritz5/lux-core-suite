import type { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}

// Shared title row for dashboard pages — replaces the ad-hoc per-page
// "<h1>...</h1> <button>...</button>" flex row duplicated across ~90 routes.
// Breadcrumbs are handled separately by OpsShell's own `breadcrumbs` prop,
// not here, so there's one place that owns that trail.
export function PageHeader({ title, subtitle, actions, className = "" }: PageHeaderProps) {
  return (
    <div className={`flex items-start justify-between gap-4 flex-wrap ${className}`}>
      <div>
        <h1 className="font-display text-[28px] font-semibold tracking-tight text-foreground">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-subtle max-w-2xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
