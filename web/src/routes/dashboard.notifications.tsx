import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { acknowledgeMyNotification, listMyNotifications, markAllMyNotificationsRead, markMyNotificationRead, type OperationalNotification } from "@/lib/api/operationalNotifications";

// P2-05 - the signed-in person's own operational inbox. Everything shown here is addressed to THIS login; the server
// re-checks, on every read, whether the person can still open the thing a notification points at (a revoked permission or a
// reassigned task turns it into a neutral line with no link). Links appear only where a real screen exists today.
export const Route = createFileRoute("/dashboard/notifications")({
  head: () => ({ meta: [{ title: "My notifications" }, { name: "robots", content: "noindex" }] }),
  component: () => <NotificationsPage />,
});

// Only screens that exist today. Approvals, cash reviews and work assignments get their own screens in the role-specific interfaces.
// (Search params are carried so the destination opens the exact item; the destination re-checks access, so a revoked
// permission shows its own refusal instead of data.)
function targetLink(t: { type: string; id: string; entityType?: string }): { to: string; label: string; search?: Record<string, string> } | undefined {
  switch (t.type) {
    case "approval_request": return { to: "/dashboard/approvals", label: "Open request", search: { open: t.id } };
    case "cashier_session": return { to: "/dashboard/cashier", label: "Open session", search: { session: t.id } };
    case "work_assignment": return t.entityType === "maintenance_task" ? { to: "/dashboard/my-jobs", label: "Open my jobs" } : { to: "/dashboard/my-rooms", label: "Open my rooms" };
    case "room": return { to: "/dashboard/housekeeping", label: "Open housekeeping" };
    case "kitchen_order": return { to: "/dashboard/kitchen", label: "Open orders" };
    case "bar_order": return { to: "/dashboard/bar-pad", label: "Open my tabs" };
    default: return undefined;
  }
}

function NotificationsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const qc = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const list = useQuery({ queryKey: ["my-notifications", unreadOnly], queryFn: () => listMyNotifications({ unreadOnly, limit: 50 }), enabled: isReady, refetchInterval: 30_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: ["my-notifications"] });
  const read = useMutation({ mutationFn: markMyNotificationRead, onSuccess: refresh });
  const ack = useMutation({ mutationFn: acknowledgeMyNotification, onSuccess: refresh });
  const readAll = useMutation({ mutationFn: markAllMyNotificationsRead, onSuccess: refresh });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }
  const items = list.data?.items ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Notifications · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex flex-wrap items-center gap-3">
        <Bell className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">My notifications</h1>
        <span className="rounded-full bg-primary-wash px-2 py-0.5 text-xs text-primary" data-testid="unread-count">
          {list.data?.unreadCount ?? 0} unread
        </span>
      </div>
      <p className="mt-2 text-sm text-subtle">Work that needs you, and decisions about things you asked for. Only you can see this list.</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setUnreadOnly((v) => !v)} className={unreadOnly ? "btn-primary px-3 py-1.5 text-xs" : "btn-ghost px-3 py-1.5 text-xs"} aria-pressed={unreadOnly}>
          Unread only
        </button>
        <button type="button" onClick={() => readAll.mutate()} disabled={readAll.isPending || !(list.data?.unreadCount ?? 0)} className="btn-ghost px-3 py-1.5 text-xs disabled:opacity-50">
          <CheckCheck className="h-3.5 w-3.5" /> Mark all read
        </button>
      </div>

      <div className="mt-4">
        <Panel title="Inbox">
          {list.isLoading ? (
            <div className="grid h-24 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : items.length === 0 ? (
            <p className="p-5 text-sm text-subtle" data-testid="empty-inbox">
              {unreadOnly ? "Nothing unread." : "No notifications yet."}
            </p>
          ) : (
            <ul className="divide-y divide-hairline" data-testid="notification-list">
              {items.map((n: OperationalNotification) => {
                const link = n.canOpen && n.target ? targetLink(n.target) : undefined;
                return (
                  <li key={n.id} className={`flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between ${n.readAt ? "" : "bg-primary-wash"}`} data-testid="notification-item">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium">
                        {n.title}
                        {!n.readAt && <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-label="unread" />}
                      </div>
                      <p className="mt-0.5 text-sm text-subtle">{n.body}</p>
                      <p className="mt-1 text-[11px] text-subtle/80">{new Date(n.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}{n.acknowledgedAt ? " · acknowledged" : ""}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {link && (
                        <Link to={link.to} search={link.search as never} onClick={() => !n.readAt && read.mutate(n.id)} className="btn-primary px-3 py-1.5 text-xs">
                          {link.label}
                        </Link>
                      )}
                      {!n.readAt && (
                        <button type="button" onClick={() => read.mutate(n.id)} className="btn-ghost px-3 py-1.5 text-xs">
                          Mark read
                        </button>
                      )}
                      {n.canOpen && !n.acknowledgedAt && (
                        <button type="button" onClick={() => ack.mutate(n.id)} className="btn-ghost px-3 py-1.5 text-xs">
                          Acknowledge
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
