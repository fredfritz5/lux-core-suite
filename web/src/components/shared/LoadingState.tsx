import { Loader2 } from "lucide-react";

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
