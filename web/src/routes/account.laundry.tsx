import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Shirt } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { createMyLaundryRequest, listMyLaundryRequests } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import type { LaundryStatus } from "@/lib/api/types";

const STATUS_STEPS: LaundryStatus[] = ["REQUESTED", "IN_PROGRESS", "READY", "DELIVERED"];
const STATUS_LABEL: Record<LaundryStatus, string> = {
  REQUESTED: "Requested",
  IN_PROGRESS: "Being cleaned",
  READY: "Ready",
  DELIVERED: "Delivered",
};

export const Route = createFileRoute("/account/laundry")({
  head: () => ({
    meta: [{ title: "Laundry — Guest Portal" }, { name: "robots", content: "noindex" }],
  }),
  component: LaundryPage,
});

function LaundryPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [items, setItems] = useState("");

  const requests = useQuery({
    queryKey: ["guest", "laundry-requests"],
    queryFn: listMyLaundryRequests,
    enabled: isReady,
  });

  const submit = useMutation({
    mutationFn: () => createMyLaundryRequest({ itemsDescription: items }),
    onSuccess: () => {
      toast.success("Laundry request sent");
      setItems("");
      queryClient.invalidateQueries({ queryKey: ["guest", "laundry-requests"] });
    },
    onError: (error: unknown) =>
      toast.error(error instanceof ApiError ? error.message : "Could not send that request."),
  });

  if (isLoading || !isReady) {
    return (
      <SiteShell portal>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  return (
    <SiteShell portal>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <Shirt className="h-5 w-5 text-primary" />
          <div className="eyebrow">Laundry</div>
        </div>
        <h1 className="display-lg mt-3">Send it down, get it back pressed.</h1>

        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <div className="bg-card border border-hairline p-8">
            <h2 className="font-display text-xl">New request</h2>
            <div className="mt-6 grid gap-4">
              <div>
                <Label>What are you sending?</Label>
                <Textarea
                  className="mt-1.5"
                  rows={3}
                  value={items}
                  onChange={(e) => setItems(e.target.value)}
                  placeholder="2 shirts, 1 pair of trousers"
                />
              </div>
              <button
                onClick={() => {
                  if (!items.trim()) {
                    toast.error("Describe what you're sending.");
                    return;
                  }
                  submit.mutate();
                }}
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
                <p className="text-sm text-subtle">No laundry requests yet.</p>
              ) : (
                <ul className="divide-y divide-hairline border border-hairline">
                  {(requests.data ?? []).map((r) => (
                    <li key={r.id} className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-medium text-sm">{r.itemsDescription}</div>
                          <div className="mt-1 text-[11px] text-subtle">
                            {formatDate(r.createdAt)}
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 flex gap-1.5">
                        {STATUS_STEPS.map((s, i) => {
                          const currentIndex = STATUS_STEPS.indexOf(r.status);
                          const reached = i <= currentIndex;
                          return (
                            <div key={s} className="flex-1">
                              <div className={`h-1 ${reached ? "bg-primary" : "bg-hairline"}`} />
                              <div
                                className={`mt-1 text-[9px] uppercase tracking-wide ${reached ? "text-primary" : "text-subtle"}`}
                              >
                                {STATUS_LABEL[s]}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </SiteShell>
  );
}
