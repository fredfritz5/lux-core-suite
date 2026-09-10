import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Inbox } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { Badge } from "@/components/ui/badge";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { listGuestRequestsQueue } from "@/lib/api/guestRequests";
import { useNavForRole } from "@/lib/role-nav";
import type { GuestRequestQueueItem, GuestRequestSource } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/guest-requests")({
  head: () => ({ meta: [{ title: "Guest Requests | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: () => <GuestRequestsPage />,
});

const SOURCE_LABELS: Record<GuestRequestSource, string> = {
  HOUSEKEEPING: "Housekeeping",
  CONCIERGE: "Concierge",
  KITCHEN: "Room service",
  LAUNDRY: "Laundry",
  ENQUIRY: "Website enquiry",
};

const SOURCE_TONE: Record<GuestRequestSource, string> = {
  HOUSEKEEPING: "bg-primary/15 text-primary",
  CONCIERGE: "bg-stone text-foreground",
  KITCHEN: "bg-ink text-white",
  LAUNDRY: "bg-hairline text-subtle",
  ENQUIRY: "bg-destructive/15 text-destructive",
};

const SOURCES: GuestRequestSource[] = ["HOUSEKEEPING", "CONCIERGE", "KITCHEN", "LAUNDRY", "ENQUIRY"];

// GuestRequestQueueItem.status is a free-text string aggregated from several
// modules' own status enums (kitchen, laundry, guest service) — no single
// Record<Status, ...> map applies, so tone is derived from the status text
// with isOpen as the fallback signal.
function requestStatusVariant(status: string, isOpen: boolean): "success" | "warning" | "error" | "info" {
  const normalized = status.toUpperCase();
  if (normalized === "CANCELLED" || normalized === "VOIDED") return "error";
  if (normalized === "COMPLETED" || normalized === "DELIVERED" || normalized === "PAID") return "success";
  if (normalized === "READY") return "info";
  return isOpen ? "warning" : "success";
}

// Read-only by design: this page aggregates requests that already have a
// real place to be worked (Housekeeping/Concierge on their own panels,
// Kitchen and Laundry on their own dashboards) — it exists so Front Desk
// and GM can see the whole guest-request picture in one place, not to
// duplicate each department's own status-management UI. Actioning an item
// still happens on its home dashboard.
function GuestRequestsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "FRONT_DESK"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const [sourceFilter, setSourceFilter] = useState<GuestRequestSource | "ALL">("ALL");
  const [openOnly, setOpenOnly] = useState(true);

  const queue = useQuery({
    queryKey: ["guest-requests-queue", filterPropertyId],
    queryFn: () => listGuestRequestsQueue({ propertyId: filterPropertyId }),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = queue.data ?? [];
  const visible = all.filter((item) => (sourceFilter === "ALL" || item.source === sourceFilter) && (!openOnly || item.isOpen));
  const openCount = all.filter((item) => item.isOpen).length;

  return (
    <OpsShell brand="Hospitality" role={`Guest Requests · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Inbox className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Guest Requests</h1>
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Every guest-initiated ask across departments, in one queue: housekeeping, concierge, room service and laundry.
      </p>

      <div className="mt-6 grid gap-4 grid-cols-2 md:grid-cols-4">
        <StatCard label="Open now" value={String(openCount)} tone="primary" />
        {SOURCES.map((source) => (
          <StatCard key={source} label={SOURCE_LABELS[source]} value={String(all.filter((i) => i.source === source && i.isOpen).length)} sub="open" />
        ))}
      </div>

      <Panel
        title="Requests"
        action={
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-subtle">
              <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
              Open only
            </label>
            <select
              className="h-8 border border-hairline bg-card px-2 text-xs"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as GuestRequestSource | "ALL")}
            >
              <option value="ALL">All departments</option>
              {SOURCES.map((source) => (
                <option key={source} value={source}>
                  {SOURCE_LABELS[source]}
                </option>
              ))}
            </select>
          </div>
        }
      >
        {queue.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : visible.length === 0 ? (
          <div className="p-10 text-center text-sm text-subtle">Nothing here.</div>
        ) : (
          <div className="divide-y divide-hairline">
            {visible.map((item) => (
              <RequestRow key={`${item.source}-${item.id}`} item={item} />
            ))}
          </div>
        )}
      </Panel>
    </OpsShell>
  );
}

function RequestRow({ item }: { item: GuestRequestQueueItem }) {
  return (
    <div className="flex items-center justify-between gap-4 p-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className={`px-1.5 py-0.5 text-[9px] uppercase tracking-wide font-medium ${SOURCE_TONE[item.source]}`}>
            {SOURCE_LABELS[item.source]}
          </span>
          <span className="text-sm font-medium truncate">{item.summary}</span>
        </div>
        <div className="mt-0.5 text-xs text-subtle">
          {item.guestLabel}
          {item.roomLabel ? ` · Room ${item.roomLabel}` : ""} · {new Date(item.createdAt).toLocaleString()}
        </div>
      </div>
      <Badge variant={requestStatusVariant(item.status, item.isOpen)} className="shrink-0">
        {item.status.replace(/_/g, " ")}
      </Badge>
    </div>
  );
}
