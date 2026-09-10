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
    <div className={`flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-4 ${className}`}>
      <div className="min-w-0">
        <div className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-gold-dark">
          <span aria-hidden className="h-px w-6 bg-gold" />
          Operations workspace
        </div>
        <h1 className="font-display text-3xl tracking-[0.02em] text-ink sm:text-[36px]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-subtle">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
