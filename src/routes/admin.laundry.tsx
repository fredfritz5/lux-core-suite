import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { StatusPill } from "@/components/hospitality/status-pill";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createLaundryRequest,
  listLaundryRequests,
  markLaundryDelivered,
  markLaundryReady,
  startLaundry,
} from "@/lib/api/laundry";
import { listProperties, listRooms } from "@/lib/api/tenants";
import type { LaundryStatus } from "@/lib/api/types";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/laundry")({
  component: Laundry,
});

const columns: { key: LaundryStatus; label: string; tone: "amber" | "emerald" | "gold" | "muted" }[] = [
  { key: "REQUESTED", label: "Requested", tone: "amber" },
  { key: "IN_PROGRESS", label: "In progress", tone: "gold" },
  { key: "READY", label: "Ready", tone: "emerald" },
  { key: "DELIVERED", label: "Delivered", tone: "muted" },
];

const schema = z.object({
  propertyId: z.string().min(1, "Select a property"),
  roomId: z.string().min(1, "Select a room"),
  itemsDescription: z.string().min(1, "Describe the items"),
});
type FormValues = z.infer<typeof schema>;

function NewRequestDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: open });
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const create = useMutation({
    mutationFn: createLaundryRequest,
    onSuccess: () => {
      toast.success("Laundry request created");
      queryClient.invalidateQueries({ queryKey: ["laundry-requests"] });
      reset();
      setOpen(false);
    },
    onError: () => toast.error("Could not create the request."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> New request
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New laundry request</DialogTitle>
          <DialogDescription>Sent straight to the laundry board.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Property</Label>
            <Controller
              control={control}
              name="propertyId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select property" />
                  </SelectTrigger>
                  <SelectContent>
                    {(properties.data ?? []).map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.propertyId && <p className="text-xs text-danger">{errors.propertyId.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Room</Label>
            <Controller
              control={control}
              name="roomId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select room" />
                  </SelectTrigger>
                  <SelectContent>
                    {(rooms.data ?? []).map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.roomId && <p className="text-xs text-danger">{errors.roomId.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="itemsDescription">Items</Label>
            <Input id="itemsDescription" placeholder="2 towels, 1 bedsheet" {...register("itemsDescription")} />
            {errors.itemsDescription && (
              <p className="text-xs text-danger">{errors.itemsDescription.message}</p>
            )}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Create request
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Laundry() {
  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();
  const requests = useQuery({
    queryKey: ["laundry-requests", selectedPropertyId],
    queryFn: () => listLaundryRequests(selectedPropertyId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["laundry-requests"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doStart = useMutation({ mutationFn: startLaundry, onSuccess: invalidate, onError });
  const doMarkReady = useMutation({ mutationFn: markLaundryReady, onSuccess: invalidate, onError });
  const doMarkDelivered = useMutation({ mutationFn: markLaundryDelivered, onSuccess: invalidate, onError });

  const all = requests.data ?? [];

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Departments"
        title="Laundry"
        description="Every linen and guest laundry request, live."
        actions={<NewRequestDialog />}
      />

      {requests.isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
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
                  {items.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-md bg-white/[0.03] p-3 ring-1 ring-white/5 transition-colors hover:bg-white/[0.06]"
                    >
                      <div className="text-sm font-semibold text-foreground">Room {r.room?.label}</div>
                      <div className="mt-1 text-[11px] text-muted-foreground">{r.itemsDescription}</div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {col.key === "REQUESTED" && (
                          <PrimaryButton variant="ghost" size="sm" onClick={() => doStart.mutate(r.id)}>
                            Start
                          </PrimaryButton>
                        )}
                        {col.key === "IN_PROGRESS" && (
                          <PrimaryButton variant="emerald" size="sm" onClick={() => doMarkReady.mutate(r.id)}>
                            Mark ready
                          </PrimaryButton>
                        )}
                        {col.key === "READY" && (
                          <PrimaryButton variant="emerald" size="sm" onClick={() => doMarkDelivered.mutate(r.id)}>
                            Mark delivered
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
