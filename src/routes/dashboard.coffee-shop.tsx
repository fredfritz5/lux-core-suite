import { createFileRoute } from "@tanstack/react-router";
import { Coffee, Loader2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { BusinessUnitPlaceholder } from "@/components/ops/BusinessUnitPlaceholder";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/coffee-shop")({
  head: () => ({ meta: [{ title: "Coffee Shop — Admin" }, { name: "robots", content: "noindex" }] }),
  component: CoffeeShopPage,
});

function CoffeeShopPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Property Admin · ${user!.email}`} items={useNavForRole(user!.role)}>
      <div className="flex items-center gap-3">
        <Coffee className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Coffee Shop / Cafeteria</h1>
      </div>
      <BusinessUnitPlaceholder
        icon={<Coffee className="h-6 w-6" />}
        name="Coffee Shop / Cafeteria"
        description="Menu and orders for a standalone cafe."
      />
    </OpsShell>
  );
}
