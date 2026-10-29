import { Bell, BedDouble, CalendarPlus, CalendarX, CreditCard, Info, MessageCircle, UtensilsCrossed } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link } from "@tanstack/react-router";
import { listNotifications, markNotificationRead } from "@/lib/api/notifications";
import { getMyUnreadCount } from "@/lib/api/operationalNotifications";
import type { Notification } from "@/lib/api/types";
import { Button } from "@/components/ui/button";

const ICONS: Record<string, typeof Bell> = {
  "reservation.created": CalendarPlus,
  "payment.completed": CreditCard,
  "kitchen_order.ready": UtensilsCrossed,
  "room.ready": BedDouble,
  "reservation.cancelled": CalendarX,
  "reservation.no_show": CalendarX,
  "guest.enquiry": MessageCircle,
};

export function NotificationBell({ dark }: { dark?: boolean }) {
  const queryClient = useQueryClient();
  const notifications = useQuery({
    queryKey: ["notifications"],
    queryFn: listNotifications,
    refetchInterval: 30_000,
  });

  const markRead = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });

  // P2-05: work that is addressed to THIS person (assignments, approvals, cash variances...) lives in the inbox page; the bell
  // adds its unread count to the property feed's so nothing addressed to the person goes unseen.
  const mine = useQuery({ queryKey: ["my-notifications-unread"], queryFn: getMyUnreadCount, refetchInterval: 30_000, retry: false });

  const all = notifications.data ?? [];
  const unreadCount = all.filter((n) => !n.readAt).length + (mine.data?.unreadCount ?? 0);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
          className={`relative ${dark ? "border-white/10 bg-transparent text-white/80 hover:bg-white/5" : "text-subtle"}`}
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 grid h-3.5 w-3.5 place-items-center rounded-full bg-primary text-[9px] font-semibold text-primary-foreground">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-2rem))] rounded-lg border-hairline p-1 shadow-[var(--shadow-md)]">
        <Link to="/dashboard/notifications" className="block rounded-md px-3 py-2 text-xs font-medium text-primary hover:bg-accent" data-testid="bell-open-inbox">
          My notifications{mine.data?.unreadCount ? ` · ${mine.data.unreadCount} unread` : ""}
        </Link>
        {all.length === 0 ? (
          <div className="p-4 text-center text-xs text-subtle">No notifications yet.</div>
        ) : (
          <div className="max-h-96 overflow-y-auto">
            {all.map((n: Notification) => {
              const Icon = ICONS[n.type] ?? Info;
              return (
                <DropdownMenuItem
                  key={n.id}
                  onClick={() => !n.readAt && markRead.mutate(n.id)}
                  className={`flex items-start gap-3 whitespace-normal rounded-md px-3 py-3 ${!n.readAt ? "bg-primary-wash" : ""}`}
                >
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-harbor-soft text-harbor"><Icon className="h-3.5 w-3.5" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      {n.title}
                      {!n.readAt && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />}
                    </div>
                    <p className="mt-0.5 text-[11px] text-subtle">{n.body}</p>
                    <div className="mt-1 text-[10px] text-subtle/70">
                      {new Date(n.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </div>
                  </div>
                </DropdownMenuItem>
              );
            })}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
