import { ShieldAlert } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";

export function RestrictedNotice() {
  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <GlassPanel className="flex flex-col items-center gap-3 p-12 text-center">
        <ShieldAlert className="h-8 w-8 text-muted-foreground" />
        <h2 className="font-display text-lg font-medium">Restricted to owners and managers</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          Your account doesn't have access to this page. If you need it, ask an owner or general
          manager on your team.
        </p>
      </GlassPanel>
    </div>
  );
}
