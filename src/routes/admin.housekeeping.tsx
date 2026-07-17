import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { StatusPill } from "@/components/hospitality/status-pill";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { listRooms } from "@/lib/api/tenants";
import {
  failInspection,
  flagOutOfService,
  markBackInService,
  passInspection,
  startCleaning,
  submitForInspection,
} from "@/lib/api/housekeeping";
import type { Room, RoomStatus } from "@/lib/api/types";

export const Route = createFileRoute("/admin/housekeeping")({
  component: Housekeeping,
});

const columns: { key: RoomStatus; label: string; tone: "amber" | "emerald" | "gold" | "muted" | "danger" }[] = [
  { key: "DIRTY", label: "To clean", tone: "amber" },
  { key: "CLEANING", label: "Cleaning", tone: "emerald" },
  { key: "INSPECTION", label: "Inspection", tone: "gold" },
  { key: "READY", label: "Ready", tone: "muted" },
  { key: "OUT_OF_SERVICE", label: "Out of service", tone: "danger" },
];

function Housekeeping() {
  const queryClient = useQueryClient();
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: listRooms });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["rooms"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doStartCleaning = useMutation({ mutationFn: startCleaning, onSuccess: invalidate, onError });
  const doSubmitForInspection = useMutation({ mutationFn: submitForInspection, onSuccess: invalidate, onError });
  const doPassInspection = useMutation({ mutationFn: passInspection, onSuccess: invalidate, onError });
  const doFailInspection = useMutation({ mutationFn: failInspection, onSuccess: invalidate, onError });
  const doFlagOutOfService = useMutation({ mutationFn: flagOutOfService, onSuccess: invalidate, onError });
  const doMarkBackInService = useMutation({ mutationFn: markBackInService, onSuccess: invalidate, onError });

  const all = rooms.data ?? [];

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Live board"
        title="Housekeeping"
        description="Every room's real servicing status. Move a room forward as work happens — nothing here is simulated."
      />

      {rooms.isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-5">
          {columns.map((col) => {
            const items = all.filter((r) => r.status === col.key);
            return (
              <GlassPanel key={col.key} className="flex flex-col p-4">
                <div className="mb-4 flex items-center justify-between border-b border-white/5 pb-3">
                  <div className="flex items-center gap-2">
                    <StatusPill tone={col.tone}>{col.label}</StatusPill>
                    <span className="text-xs text-muted-foreground">{items.length}</span>
                  </div>
                </div>
                <div className="space-y-3">
                  {items.map((r: Room) => (
                    <div
                      key={r.id}
                      className="rounded-md bg-white/[0.03] p-3 ring-1 ring-white/5 transition-colors hover:bg-white/[0.06]"
                    >
                      <div className="font-mono text-xs font-semibold text-foreground">Room {r.label}</div>
                      <div className="mt-1 text-[11px] text-muted-foreground">{r.roomType?.name}</div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {col.key === "DIRTY" && (
                          <PrimaryButton
                            variant="ghost"
                            size="sm"
                            onClick={() => doStartCleaning.mutate(r.id)}
                          >
                            Start cleaning
                          </PrimaryButton>
                        )}
                        {col.key === "CLEANING" && (
                          <PrimaryButton
                            variant="ghost"
                            size="sm"
                            onClick={() => doSubmitForInspection.mutate(r.id)}
                          >
                            Submit for inspection
                          </PrimaryButton>
                        )}
                        {col.key === "INSPECTION" && (
                          <>
                            <PrimaryButton
                              variant="emerald"
                              size="sm"
                              onClick={() => doPassInspection.mutate(r.id)}
                            >
                              Pass
                            </PrimaryButton>
                            <PrimaryButton
                              variant="ghost"
                              size="sm"
                              onClick={() => doFailInspection.mutate(r.id)}
                            >
                              Fail
                            </PrimaryButton>
                          </>
                        )}
                        {col.key === "OUT_OF_SERVICE" && (
                          <PrimaryButton
                            variant="emerald"
                            size="sm"
                            onClick={() => doMarkBackInService.mutate(r.id)}
                          >
                            Back in service
                          </PrimaryButton>
                        )}
                        {col.key !== "OUT_OF_SERVICE" && col.key !== "READY" && (
                          <PrimaryButton
                            variant="outline"
                            size="sm"
                            onClick={() => doFlagOutOfService.mutate(r.id)}
                          >
                            Flag OOS
                          </PrimaryButton>
                        )}
                      </div>
                    </div>
                  ))}
                  {items.length === 0 && (
                    <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-muted-foreground">
                      Nothing here
                    </div>
                  )}
                </div>
              </GlassPanel>
            );
          })}
        </div>
      )}
    </div>
  );
}
