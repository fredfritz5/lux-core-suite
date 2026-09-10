import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ErrorState({ title = "Unable to load this information", description = "Check your connection and try again.", onRetry }: { title?: string; description?: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center" role="alert">
      <div className="grid h-10 w-10 place-items-center rounded-md bg-error-bg text-error">
        <AlertCircle className="h-5 w-5" />
      </div>
      <p className="mt-3 text-sm font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-subtle">{description}</p>
      {onRetry && <Button className="mt-4" variant="outline" size="sm" onClick={onRetry}><RefreshCw />Try again</Button>}
    </div>
  );
}