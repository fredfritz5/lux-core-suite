import { Bell, CreditCard, UtensilsCrossed, CalendarPlus, CalendarX, BedDouble, MessageCircle, Info } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listNotifications, markNotificationRead } from "@/lib/api/notifications";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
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

export function NotificationBell() {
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
        <button className="relative rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 grid h-3.5 w-3.5 place-items-center rounded-full bg-gold text-[9px] font-semibold text-background">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        {all.length === 0 ? (
          <div className="p-4 text-center text-xs text-muted-foreground">No notifications yet.</div>
        ) : (
          <div className="max-h-96 overflow-y-auto">
            {all.map((n: Notification) => {
              const Icon = ICONS[n.type] ?? Info;
              return (
                <DropdownMenuItem
                  key={n.id}
                  onClick={() => !n.readAt && markRead.mutate(n.id)}
                  className={cn("flex items-start gap-2.5 whitespace-normal py-2.5", !n.readAt && "bg-white/[0.03]")}
                >
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                      {n.title}
                      {!n.readAt && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald" />}
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{n.body}</p>
                    <div className="mt-1 text-[10px] text-muted-foreground/70">
                      {formatDate(n.createdAt, "MMM d, HH:mm")}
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
