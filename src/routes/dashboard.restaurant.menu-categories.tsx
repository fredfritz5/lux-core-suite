import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Tags, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { createMenuCategory, deleteMenuCategory, listMenuCategories, updateMenuCategory } from "@/lib/api/restaurantMenu";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/restaurant/menu-categories")({
  head: () => ({ meta: [{ title: "Menu Categories — Restaurant" }, { name: "robots", content: "noindex" }] }),
  component: MenuCategoriesPage,
});

function MenuCategoriesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const categories = useQuery({
    queryKey: ["restaurant", "menu-categories", filterPropertyId],
    queryFn: listMenuCategories,
    enabled: isReady,
  });
  const [name, setName] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["restaurant", "menu-categories"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createMenuCategory({ name }),
    onSuccess: () => {
      toast.success("Category created");
      setName("");
      invalidate();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { isActive?: boolean; isGuestVisible?: boolean } }) => updateMenuCategory(id, patch),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteMenuCategory(id),
    onSuccess: () => {
      toast.success("Category removed");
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

  const rows = categories.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Tags className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Menu Categories</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Breakfast, Starters, Main Course, Desserts, Drinks — your own grouping, not a fixed list.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New category">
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Starters" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add category
            </button>
          </form>
        </Panel>

        <Panel title="Categories">
          {categories.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No categories yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((cat) => (
                <div key={cat.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{cat.name}</div>
                    <div className="text-[11px] text-subtle">{cat._count?.items ?? 0} item{cat._count?.items === 1 ? "" : "s"}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggle.mutate({ id: cat.id, patch: { isGuestVisible: !cat.isGuestVisible } })}
                      title="Visible to guests via the Guest Portal (when Accommodation + Restaurant are both active)"
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        cat.isGuestVisible ? "bg-primary/15 text-primary" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {cat.isGuestVisible ? "Guest visible" : "Guest hidden"}
                    </button>
                    <button
                      onClick={() => toggle.mutate({ id: cat.id, patch: { isActive: !cat.isActive } })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        cat.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {cat.isActive ? "Active" : "Inactive"}
                    </button>
                    <button
                      onClick={() => remove.mutate(cat.id)}
                      disabled={remove.isPending || (cat._count?.items ?? 0) > 0}
                      title={(cat._count?.items ?? 0) > 0 ? "Remove this category's items first" : "Delete"}
                      className="text-subtle hover:text-destructive disabled:opacity-30"
                    >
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
