import { createFileRoute } from "@tanstack/react-router";
import { Loader2, PiggyBank } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { BusinessUnitFinancePanel } from "@/components/ops/BusinessUnitFinancePanel";
import { BusinessUnitSuppliersPanel } from "@/components/ops/BusinessUnitSuppliersPanel";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/conference-events/finance")({
  head: () => ({ meta: [{ title: "Finance — Conference & Events" }, { name: "robots", content: "noindex" }] }),
  component: ConferenceEventsFinancePage,
});

function ConferenceEventsFinancePage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Conference & Events · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <PiggyBank className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Finance</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Revenue, expenses, and supplier payments for Conference & Events only.</p>

      <BusinessUnitFinancePanel businessUnitId="conference_events" businessUnitLabel="Conference & Events" />
      <BusinessUnitSuppliersPanel businessUnitId="conference_events" businessUnitLabel="Conference & Events" />
    </OpsShell>
  );
}
