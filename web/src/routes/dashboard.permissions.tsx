import { createFileRoute, Navigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useRequireAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/dashboard/permissions")({
  head: () => ({ meta: [{ title: "Staff & Permissions | Owner" }, { name: "robots", content: "noindex" }] }),
  component: PermissionsRedirect,
});

// The Staff Permissions page is now the "Roles & permissions" tab of the
// Owner's single Staff & Permissions workspace (dashboard.owner.staff.tsx):
// staff, their logins, roles and each role's permission grid are one
// workflow, not two pages. This URL is kept (sidebar entry inside a branch,
// bookmarks, the per-Business-Unit staff pages' link) and forwards there.
//
// Access is unchanged: RouteAccessGate (dashboard.tsx) still evaluates this
// path's own registry rule (platform.ownerAdministration) before this
// component mounts, so a non-Owner sees the access-denied screen here, as
// before; the destination has its own rule, and every role/permission
// endpoint is still requireRole("OWNER") on the server. Roles are
// organization-wide, so forwarding to the organization-level (portfolio)
// workspace is correct even when reached from inside a branch.
function PermissionsRedirect() {
  const { isLoading, isReady } = useRequireAuth();
  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }
  return <Navigate to="/dashboard/owner/staff" search={{ tab: "roles" }} replace />;
}
