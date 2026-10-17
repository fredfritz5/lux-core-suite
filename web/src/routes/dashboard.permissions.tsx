import { createFileRoute } from "@tanstack/react-router";
import { Loader2, ShieldCheck } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { PermissionGrid } from "@/components/ops/PermissionGrid";
import { RoleManager } from "@/components/management/RoleManager";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/permissions")({
  head: () => ({ meta: [{ title: "Staff Permissions | Owner" }, { name: "robots", content: "noindex" }] }),
  component: PermissionsPage,
});

// WP-8A2 — every role this organization has (system and custom), each key
// shown as granted / effective-through-a-compatibility-rule / not granted,
// with Business Unit availability. See components/ops/PermissionGrid.tsx.
// Route access: the registry's "platform.ownerAdministration" capability,
// mirroring the server's requireRole("OWNER") on the grid endpoints.
function PermissionsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <ShieldCheck className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Staff Permissions</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Control what each staff role can see and do, including custom roles. Owner always has full access. Nothing here can
        lock you out of your own account. Changes reach signed-in staff within about 30 seconds.
      </p>

      <div className="mt-8">
        <RoleManager />
      </div>

      <h2 className="mt-10 font-sans text-lg font-semibold tracking-tight">Permissions by role</h2>
      <p className="mt-1 text-sm text-subtle">
        Open a role to grant or remove permissions. Ticked = granted directly; “Effective (implied)” = still held through an older,
        broader permission.
      </p>
      <div className="mt-4">
        <PermissionGrid />
      </div>
    </OpsShell>
  );
}
