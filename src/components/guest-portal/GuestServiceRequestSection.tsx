import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api/client";
import { createMyServiceRequest, listMyServiceRequests } from "@/lib/api/guest-portal";
import { formatDate } from "@/lib/format";
import type { GuestServiceCategory, GuestServiceRequestStatus } from "@/lib/api/types";

const STATUS_LABEL: Record<GuestServiceRequestStatus, string> = {
  REQUESTED: "Requested",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

const STATUS_TONE: Record<GuestServiceRequestStatus, string> = {
  REQUESTED: "bg-stone text-foreground",
  IN_PROGRESS: "bg-primary/15 text-primary",
  COMPLETED: "bg-primary text-primary-foreground",
  CANCELLED: "bg-destructive/15 text-destructive",
};

// Housekeeping and Concierge are the same shape on the guest side too —
// pick a type, optionally add details, submit, track status. Shared here
// so the two pages differ only in their type list and copy.
export function GuestServiceRequestSection({
  category,
  typeOptions,
}: {
  category: GuestServiceCategory;
  typeOptions: { value: string; label: string }[];
}) {
  const queryClient = useQueryClient();
  const [type, setType] = useState(typeOptions[0]?.value ?? "");
  const [details, setDetails] = useState("");

  const requests = useQuery({
    queryKey: ["guest", "service-requests", category],
    queryFn: () => listMyServiceRequests(category),
  });

  const submit = useMutation({
    mutationFn: () => createMyServiceRequest({ category, type, details: details || undefined }),
    onSuccess: () => {
      toast.success("Request sent");
      setDetails("");
      queryClient.invalidateQueries({ queryKey: ["guest", "service-requests", category] });
    },
    onError: (error: unknown) =>
      toast.error(error instanceof ApiError ? error.message : "Could not send that request."),
  });

  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <div className="bg-card border border-hairline p-8">
        <h2 className="font-display text-xl">New request</h2>
        <div className="mt-6 grid gap-4">
          <div>
            <Label>What do you need?</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {typeOptions.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Details (optional)</Label>
            <Textarea
              className="mt-1.5"
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </div>
          <button
            onClick={() => submit.mutate()}
            disabled={submit.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {submit.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send request"}
          </button>
        </div>
      </div>

      <div>
        <h2 className="font-display text-xl">Your requests</h2>
        <div className="mt-6">
          {requests.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (requests.data ?? []).length === 0 ? (
            <p className="text-sm text-subtle">No requests yet.</p>
          ) : (
            <ul className="divide-y divide-hairline border border-hairline">
              {(requests.data ?? []).map((r) => {
                const option = typeOptions.find((t) => t.value === r.type);
                return (
                  <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                    <div>
                      <div className="font-medium text-sm">{option?.label ?? r.type}</div>
                      {r.details && <p className="mt-0.5 text-xs text-subtle">{r.details}</p>}
                      <div className="mt-1 text-[11px] text-subtle">{formatDate(r.createdAt)}</div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[r.status]}`}
                    >
                      {STATUS_LABEL[r.status]}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
