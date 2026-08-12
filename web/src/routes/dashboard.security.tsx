import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, ShieldAlert } from "lucide-react";
import { OpsShell, StatCard } from "@/components/ops/OpsShell";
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
import { createSecurityLog, listSecurityLogs, resolveSecurityLog } from "@/lib/api/security";
import { listProperties } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import type { SecurityLogType } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/security")({
  head: () => ({
    meta: [{ title: "Security — Hospitality Core" }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <PropertyProvider>
      <SecurityPage />
    </PropertyProvider>
  ),
});

const TYPE_TONE: Record<SecurityLogType, string> = {
  VISITOR: "bg-primary/15 text-primary",
  INCIDENT: "bg-destructive/15 text-destructive",
  PATROL: "bg-hairline text-subtle",
};

function SecurityPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "SECURITY"]);
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const logs = useQuery({
    queryKey: ["security-logs", filterPropertyId],
    queryFn: () => listSecurityLogs(filterPropertyId),
    enabled: isReady,
  });

  const resolve = useMutation({
    mutationFn: resolveSecurityLog,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["security-logs"] }),
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not resolve this entry."),
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = logs.data ?? [];
  const unresolved = all.filter((l) => l.type === "INCIDENT" && !l.resolvedAt).length;
  const visitors = all.filter((l) => l.type === "VISITOR").length;

  return (
    <OpsShell
      brand="Hospitality"
      role={`Security · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <ShieldAlert className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Security</h1>
        </div>
        <div className="flex items-center gap-3">
          <PropertySwitcher />
          <NewLogDialog
            onCreated={() => queryClient.invalidateQueries({ queryKey: ["security-logs"] })}
          />
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Visitor log, incidents and patrol notes for your property.
      </p>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <StatCard label="Total entries" value={String(all.length)} tone="primary" />
        <StatCard label="Open incidents" value={String(unresolved)} tone="dark" />
        <StatCard label="Visitors logged" value={String(visitors)} />
      </div>

      <div className="mt-8 border border-hairline bg-card">
        {logs.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-subtle" />
          </div>
        ) : all.length === 0 ? (
          <p className="p-8 text-center text-sm text-subtle">No entries logged yet.</p>
        ) : (
          <div className="divide-y divide-hairline">
            {all.map((log) => (
              <div key={log.id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 text-[10px] uppercase tracking-wide font-medium ${TYPE_TONE[log.type]}`}
                    >
                      {log.type}
                    </span>
                    {log.type === "INCIDENT" && (
                      <span
                        className={`px-2 py-0.5 text-[10px] uppercase tracking-wide font-medium ${
                          log.resolvedAt
                            ? "bg-primary text-primary-foreground"
                            : "bg-primary/15 text-primary"
                        }`}
                      >
                        {log.resolvedAt ? "Resolved" : "Open"}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 truncate text-sm">{log.description}</p>
                  <div className="mt-0.5 text-[11px] text-subtle">
                    {new Date(log.createdAt).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </div>
                </div>
                {log.type === "INCIDENT" && !log.resolvedAt && (
                  <button
                    onClick={() => resolve.mutate(log.id)}
                    className="btn-ghost text-xs shrink-0"
                  >
                    Resolve
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </OpsShell>
  );
}

function NewLogDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState("");
  const [type, setType] = useState<SecurityLogType>("VISITOR");
  const [description, setDescription] = useState("");

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });

  const create = useMutation({
    mutationFn: () => createSecurityLog({ propertyId, type, description }),
    onSuccess: () => {
      toast.success("Log entry added");
      onCreated();
      setOpen(false);
      setPropertyId("");
      setType("VISITOR");
      setDescription("");
    },
    onError: () => toast.error("Could not add the log entry."),
  });

  const submit = () => {
    if (!propertyId || !description.trim()) {
      toast.error("Select a property and describe what happened.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New entry
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New security log</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Visitor entries, incidents, and patrol notes — all in one log.
        </p>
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
            <Label>Type</Label>
            <Select value={type} onValueChange={(v) => setType(v as SecurityLogType)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="VISITOR">Visitor</SelectItem>
                <SelectItem value="INCIDENT">Incident</SelectItem>
                <SelectItem value="PATROL">Patrol</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Description</Label>
            <Input
              className="mt-1.5"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add entry"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
