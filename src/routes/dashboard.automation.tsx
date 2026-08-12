import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Zap } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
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
import { Switch } from "@/components/ui/switch";
import {
  createAutomationRule,
  deleteAutomationRule,
  listAutomationRules,
  setAutomationRuleEnabled,
} from "@/lib/api/automation";
import { AUTOMATION_EVENTS } from "@/lib/automationEvents";
import { useNavForRole } from "@/lib/role-nav";
import type { AutomationRule } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/automation")({
  head: () => ({
    meta: [{ title: "Automation — Hospitality Core" }, { name: "robots", content: "noindex" }],
  }),
  component: AutomationPage,
});

const EVENT_LABELS: Record<string, string> = Object.fromEntries(
  AUTOMATION_EVENTS.map((e) => [e.type, e.label]),
);

function AutomationPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const queryClient = useQueryClient();

  const rules = useQuery({
    queryKey: ["automation-rules"],
    queryFn: listAutomationRules,
    enabled: isReady,
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["automation-rules"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doToggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      setAutomationRuleEnabled(id, enabled),
    onSuccess: invalidate,
    onError,
  });
  const doDelete = useMutation({
    mutationFn: deleteAutomationRule,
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

  const all = rules.data ?? [];

  return (
    <OpsShell
      brand="Hospitality"
      role={`Automation · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Zap className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Automation</h1>
        </div>
        <NewRuleDialog onCreated={invalidate} />
      </div>
      <p className="mt-2 text-sm text-subtle">
        When something happens in the property, notify staff automatically — no code, no waiting for
        someone to notice.
      </p>

      <div className="mt-8">
        <Panel title={`Rules · ${all.length}`}>
          {rules.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : all.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">
              No rules yet — add one to get started.
            </p>
          ) : (
            <div className="divide-y divide-hairline">
              {all.map((rule) => (
                <RuleRow
                  key={rule.id}
                  rule={rule}
                  onToggle={(enabled) => doToggle.mutate({ id: rule.id, enabled })}
                  onDelete={() => doDelete.mutate(rule.id)}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

function RuleRow({
  rule,
  onToggle,
  onDelete,
}: {
  rule: AutomationRule;
  onToggle: (enabled: boolean) => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 p-4">
      <div className="min-w-0">
        <div className="text-sm font-medium">{rule.name}</div>
        <div className="mt-0.5 text-[11px] text-subtle">
          When {EVENT_LABELS[rule.triggerEvent] ?? rule.triggerEvent} → "{rule.notificationTitle}"
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <Switch checked={rule.enabled} onCheckedChange={onToggle} />
        <button
          onClick={onDelete}
          className="text-subtle hover:text-destructive"
          aria-label="Delete rule"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function NewRuleDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [triggerEvent, setTriggerEvent] = useState(AUTOMATION_EVENTS[0].type);
  const [notificationTitle, setNotificationTitle] = useState("");
  const [notificationBody, setNotificationBody] = useState("");

  const availableFields = AUTOMATION_EVENTS.find((e) => e.type === triggerEvent)?.fields ?? [];

  const create = useMutation({
    mutationFn: () =>
      createAutomationRule({ name, triggerEvent, notificationTitle, notificationBody }),
    onSuccess: () => {
      toast.success("Rule created");
      onCreated();
      setOpen(false);
      setName("");
      setTriggerEvent(AUTOMATION_EVENTS[0].type);
      setNotificationTitle("");
      setNotificationBody("");
    },
    onError: () => toast.error("Could not create this rule."),
  });

  const submit = () => {
    if (!name.trim() || !notificationTitle.trim() || !notificationBody.trim()) {
      toast.error("Fill in a name, title and message.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New rule
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New automation rule</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Rule name</Label>
            <Input
              className="mt-1.5"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Alert GM on low stock"
            />
          </div>
          <div>
            <Label>When this happens</Label>
            <Select value={triggerEvent} onValueChange={setTriggerEvent}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AUTOMATION_EVENTS.map((e) => (
                  <SelectItem key={e.type} value={e.type}>
                    {e.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {availableFields.length > 0 && (
              <p className="mt-1.5 text-[11px] text-subtle">
                Available in the message below: {availableFields.map((f) => `{${f}}`).join(", ")}
              </p>
            )}
          </div>
          <div>
            <Label>Notification title</Label>
            <Input
              className="mt-1.5"
              value={notificationTitle}
              onChange={(e) => setNotificationTitle(e.target.value)}
              placeholder="Stock running low"
            />
          </div>
          <div>
            <Label>Notification message</Label>
            <Input
              className="mt-1.5"
              value={notificationBody}
              onChange={(e) => setNotificationBody(e.target.value)}
              placeholder="{itemName} is down to {currentQuantity} {unit}"
            />
          </div>
          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create rule"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
