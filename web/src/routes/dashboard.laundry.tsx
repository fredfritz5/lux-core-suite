import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Shirt } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { useNavForRole } from "@/lib/role-nav";
import type { LaundryStatus } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/laundry")({
  head: () => ({
    meta: [{ title: "Laundry — Hospitality Core" }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <PropertyProvider>
      <LaundryPage />
    </PropertyProvider>
  ),
});

const COLUMNS: { key: LaundryStatus; label: string; tone: string }[] = [
  { key: "REQUESTED", label: "Requested", tone: "bg-primary/15 text-primary" },
  { key: "IN_PROGRESS", label: "In progress", tone: "bg-ink text-white" },
  { key: "READY", label: "Ready", tone: "bg-primary text-primary-foreground" },
  { key: "DELIVERED", label: "Delivered", tone: "bg-hairline text-subtle" },
];

function LaundryPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "LAUNDRY", "FRONT_DESK"]);
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const requests = useQuery({
    queryKey: ["laundry-requests", filterPropertyId],
    queryFn: () => listLaundryRequests(filterPropertyId),
    enabled: isReady,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["laundry-requests"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");
  const doStart = useMutation({ mutationFn: startLaundry, onSuccess: invalidate, onError });
  const doMarkReady = useMutation({ mutationFn: markLaundryReady, onSuccess: invalidate, onError });
  const doMarkDelivered = useMutation({
    mutationFn: markLaundryDelivered,
    onSuccess: invalidate,
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = requests.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Laundry · ${user!.email}`} items={[]} navRole={user!.role}>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Shirt className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Laundry</h1>
        </div>
        <div className="flex items-center gap-3">
          <PropertySwitcher />
          <NewRequestDialog onCreated={invalidate} />
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">Every linen and guest laundry request, live.</p>

      {requests.isLoading ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const items = all.filter((r) => r.status === col.key);
            return (
              <div key={col.key} className="border border-hairline bg-card p-4">
                <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
                  <span
                    className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${col.tone}`}
                  >
                    {col.label}
                  </span>
                  <span className="text-xs text-subtle">{items.length}</span>
                </div>
                <div className="grid gap-3">
                  {items.map((r) => (
                    <div key={r.id} className="border border-hairline p-3">
                      <div className="text-sm font-semibold">Room {r.room?.label}</div>
                      <div className="mt-1 text-[11px] text-subtle">{r.itemsDescription}</div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {col.key === "REQUESTED" && (
                          <button
                            onClick={() => doStart.mutate(r.id)}
                            className="btn-ghost text-[11px] px-2 py-1"
                          >
                            Start
                          </button>
                        )}
                        {col.key === "IN_PROGRESS" && (
                          <button
                            onClick={() => doMarkReady.mutate(r.id)}
                            className="btn-primary text-[11px] px-2 py-1"
                          >
                            Mark ready
                          </button>
                        )}
                        {col.key === "READY" && (
                          <button
                            onClick={() => doMarkDelivered.mutate(r.id)}
                            className="btn-primary text-[11px] px-2 py-1"
                          >
                            Mark delivered
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {items.length === 0 && (
                    <div className="border border-dashed border-hairline p-6 text-center text-xs text-subtle">
                      Nothing here
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </OpsShell>
  );
}

function NewRequestDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [itemsDescription, setItemsDescription] = useState("");

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const rooms = useQuery({
    queryKey: ["rooms", propertyId],
    queryFn: () => listRooms(propertyId || undefined),
    enabled: open,
  });

  const create = useMutation({
    mutationFn: () => createLaundryRequest({ propertyId, roomId, itemsDescription }),
    onSuccess: () => {
      toast.success("Laundry request created");
      onCreated();
      setOpen(false);
      setPropertyId("");
      setRoomId("");
      setItemsDescription("");
    },
    onError: () => toast.error("Could not create the request."),
  });

  const submit = () => {
    if (!propertyId || !roomId || !itemsDescription.trim()) {
      toast.error("Fill in property, room, and items.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New request
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New laundry request</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Sent straight to the laundry board.</p>
        <div className="grid gap-4">
          <div>
            <Label>Property</Label>
            <Select value={propertyId} onValueChange={setPropertyId}>
              <SelectTrigger className="mt-1.5">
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
          </div>
          <div>
            <Label>Room</Label>
            <Select value={roomId} onValueChange={setRoomId}>
              <SelectTrigger className="mt-1.5">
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
          </div>
          <div>
            <Label>Items</Label>
            <Input
              className="mt-1.5"
              placeholder="2 towels, 1 bedsheet"
              value={itemsDescription}
              onChange={(e) => setItemsDescription(e.target.value)}
            />
          </div>
          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create request"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
