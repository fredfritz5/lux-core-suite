import {
  Bell,
  BedDouble,
  CalendarPlus,
  CalendarX,
  CreditCard,
  Info,
  MessageCircle,
  UtensilsCrossed,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listNotifications, markNotificationRead } from "@/lib/api/notifications";
import type { Notification } from "@/lib/api/types";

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

  const all = notifications.data ?? [];
  const unreadCount = all.filter((n) => !n.readAt).length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={`relative h-10 w-10 grid place-items-center border ${
            dark
              ? "border-white/10 text-white/80 hover:bg-white/5"
              : "border-hairline text-subtle hover:bg-stone/60"
          }`}
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 grid h-3.5 w-3.5 place-items-center rounded-full bg-primary text-[9px] font-semibold text-primary-foreground">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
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
                  className={`flex items-start gap-2.5 whitespace-normal py-2.5 ${!n.readAt ? "bg-stone/60" : ""}`}
                >
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtle" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      {n.title}
                      {!n.readAt && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-subtle">{n.body}</p>
                    <div className="mt-1 text-[10px] text-subtle/70">
                      {new Date(n.createdAt).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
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
