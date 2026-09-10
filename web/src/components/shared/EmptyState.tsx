import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

// Consistent empty-state shape for list/panel content across every Business
// Unit — replaces the ~100+ hand-written "No X yet." <p> tags with one
// component so every surface reads the same way. See design-system spec
// §22: never just "No data found," always a short explanation + a way
// forward when one exists.
export function EmptyState({ icon: Icon, title, description, action, className = "" }: EmptyStateProps) {
  return (
    <div className={`flex flex-col items-center justify-center gap-2 px-6 py-10 text-center ${className}`}>
      {Icon && (
        <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-md bg-primary-wash text-primary ring-1 ring-primary/10">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description && <p className="max-w-sm text-sm text-subtle">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
