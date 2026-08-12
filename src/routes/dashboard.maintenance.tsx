import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Wrench } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  assignMaintenanceTask,
  cancelMaintenanceTask,
  completeMaintenanceTask,
  createMaintenanceTask,
  listMaintenanceTasks,
  startMaintenanceTask,
} from "@/lib/api/maintenance";
import { listProperties, listRooms, listStaff } from "@/lib/api/tenants";
import { getMyPermissions } from "@/lib/api/permissions";
import { useNavForRole } from "@/lib/role-nav";
import type {
  MaintenanceCategory,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTask,
} from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/maintenance")({
  head: () => ({
    meta: [{ title: "Maintenance — Hospitality Core" }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <PropertyProvider>
      <MaintenancePage />
    </PropertyProvider>
  ),
});

const CATEGORY_LABELS: Record<MaintenanceCategory, string> = {
  ELECTRICAL: "Electrical",
  PLUMBING: "Plumbing",
  HVAC: "HVAC",
  APPLIANCE: "Appliance",
  FURNITURE: "Furniture",
  STRUCTURAL: "Structural",
  PEST_CONTROL: "Pest control",
  OTHER: "Other",
};

const PRIORITY_TONE: Record<MaintenancePriority, string> = {
  LOW: "bg-hairline text-subtle",
  MEDIUM: "bg-stone text-foreground",
  HIGH: "bg-primary/15 text-primary",
  URGENT: "bg-destructive text-destructive-foreground",
};

const COLUMNS: { key: MaintenanceStatus; label: string; tone: string }[] = [
  { key: "REPORTED", label: "Reported", tone: "bg-primary/15 text-primary" },
  { key: "ASSIGNED", label: "Assigned", tone: "bg-stone text-foreground" },
  { key: "IN_PROGRESS", label: "In progress", tone: "bg-ink text-white" },
  { key: "COMPLETED", label: "Completed", tone: "bg-primary text-primary-foreground" },
  { key: "CANCELLED", label: "Cancelled", tone: "bg-hairline text-subtle" },
];

function MaintenancePage() {
  const { user, isLoading, isReady } = useRequireAuth([
    "OWNER",
    "GM",
    "FRONT_DESK",
    "HOUSEKEEPING",
    "SECURITY",
  ]);
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const permissions = useQuery({
    queryKey: ["my-permissions"],
    queryFn: getMyPermissions,
    enabled: isReady,
  });
  const canManage =
    (permissions.data?.resources ?? []).includes("maintenance_manage") || user?.role === "OWNER";

  const tasks = useQuery({
    queryKey: ["maintenance-tasks", filterPropertyId],
    queryFn: () => listMaintenanceTasks({ propertyId: filterPropertyId }),
    enabled: isReady,
  });
  const staff = useQuery({
    queryKey: ["staff"],
    queryFn: listStaff,
    enabled: isReady && canManage,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["maintenance-tasks"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");
  const doAssign = useMutation({
    mutationFn: ({ id, userId }: { id: string; userId: string }) =>
      assignMaintenanceTask(id, userId),
    onSuccess: invalidate,
    onError,
  });
  const doStart = useMutation({ mutationFn: startMaintenanceTask, onSuccess: invalidate, onError });
  const doCancel = useMutation({
    mutationFn: cancelMaintenanceTask,
    onSuccess: invalidate,
    onError,
  });
  const doComplete = useMutation({
    mutationFn: ({ id, ...rest }: { id: string; resolutionNotes?: string; cost?: number }) =>
      completeMaintenanceTask(id, rest),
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

  const all = tasks.data ?? [];

  return (
    <OpsShell
      brand="Hospitality"
      role={`Maintenance · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Wrench className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Maintenance</h1>
        </div>
        <div className="flex items-center gap-3">
          <PropertySwitcher />
          <NewTaskDialog onCreated={invalidate} />
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Every reported issue, room-specific or property-wide, tracked to resolution.
      </p>

      {tasks.isLoading ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {COLUMNS.map((col) => {
            const items = all.filter((t) => t.status === col.key);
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
                  {items.map((t) => (
                    <TaskCard
                      key={t.id}
                      task={t}
                      canManage={canManage}
                      staffOptions={staff.data ?? []}
                      onAssign={(userId) => doAssign.mutate({ id: t.id, userId })}
                      onStart={() => doStart.mutate(t.id)}
                      onCancel={() => doCancel.mutate(t.id)}
                      onComplete={(input) => doComplete.mutate({ id: t.id, ...input })}
                    />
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

function TaskCard({
  task,
  canManage,
  staffOptions,
  onAssign,
  onStart,
  onCancel,
  onComplete,
}: {
  task: MaintenanceTask;
  canManage: boolean;
  staffOptions: { id: string; email: string }[];
  onAssign: (userId: string) => void;
  onStart: () => void;
  onCancel: () => void;
  onComplete: (input: { resolutionNotes?: string; cost?: number }) => void;
}) {
  const [assignee, setAssignee] = useState("");

  return (
    <div className="border border-hairline p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-semibold">
          {task.room?.label ? `Room ${task.room.label}` : "Property-wide"}
        </div>
        <span
          className={`shrink-0 px-1.5 py-0.5 text-[9px] uppercase tracking-wide font-medium ${PRIORITY_TONE[task.priority]}`}
        >
          {task.priority}
        </span>
      </div>
      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-subtle">
        {CATEGORY_LABELS[task.category]}
      </div>
      <div className="mt-1 text-[11px] text-subtle">{task.description}</div>
      {task.assignedTo && (
        <div className="mt-1 text-[11px] text-subtle">Assigned: {task.assignedTo.email}</div>
      )}
      {task.isRecurring && (
        <div className="mt-1 text-[10px] text-subtle">Recurring · every {task.recurAfterDays}d</div>
      )}
      {task.status === "COMPLETED" && (
        <div className="mt-1 text-[11px] text-subtle">
          {task.cost ? `Cost: ${task.cost}` : null}
          {task.resolutionNotes ? ` — ${task.resolutionNotes}` : null}
        </div>
      )}

      {canManage && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {task.status === "REPORTED" && (
            <>
              <Select value={assignee} onValueChange={setAssignee}>
                <SelectTrigger className="h-7 w-32 text-[11px]">
                  <SelectValue placeholder="Assign to…" />
                </SelectTrigger>
                <SelectContent>
                  {staffOptions.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <button
                onClick={() => assignee && onAssign(assignee)}
                disabled={!assignee}
                className="btn-primary text-[11px] px-2 py-1 disabled:opacity-50"
              >
                Assign
              </button>
              <button onClick={onCancel} className="btn-ghost text-[11px] px-2 py-1">
                Cancel
              </button>
            </>
          )}
          {task.status === "ASSIGNED" && (
            <>
              <button onClick={onStart} className="btn-primary text-[11px] px-2 py-1">
                Start
              </button>
              <button onClick={onCancel} className="btn-ghost text-[11px] px-2 py-1">
                Cancel
              </button>
            </>
          )}
          {task.status === "IN_PROGRESS" && (
            <>
              <CompleteTaskDialog onComplete={onComplete} />
              <button onClick={onCancel} className="btn-ghost text-[11px] px-2 py-1">
                Cancel
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function CompleteTaskDialog({
  onComplete,
}: {
  onComplete: (input: { resolutionNotes?: string; cost?: number }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [cost, setCost] = useState("");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-[11px] px-2 py-1">Complete</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Mark this task complete</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Resolution notes (optional)</Label>
            <Textarea
              className="mt-1.5"
              rows={3}
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
            />
          </div>
          <div>
            <Label>Cost (optional, KSh)</Label>
            <Input
              className="mt-1.5"
              type="number"
              min={0}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
          </div>
          <button
            onClick={() => {
              onComplete({
                resolutionNotes: resolutionNotes.trim() || undefined,
                cost: cost.trim() ? Number(cost) : undefined,
              });
              setOpen(false);
              setResolutionNotes("");
              setCost("");
            }}
            className="btn-primary mt-2 justify-center"
          >
            Mark complete
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NewTaskDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [category, setCategory] = useState<MaintenanceCategory>("OTHER");
  const [priority, setPriority] = useState<MaintenancePriority>("MEDIUM");
  const [description, setDescription] = useState("");
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurAfterDays, setRecurAfterDays] = useState("90");

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const rooms = useQuery({
    queryKey: ["rooms", propertyId],
    queryFn: () => listRooms(propertyId || undefined),
    enabled: open && Boolean(propertyId),
  });

  const create = useMutation({
    mutationFn: () =>
      createMaintenanceTask({
        propertyId,
        roomId: roomId || undefined,
        category,
        priority,
        description,
        isRecurring,
        recurAfterDays: isRecurring ? Number(recurAfterDays) : undefined,
      }),
    onSuccess: () => {
      toast.success("Maintenance task reported");
      onCreated();
      setOpen(false);
      setPropertyId("");
      setRoomId("");
      setCategory("OTHER");
      setPriority("MEDIUM");
      setDescription("");
      setIsRecurring(false);
      setRecurAfterDays("90");
    },
    onError: () => toast.error("Could not report this task."),
  });

  const submit = () => {
    if (!propertyId || !description.trim()) {
      toast.error("Select a property and describe the issue.");
      return;
    }
    if (isRecurring && !recurAfterDays.trim()) {
      toast.error("Set how often this recurring task repeats.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Report issue
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Report a maintenance issue</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Property</Label>
            <Select
              value={propertyId}
              onValueChange={(v) => {
                setPropertyId(v);
                setRoomId("");
              }}
            >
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
            <Label>Room (leave blank for a property-wide issue)</Label>
            <Select value={roomId} onValueChange={setRoomId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="No specific room" />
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
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as MaintenanceCategory)}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CATEGORY_LABELS) as MaintenanceCategory[]).map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Priority</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as MaintenancePriority)}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="LOW">Low</SelectItem>
                  <SelectItem value="MEDIUM">Medium</SelectItem>
                  <SelectItem value="HIGH">High</SelectItem>
                  <SelectItem value="URGENT">Urgent</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label>Description</Label>
            <Textarea
              className="mt-1.5"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="AC unit not cooling, making a rattling noise"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={isRecurring} onCheckedChange={setIsRecurring} />
            Recurring preventive task
          </label>
          {isRecurring && (
            <div>
              <Label>Repeat every (days)</Label>
              <Input
                className="mt-1.5 w-32"
                type="number"
                min={1}
                value={recurAfterDays}
                onChange={(e) => setRecurAfterDays(e.target.value)}
              />
            </div>
          )}
          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Report issue"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
