import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ListChecks, Loader2, Plus, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import {
  createModifierGroup,
  deleteModifierGroup,
  listModifierGroups,
  updateModifierGroup,
  addModifier,
  removeModifier,
  type BarModifierGroup,
} from "@/lib/api/barModifiers";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

// EPIC 1 gap-closure — mirrors dashboard.coffee-shop.modifiers.tsx
// exactly; Bar previously had zero modifier UI at all.

export const Route = createFileRoute("/dashboard/bar/modifiers")({
  head: () => ({ meta: [{ title: "Modifiers — Bar" }, { name: "robots", content: "noindex" }] }),
  component: ModifiersPage,
});

function ModifiersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const groups = useQuery({
    queryKey: ["bar", "modifier-groups", filterPropertyId],
    queryFn: listModifierGroups,
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [minSelect, setMinSelect] = useState("0");
  const [maxSelect, setMaxSelect] = useState("1");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["bar", "modifier-groups"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createModifierGroup({ name, minSelect: Number(minSelect), maxSelect: Number(maxSelect) }),
    onSuccess: () => {
      toast.success("Modifier group created");
      setName("");
      setMinSelect("0");
      setMaxSelect("1");
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateModifierGroup(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteModifierGroup(id),
    onSuccess: () => {
      toast.success("Modifier group removed");
      invalidate();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not remove this modifier group."),
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const rows = groups.data ?? [];

  return (
    <OpsShell
      brand="Hospitality"
      role={`Bar · ${user!.email}`}
      items={navItems}
      propertySwitcher
      breadcrumbs={[{ label: "Bar", to: "/dashboard/bar" }, { label: "Modifiers" }]}
    >
      <div className="flex items-center gap-3">
        <ListChecks className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Modifiers</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Reusable option groups like "Strength" or "Garnish" — attach the same group to as many drinks as you like from the Drinks page.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New modifier group">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Strength" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Min select</span>
                <input type="number" min={0} value={minSelect} onChange={(e) => setMinSelect(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Max select</span>
                <input type="number" min={1} value={maxSelect} onChange={(e) => setMaxSelect(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
              </label>
            </div>
            <p className="text-[11px] text-subtle">Min 0 / Max 1 = optional single choice (e.g. Extra Shot). Min 1 / Max 1 = required (e.g. Glass Size).</p>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add group
            </button>
          </form>
        </Panel>

        <Panel title="Modifier groups">
          {groups.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No modifier groups yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((group) => (
                <ModifierGroupRow
                  key={group.id}
                  group={group}
                  onToggleActive={() => toggleActive.mutate({ id: group.id, isActive: !group.isActive })}
                  onDelete={() => remove.mutate(group.id)}
                  invalidate={invalidate}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

function ModifierGroupRow({
  group,
  onToggleActive,
  onDelete,
  invalidate,
}: {
  group: BarModifierGroup;
  onToggleActive: () => void;
  onDelete: () => void;
  invalidate: () => void;
}) {
  const [modName, setModName] = useState("");
  const [priceDelta, setPriceDelta] = useState("0");
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const inUse = (group._count?.drinkLinks ?? 0) > 0;

  const addOption = useMutation({
    mutationFn: () => addModifier(group.id, { name: modName, priceDelta: Number(priceDelta) || 0 }),
    onSuccess: () => {
      setModName("");
      setPriceDelta("0");
      invalidate();
    },
    onError,
  });
  const removeOption = useMutation({
    mutationFn: (modifierId: string) => removeModifier(group.id, modifierId),
    onSuccess: invalidate,
    onError,
  });

  return (
    <div className="p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-medium">{group.name}</div>
          <div className="text-[11px] text-subtle">
            {group.minSelect === 0 ? "Optional" : `Required (min ${group.minSelect})`} · up to {group.maxSelect}
            {inUse ? ` · linked to ${group._count?.drinkLinks} drink(s)` : ""}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onToggleActive}
            className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
              group.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
            }`}
          >
            {group.isActive ? "Active" : "Inactive"}
          </button>
          <button
            onClick={onDelete}
            disabled={inUse}
            title={inUse ? "Unlink this group from every drink first" : "Delete"}
            className="text-subtle hover:text-destructive disabled:opacity-30"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-3 pl-2">
        {group.modifiers.length > 0 && (
          <div className="grid gap-1.5">
            {group.modifiers.map((mod) => (
              <div key={mod.id} className="flex items-center justify-between text-xs text-subtle">
                <span>
                  {mod.name}
                  {Number(mod.priceDelta) > 0 ? ` (+${currency(Number(mod.priceDelta))})` : ""}
                </span>
                <button onClick={() => removeOption.mutate(mod.id)} className="text-subtle hover:text-destructive">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="mt-2 flex items-center gap-2">
          <input
            value={modName}
            onChange={(e) => setModName(e.target.value)}
            placeholder="Extra shot, Salted rim…"
            className="flex-1 border border-hairline bg-background px-2 py-1 text-xs"
          />
          <input
            type="number"
            step="0.01"
            value={priceDelta}
            onChange={(e) => setPriceDelta(e.target.value)}
            placeholder="+price"
            className="w-20 border border-hairline bg-background px-2 py-1 text-xs"
          />
          <button
            onClick={() => modName.trim() && addOption.mutate()}
            disabled={!modName.trim() || addOption.isPending}
            className="btn-ghost text-xs disabled:opacity-40"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}
