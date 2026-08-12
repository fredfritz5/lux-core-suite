import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Loader2, Plus, Radio, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useAuth, useRequireAuth } from "@/hooks/use-auth";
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
  createChannel,
  deleteChannel,
  getOtaChannelReport,
  listChannels,
  updateChannelCommissionRate,
} from "@/lib/api/channels";
import { API_URL } from "@/lib/api/client";
import { listRooms } from "@/lib/api/tenants";
import { currency } from "@/lib/format";
import { useNavForRole } from "@/lib/role-nav";
import type { ChannelPlatform, OtaChannelReportRow } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/channels")({
  head: () => ({
    meta: [{ title: "OTA Channels — Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: ChannelsPage,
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

function ChannelsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const { data: auth } = useAuth();
  const tenantId = auth?.user.tenantId;
  const queryClient = useQueryClient();

  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: isReady });
  const channels = useQuery({ queryKey: ["channels"], queryFn: listChannels, enabled: isReady });

  const remove = useMutation({
    mutationFn: deleteChannel,
    onSuccess: () => {
      toast.success("Channel disconnected");
      queryClient.invalidateQueries({ queryKey: ["channels"] });
    },
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not disconnect the channel."),
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const roomOptions = (rooms.data ?? []).map((r) => ({ id: r.id, label: r.label }));

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Radio className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">OTA Channels</h1>
        </div>
        <ConnectChannelDialog
          roomOptions={roomOptions}
          onConnected={() => queryClient.invalidateQueries({ queryKey: ["channels"] })}
        />
      </div>
      <p className="mt-2 text-sm text-subtle">
        Two-way calendar sync with Booking.com, Airbnb, and any other iCal-based channel — no
        double-booking, no manual blocking.
      </p>

      <div className="mt-8 grid gap-6 xl:grid-cols-2">
        <Panel title="Importing from">
          {channels.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (channels.data ?? []).length === 0 ? (
            <p className="p-6 text-sm text-subtle">
              No channels connected yet. Connect a room's Booking.com or Airbnb calendar to start
              blocking those dates here automatically.
            </p>
          ) : (
            <div className="divide-y divide-hairline">
              {(channels.data ?? []).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{c.room?.label ?? "Room"}</div>
                    <div className="mt-0.5 text-[11px] text-subtle">
                      {PLATFORM_LABELS[c.platform]} ·{" "}
                      {c.lastSyncAt
                        ? `synced ${new Date(c.lastSyncAt).toLocaleString()}`
                        : "not yet synced"}
                    </div>
                    {c.lastSyncError && (
                      <div className="mt-0.5 text-[11px] text-destructive">{c.lastSyncError}</div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        c.lastSyncError
                          ? "bg-primary/15 text-primary"
                          : "bg-primary text-primary-foreground"
                      }`}
                    >
                      {c.lastSyncError ? "Sync error" : "Active"}
                    </span>
                    <button
                      onClick={() => remove.mutate(c.id)}
                      disabled={remove.isPending}
                      className="p-1.5 text-subtle hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Give OTAs your availability">
          {rooms.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : roomOptions.length === 0 || !tenantId ? (
            <p className="p-6 text-sm text-subtle">Add a room first to get its calendar link.</p>
          ) : (
            <>
              <p className="px-6 pt-4 text-xs text-subtle">
                Paste a room's link into Booking.com/Airbnb's "import calendar" field so they block
                dates you've already booked direct.
              </p>
              <div className="mt-2 divide-y divide-hairline">
                {roomOptions.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{r.label}</div>
                      <div className="mt-0.5 truncate text-[11px] text-subtle">
                        {exportUrl(tenantId, r.id)}
                      </div>
                    </div>
                    <button
                      onClick={() => copy(exportUrl(tenantId, r.id), "Calendar link")}
                      className="btn-ghost text-xs shrink-0"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </Panel>
      </div>

      <div className="mt-8">
        <OtaRevenuePanel />
      </div>
    </OpsShell>
  );
}

function OtaRevenuePanel() {
  const report = useQuery({ queryKey: ["reports", "ota-channels"], queryFn: getOtaChannelReport });

  return (
    <Panel title="Revenue & commission by channel">
      {report.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (report.data ?? []).length === 0 ? (
        <p className="p-6 text-sm text-subtle">
          Connect a channel above to start seeing its revenue, commission, and cancellation rate
          here.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                <th className="px-6 py-3">Channel</th>
                <th className="px-6 py-3">Bookings</th>
                <th className="px-6 py-3">Cancellation rate</th>
                <th className="px-6 py-3">Revenue</th>
                <th className="px-6 py-3">Commission rate</th>
                <th className="px-6 py-3">Commission</th>
                <th className="px-6 py-3">Net revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {(report.data ?? []).map((row) => (
                <OtaRevenueRow key={row.channelId} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function OtaRevenueRow({ row }: { row: OtaChannelReportRow }) {
  const [rate, setRate] = useState(row.commissionRatePercent?.toString() ?? "");
  const queryClient = useQueryClient();

  const save = useMutation({
    mutationFn: (value: number | null) => updateChannelCommissionRate(row.channelId, value),
    onSuccess: () => {
      toast.success("Commission rate saved");
      queryClient.invalidateQueries({ queryKey: ["reports", "ota-channels"] });
    },
    onError: () => toast.error("Could not save the commission rate."),
  });

  return (
    <tr className="hover:bg-stone/60 transition">
      <td className="px-6 py-3">
        <div className="font-medium">{PLATFORM_LABELS[row.platform]}</div>
        <div className="text-[11px] text-subtle">{row.roomLabel}</div>
      </td>
      <td className="px-6 py-3">{row.totalReservations}</td>
      <td className="px-6 py-3">{row.cancellationRate}%</td>
      <td className="px-6 py-3">{currency(row.revenue)}</td>
      <td className="px-6 py-3">
        <div className="flex items-center gap-1.5">
          <Input
            type="number"
            min={0}
            max={100}
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            onBlur={() => {
              const next = rate.trim() === "" ? null : Number(rate);
              if (next !== row.commissionRatePercent) save.mutate(next);
            }}
            className="w-20 h-8 text-sm"
            placeholder="—"
          />
          <span className="text-subtle text-xs">%</span>
        </div>
      </td>
      <td className="px-6 py-3">{row.commission !== null ? currency(row.commission) : "—"}</td>
      <td className="px-6 py-3">{row.netRevenue !== null ? currency(row.netRevenue) : "—"}</td>
    </tr>
  );
}

function ConnectChannelDialog({
  roomOptions,
  onConnected,
}: {
  roomOptions: { id: string; label: string }[];
  onConnected: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [roomId, setRoomId] = useState("");
  const [platform, setPlatform] = useState<ChannelPlatform>("BOOKING_COM");
  const [importUrl, setImportUrl] = useState("");

  const connect = useMutation({
    mutationFn: () => createChannel({ roomId, platform, importUrl }),
    onSuccess: () => {
      toast.success("Channel connected — it will start syncing on the next poll");
      onConnected();
      setOpen(false);
      setRoomId("");
      setPlatform("BOOKING_COM");
      setImportUrl("");
    },
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not connect the channel."),
  });

  const submit = () => {
    if (!roomId || !importUrl.trim()) {
      toast.error("Select a room and paste the calendar URL.");
      return;
    }
    connect.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Connect channel
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Connect an OTA calendar</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Paste the iCal export link Booking.com or Airbnb gives you for a specific room/listing.
          We'll poll it every 15 minutes and block those dates here automatically.
        </p>
        <div className="grid gap-4">
          <div>
            <Label>Room</Label>
            <Select value={roomId} onValueChange={setRoomId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue
                  placeholder={roomOptions.length ? "Select room" : "Add a room first"}
                />
              </SelectTrigger>
              <SelectContent>
                {roomOptions.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Platform</Label>
            <Select value={platform} onValueChange={(v) => setPlatform(v as ChannelPlatform)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="BOOKING_COM">Booking.com</SelectItem>
                <SelectItem value="AIRBNB">Airbnb</SelectItem>
                <SelectItem value="OTHER">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Calendar (.ics) URL</Label>
            <Input
              className="mt-1.5"
              placeholder="https://admin.booking.com/.../calendar.ics"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
            />
          </div>
          <button
            onClick={submit}
            disabled={connect.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {connect.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Connect"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
