import { useState } from "react";
import { Download } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NotConnectedNotice } from "./NotConnectedNotice";

export function AdvancedModule() {
  const [customJson, setCustomJson] = useState("{\n  \n}");

  return (
    <div className="grid gap-8">
      <NotConnectedNotice />

      <div className="max-w-xl">
        <Label>Custom settings (JSON)</Label>
        <p className="mt-1 text-sm text-subtle">
          An escape hatch for anything not covered by the other modules yet — intended for a future backend
          field that stores this as-is, no schema changes required per new setting.
        </p>
        <Textarea
          className="mt-2 font-mono text-xs"
          rows={6}
          value={customJson}
          onChange={(e) => setCustomJson(e.target.value)}
        />
      </div>

      <div className="border-t border-hairline pt-8 max-w-xl">
        <div className="text-[11px] uppercase tracking-widest text-subtle">Data</div>
        <button type="button" disabled className="btn-ghost text-sm mt-3 opacity-50 cursor-not-allowed">
          <Download className="h-4 w-4" /> Export site data
        </button>
        <p className="mt-1.5 text-xs text-subtle">Not built yet.</p>
      </div>
    </div>
  );
}
