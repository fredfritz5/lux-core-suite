import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Tags, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listMenuCategories, listMenuItems } from "@/lib/api/restaurantMenu";
import {
  listPromotions,
  createPromotion,
  updatePromotion,
  deletePromotion,
  type PromotionDiscountType,
  type PromotionScope,
} from "@/lib/api/promotions";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Restaurant Business Unit Program — promo codes, distinct from the
// per-order manual discount (Kitchen board's "Discount" popover). See
// backend schema.prisma's Promotion comment for why both ultimately
// write through the same discountAmount field, one at a time.

export const Route = createFileRoute("/dashboard/restaurant/promotions")({
  head: () => ({ meta: [{ title: "Promotions — Restaurant" }, { name: "robots", content: "noindex" }] }),
  component: PromotionsPage,
});

function PromotionsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const promotions = useQuery({
    queryKey: ["restaurant", "promotions", filterPropertyId],
    queryFn: listPromotions,
    enabled: isReady,
  });
  const categories = useQuery({ queryKey: ["restaurant", "menu-categories", filterPropertyId], queryFn: listMenuCategories, enabled: isReady });
  const items = useQuery({ queryKey: ["restaurant", "menu-items", filterPropertyId], queryFn: () => listMenuItems(), enabled: isReady });

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [discountType, setDiscountType] = useState<PromotionDiscountType>("PERCENTAGE");
  const [value, setValue] = useState("");
  const [scope, setScope] = useState<PromotionScope>("ORDER");
  const [scopeCategoryId, setScopeCategoryId] = useState("");
  const [scopeMenuItemId, setScopeMenuItemId] = useState("");
  const [minOrderAmount, setMinOrderAmount] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [usageLimit, setUsageLimit] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["restaurant", "promotions"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const reset = () => {
    setCode("");
    setName("");
    setValue("");
    setScope("ORDER");
    setScopeCategoryId("");
    setScopeMenuItemId("");
    setMinOrderAmount("");
    setEndsAt("");
    setUsageLimit("");
  };

  const create = useMutation({
    mutationFn: () =>
      createPromotion({
        code,
        name,
        discountType,
        value: Number(value),
        scope,
        scopeCategoryId: scope === "CATEGORY" ? scopeCategoryId : undefined,
        scopeMenuItemId: scope === "ITEM" ? scopeMenuItemId : undefined,
        minOrderAmount: minOrderAmount ? Number(minOrderAmount) : undefined,
        endsAt: endsAt ? new Date(endsAt).toISOString() : undefined,
        usageLimit: usageLimit ? Number(usageLimit) : undefined,
      }),
    onSuccess: () => {
      toast.success("Promotion created");
      reset();
      invalidate();
    },
    onError,
  });

  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updatePromotion(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deletePromotion(id),
    onSuccess: () => {
      toast.success("Promotion removed");
      invalidate();
    },
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const rows = promotions.data ?? [];
  const canSubmit = code.trim() && name.trim() && value && (scope !== "CATEGORY" || scopeCategoryId) && (scope !== "ITEM" || scopeMenuItemId);

  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Tags className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Promotions</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Promo codes staff redeem at the register — separate from a manager's one-off discount, with its own
        validity window, minimum order, and usage limits.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New promotion">
          <div className="grid gap-4 p-6">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Code</Label>
                <Input className="mt-1.5 uppercase" placeholder="SAVE10" value={code} onChange={(e) => setCode(e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">Name</Label>
                <Input className="mt-1.5" placeholder="10% off" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Discount type</Label>
                <select value={discountType} onChange={(e) => setDiscountType(e.target.value as PromotionDiscountType)} className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm">
                  <option value="PERCENTAGE">Percentage off</option>
                  <option value="FIXED_AMOUNT">Fixed amount off</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">{discountType === "PERCENTAGE" ? "Percent (%)" : "Amount (KSh)"}</Label>
                <Input type="number" min={0} className="mt-1.5" value={value} onChange={(e) => setValue(e.target.value)} />
              </div>
            </div>

            <div>
              <Label className="text-xs">Applies to</Label>
              <select
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value as PromotionScope);
                  setScopeCategoryId("");
                  setScopeMenuItemId("");
                }}
                className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm"
              >
                <option value="ORDER">Whole order</option>
                <option value="CATEGORY">One category</option>
                <option value="ITEM">One menu item</option>
              </select>
            </div>

            {scope === "CATEGORY" && (
              <select value={scopeCategoryId} onChange={(e) => setScopeCategoryId(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm">
                <option value="">Select a category</option>
                {(categories.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            )}
            {scope === "ITEM" && (
              <select value={scopeMenuItemId} onChange={(e) => setScopeMenuItemId(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm">
                <option value="">Select an item</option>
                {(items.data ?? []).map((i) => (
                  <option key={i.id} value={i.id}>{i.name}</option>
                ))}
              </select>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Min. order (optional)</Label>
                <Input type="number" min={0} className="mt-1.5" value={minOrderAmount} onChange={(e) => setMinOrderAmount(e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">Usage limit (optional)</Label>
                <Input type="number" min={1} className="mt-1.5" value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} />
              </div>
            </div>
            <div>
              <Label className="text-xs">Ends (optional)</Label>
              <Input type="datetime-local" className="mt-1.5" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </div>

            <button
              onClick={() => create.mutate()}
              disabled={!canSubmit || create.isPending}
              className="btn-primary justify-center disabled:opacity-50"
            >
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create promotion
            </button>
          </div>
        </Panel>

        <Panel title="Active & past promotions">
          {promotions.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No promotions yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">
                      <span className="font-mono text-xs text-primary">{p.code}</span> · {p.name}
                    </div>
                    <div className="text-[11px] text-subtle">
                      {p.discountType === "PERCENTAGE" ? `${Number(p.value)}% off` : `${currency(Number(p.value))} off`}
                      {p.scope !== "ORDER" && p.scopeItemName && ` · ${p.scopeItemName}`}
                      {p.minOrderAmount && ` · min ${currency(Number(p.minOrderAmount))}`}
                      {p.usageLimit && ` · ${p.timesUsed}/${p.usageLimit} used`}
                      {!p.usageLimit && p.timesUsed > 0 && ` · used ${p.timesUsed}×`}
                      {p.endsAt && ` · ends ${new Date(p.endsAt).toLocaleDateString()}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggleActive.mutate({ id: p.id, isActive: !p.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        p.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {p.isActive ? "Active" : "Inactive"}
                    </button>
                    <button onClick={() => remove.mutate(p.id)} className="text-subtle hover:text-destructive">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
