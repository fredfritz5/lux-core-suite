import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { assignGuestServiceRequest, listGuestServiceRequests, updateGuestServiceRequestStatus } from "@/lib/api/guest-services";
import { listStaff } from "@/lib/api/staff";
import { useCapabilities } from "@/hooks/use-capabilities";
import { can } from "@/lib/capabilities/model";
import type { GuestServiceCategory, GuestServiceRequestStatus } from "@/lib/api/types";

const UNASSIGNED = "UNASSIGNED";

const STATUS_OPTIONS: GuestServiceRequestStatus[] = ["REQUESTED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

// Shared by Housekeeping (category="HOUSEKEEPING") and Front Desk
// (category="CONCIERGE") — same underlying GuestServiceRequest table,
// just filtered differently per department.
export function GuestServiceRequestsPanel({
  category,
  typeLabels,
}: {
  category: GuestServiceCategory;
  typeLabels: Record<string, string>;
}) {
  const queryClient = useQueryClient();
  const requests = useQuery({
    queryKey: ["guest-service-requests", category],
    queryFn: () => listGuestServiceRequests(category),
  });
  // The staff list only feeds the "assign to" picker. GET /staff needs the staff capability, which
  // roles such as Housekeeping lack, so ask only when the user can use it (otherwise it was a 403 on
  // every load of this panel).
  const capabilities = useCapabilities();
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => listStaff(), enabled: can(capabilities, "staff") });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: GuestServiceRequestStatus }) =>
      updateGuestServiceRequestStatus(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["guest-service-requests", category] }),
    onError: () => toast.error("Could not update that request."),
  });

  const assign = useMutation({
    mutationFn: ({ id, assignedToStaffId }: { id: string; assignedToStaffId: string | null }) =>
      assignGuestServiceRequest(id, assignedToStaffId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["guest-service-requests", category] }),
    onError: () => toast.error("Could not assign that request."),
  });

  const requestsData = requests.data ?? [];
  const staffData = staff.data ?? [];

  return (
    <Panel title={`Guest requests · ${requestsData.length}`}>
      {requests.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : requestsData.length === 0 ? (
        <p className="p-6 text-sm text-subtle">No guest requests yet.</p>
      ) : (
        <div className="divide-y divide-hairline">
          {requestsData.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="text-sm font-medium">{typeLabels[r.type] ?? r.type}</div>
                <div className="mt-0.5 text-[11px] text-subtle">
                  {r.guest?.name} {r.room && `· Room ${r.room.label}`}
                </div>
                {r.details && <p className="mt-1 text-xs text-subtle">{r.details}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Select
                  value={r.assignedToStaffId ?? UNASSIGNED}
                  onValueChange={(v) =>
                    assign.mutate({ id: r.id, assignedToStaffId: v === UNASSIGNED ? null : v })
                  }
                >
                  <SelectTrigger className="w-32 text-xs">
                    <SelectValue placeholder="Unassigned" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                    {staffData.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={r.status}
                  onValueChange={(v) => updateStatus.mutate({ id: r.id, status: v as GuestServiceRequestStatus })}
                >
                  <SelectTrigger className="w-36 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s.replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
