import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { RestrictedNotice } from "@/components/hospitality/restricted-notice";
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
import { useAuth } from "@/hooks/use-auth";
import { createChannel, deleteChannel, listChannels } from "@/lib/api/channels";
import { API_URL } from "@/lib/api/client";
import { listRooms } from "@/lib/api/tenants";
import { formatDate } from "@/lib/format";
import type { ChannelPlatform } from "@/lib/api/types";

export const Route = createFileRoute("/admin/channels")({
  component: Channels,
});

const PLATFORM_LABELS: Record<ChannelPlatform, string> = {
  BOOKING_COM: "Booking.com",
  AIRBNB: "Airbnb",
  OTHER: "Other",
};

function exportUrl(tenantId: string, roomId: string) {
  return `${API_URL}/calendar/${tenantId}/${roomId}.ics`;
}

async function copy(text: string, label: string) {
  await navigator.clipboard.writeText(text);
  toast.success(`${label} copied`);
}

const connectSchema = z.object({
  roomId: z.string().min(1, "Select a room"),
  platform: z.enum(["BOOKING_COM", "AIRBNB", "OTHER"]),
  importUrl: z.string().url("Enter a valid calendar URL"),
});
type ConnectForm = z.infer<typeof connectSchema>;

function ConnectChannelDialog({ roomOptions }: { roomOptions: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<ConnectForm>({ resolver: zodResolver(connectSchema), defaultValues: { platform: "BOOKING_COM" } });

  const connect = useMutation({
    mutationFn: (v: ConnectForm) => createChannel(v),
    onSuccess: () => {
      toast.success("Channel connected — it will start syncing on the next poll");
      queryClient.invalidateQueries({ queryKey: ["channels"] });
      reset({ platform: "BOOKING_COM" });
      setOpen(false);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not connect the channel."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> Connect channel
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Connect an OTA calendar</DialogTitle>
          <DialogDescription>
            Paste the iCal export link Booking.com or Airbnb gives you for a specific room/listing. We'll poll it
            every 15 minutes and block those dates here automatically.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => connect.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Room</Label>
            <Controller
              control={control}
              name="roomId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue placeholder={roomOptions.length ? "Select room" : "Add a room first"} />
                  </SelectTrigger>
                  <SelectContent>
                    {roomOptions.map((r) => (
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
            <Label>Platform</Label>
            <Controller
              control={control}
              name="platform"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BOOKING_COM">Booking.com</SelectItem>
                    <SelectItem value="AIRBNB">Airbnb</SelectItem>
                    <SelectItem value="OTHER">Other</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-url">Calendar (.ics) URL</Label>
            <Input id="c-url" placeholder="https://admin.booking.com/.../calendar.ics" {...register("importUrl")} />
            {errors.importUrl && <p className="text-xs text-danger">{errors.importUrl.message}</p>}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={connect.isPending}>
              {connect.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Connect
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Channels() {
  const { data: auth } = useAuth();
  const allowed = auth?.user.role === "OWNER" || auth?.user.role === "GM";
  const tenantId = auth?.user.tenantId;

  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: allowed });
  const channels = useQuery({ queryKey: ["channels"], queryFn: listChannels, enabled: allowed });
  const queryClient = useQueryClient();

  const remove = useMutation({
    mutationFn: deleteChannel,
    onSuccess: () => {
      toast.success("Channel disconnected");
      queryClient.invalidateQueries({ queryKey: ["channels"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not disconnect the channel."),
  });

  if (!allowed) {
    return <RestrictedNotice />;
  }

  const roomOptions = (rooms.data ?? []).map((r) => ({ id: r.id, label: r.label }));

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Setup"
        title="OTA Channels"
        description="Two-way calendar sync with Booking.com, Airbnb, and any other iCal-based channel — no double-booking, no manual blocking."
        actions={<ConnectChannelDialog roomOptions={roomOptions} />}
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <GlassPanel className="overflow-hidden">
          <div className="border-b border-white/5 p-5">
            <div className="text-eyebrow">Connected calendars</div>
            <h2 className="mt-1 font-display text-lg font-medium">Importing from</h2>
          </div>
          {channels.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (channels.data ?? []).length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              No channels connected yet. Connect a room's Booking.com or Airbnb calendar to start blocking those
              dates here automatically.
            </p>
          ) : (
            <div className="divide-y divide-white/5">
              {(channels.data ?? []).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{c.room?.label ?? "Room"}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {PLATFORM_LABELS[c.platform]} ·{" "}
                      {c.lastSyncAt ? `synced ${formatDate(c.lastSyncAt)}` : "not yet synced"}
                    </div>
                    {c.lastSyncError && <div className="mt-0.5 text-[11px] text-danger">{c.lastSyncError}</div>}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <StatusPill tone={c.lastSyncError ? "amber" : "emerald"}>
                      {c.lastSyncError ? "Sync error" : "Active"}
                    </StatusPill>
                    <PrimaryButton
                      variant="ghost"
                      size="sm"
                      onClick={() => remove.mutate(c.id)}
                      disabled={remove.isPending}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </PrimaryButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassPanel>

        <GlassPanel className="overflow-hidden">
          <div className="border-b border-white/5 p-5">
            <div className="text-eyebrow">Export</div>
            <h2 className="mt-1 font-display text-lg font-medium">Give OTAs your availability</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Paste a room's link into Booking.com/Airbnb's "import calendar" field so they block dates you've
              already booked direct.
            </p>
          </div>
          {rooms.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : roomOptions.length === 0 || !tenantId ? (
            <p className="p-5 text-sm text-muted-foreground">Add a room first to get its calendar link.</p>
          ) : (
            <div className="divide-y divide-white/5">
              {roomOptions.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{r.label}</div>
                    <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {exportUrl(tenantId, r.id)}
                    </div>
                  </div>
                  <PrimaryButton
                    variant="ghost"
                    size="sm"
                    onClick={() => copy(exportUrl(tenantId, r.id), "Calendar link")}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </PrimaryButton>
                </div>
              ))}
            </div>
          )}
        </GlassPanel>
      </div>
    </div>
  );
}
