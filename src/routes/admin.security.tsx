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
import { createSecurityLog, listSecurityLogs, resolveSecurityLog } from "@/lib/api/security";
import { listProperties } from "@/lib/api/tenants";
import { formatDate } from "@/lib/format";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/security")({
  component: Security,
});

const schema = z.object({
  propertyId: z.string().min(1, "Select a property"),
  type: z.enum(["VISITOR", "INCIDENT", "PATROL"]),
  description: z.string().min(1, "Describe what happened"),
});
type FormValues = z.infer<typeof schema>;

function NewLogDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { type: "VISITOR" } });

  const create = useMutation({
    mutationFn: createSecurityLog,
    onSuccess: () => {
      toast.success("Log entry added");
      queryClient.invalidateQueries({ queryKey: ["security-logs"] });
      reset({ type: "VISITOR" });
      setOpen(false);
    },
    onError: () => toast.error("Could not add the log entry."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> New entry
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New security log</DialogTitle>
          <DialogDescription>Visitor entries, incidents, and patrol notes — all in one log.</DialogDescription>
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
            <Label>Type</Label>
            <Controller
              control={control}
              name="type"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="VISITOR">Visitor</SelectItem>
                    <SelectItem value="INCIDENT">Incident</SelectItem>
                    <SelectItem value="PATROL">Patrol</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="description">Description</Label>
            <Input id="description" {...register("description")} />
            {errors.description && <p className="text-xs text-danger">{errors.description.message}</p>}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Add entry
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Security() {
  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();
  const logs = useQuery({
    queryKey: ["security-logs", selectedPropertyId],
    queryFn: () => listSecurityLogs(selectedPropertyId),
  });

  const resolve = useMutation({
    mutationFn: resolveSecurityLog,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["security-logs"] }),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not resolve this entry."),
  });

  const all = logs.data ?? [];
  const unresolved = all.filter((l) => l.type === "INCIDENT" && !l.resolvedAt).length;

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Departments"
        title="Security"
        description="Visitor log, incidents and patrol notes for your property."
        actions={<NewLogDialog />}
      />

      <div className="grid gap-3 md:grid-cols-3">
        <GlassPanel className="p-4">
          <div className="text-eyebrow">Total entries</div>
          <div className="mt-1 font-display text-2xl font-medium tabular-nums">{all.length}</div>
        </GlassPanel>
        <GlassPanel className="p-4">
          <div className="text-eyebrow">Open incidents</div>
          <div className="mt-1 font-display text-2xl font-medium tabular-nums text-danger">{unresolved}</div>
        </GlassPanel>
        <GlassPanel className="p-4">
          <div className="text-eyebrow">Visitors logged</div>
          <div className="mt-1 font-display text-2xl font-medium tabular-nums">
            {all.filter((l) => l.type === "VISITOR").length}
          </div>
        </GlassPanel>
      </div>

      <GlassPanel className="mt-8 overflow-hidden">
        {logs.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : all.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">No entries logged yet.</p>
        ) : (
          <div className="divide-y divide-white/5">
            {all.map((log) => (
              <div key={log.id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <StatusPill
                      tone={log.type === "INCIDENT" ? "danger" : log.type === "PATROL" ? "muted" : "gold"}
                    >
                      {log.type}
                    </StatusPill>
                    {log.type === "INCIDENT" && (
                      <StatusPill tone={log.resolvedAt ? "emerald" : "amber"}>
                        {log.resolvedAt ? "Resolved" : "Open"}
                      </StatusPill>
                    )}
                  </div>
                  <p className="mt-1.5 truncate text-sm text-foreground/90">{log.description}</p>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{formatDate(log.createdAt, "MMM d, HH:mm")}</div>
                </div>
                {log.type === "INCIDENT" && !log.resolvedAt && (
                  <PrimaryButton variant="ghost" size="sm" onClick={() => resolve.mutate(log.id)}>
                    Resolve
                  </PrimaryButton>
                )}
              </div>
            ))}
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
