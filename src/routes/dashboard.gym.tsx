import { createFileRoute } from "@tanstack/react-router";
import { Dumbbell, Loader2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { BusinessUnitPlaceholder } from "@/components/ops/BusinessUnitPlaceholder";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/gym")({
  head: () => ({ meta: [{ title: "Gym — Admin" }, { name: "robots", content: "noindex" }] }),
  component: GymPage,
});

function GymPage() {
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
        <Dumbbell className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Gym & Fitness</h1>
      </div>
      <BusinessUnitPlaceholder
        icon={<Dumbbell className="h-6 w-6" />}
        name="Gym & Fitness"
        description="Memberships, classes, and trainers."
      />
    </OpsShell>
  );
}
