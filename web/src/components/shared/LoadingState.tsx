import { Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

// Full-page loading gate — same visual shape as the auth-loading guard
// already duplicated at the top of nearly every dashboard route
// (`if (isLoading || !isReady) return <PageSpinner />`), pulled out into
// one component so the treatment is consistent and easy to retune later.
export function PageSpinner() {
  return (
    <div className="grid min-h-screen place-items-center bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-subtle" />
    </div>
  );
}

// Smaller, in-panel loading state for a single card/section while its query
// is in flight.
export function PanelSpinner({ className = "h-32" }: { className?: string }) {
  return (
    <div className={`grid place-items-center ${className}`}>
      <Loader2 className="h-5 w-5 animate-spin text-subtle" />
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-label="Loading dashboard">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="rounded-lg border border-hairline bg-card p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-3 h-7 w-20" />
            <Skeleton className="mt-2 h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="rounded-lg border border-hairline bg-card p-4">
            <Skeleton className="h-4 w-32" />
            <div className="mt-5 space-y-3">
              {Array.from({ length: 4 }).map((__, row) => <Skeleton key={row} className="h-10 w-full" />)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
