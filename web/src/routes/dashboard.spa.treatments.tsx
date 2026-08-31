import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listTreatmentCategories, createTreatment, deleteTreatment, listTreatments, updateTreatment } from "@/lib/api/spaTreatments";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/spa/treatments")({
  head: () => ({ meta: [{ title: "Treatments — Spa" }, { name: "robots", content: "noindex" }] }),
  component: TreatmentsPage,
});

function TreatmentsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const categories = useQuery({
    queryKey: ["spa", "treatment-categories", filterPropertyId],
    queryFn: listTreatmentCategories,
    enabled: isReady,
  });
  const [categoryFilter, setCategoryFilter] = useState("");
  const treatments = useQuery({
    queryKey: ["spa", "treatments", categoryFilter, filterPropertyId],
    queryFn: () => listTreatments(categoryFilter || undefined),
    enabled: isReady,
  });

  const [categoryId, setCategoryId] = useState("");
  const [name, setName] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("");
  const [price, setPrice] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["spa", "treatments"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createTreatment({ categoryId, name, durationMinutes: Number(durationMinutes), price: Number(price) }),
    onSuccess: () => {
      toast.success("Treatment created");
      setName("");
      setDurationMinutes("");
      setPrice("");
      invalidate();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateTreatment(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteTreatment(id),
    onSuccess: () => {
      toast.success("Treatment removed");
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

  const categoryRows = categories.data ?? [];
  const treatmentRows = treatments.data ?? [];

  if (!categories.isLoading && categoryRows.length === 0) {
    return (
      <OpsShell brand="Hospitality" role={`Spa · ${user!.email}`} items={navItems} propertySwitcher>
        <div className="flex items-center gap-3">
          <Sparkles className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Treatments</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create a treatment category first — every treatment belongs to one.</p>
          <Link to="/dashboard/spa/treatment-categories" className="btn-primary mt-2">
            Go to Treatment Categories
          </Link>
        </div>
      </OpsShell>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Spa · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Sparkles className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Treatments</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">"Inactive" keeps a treatment on file but hides it from the working catalog.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New treatment">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !categoryId || !durationMinutes || !price) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Category</span>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select a category</option>
                {categoryRows.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Swedish Massage" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Duration (minutes)</span>
                <input
                  type="number"
                  min={5}
                  step="5"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className="border border-hairline bg-background px-3 py-2"
                />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Price</span>
                <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
              </label>
            </div>
            <button
              type="submit"
              disabled={create.isPending || !name.trim() || !categoryId || !durationMinutes || !price}
              className="btn-primary justify-center disabled:opacity-50"
            >
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add treatment
            </button>
          </form>
        </Panel>

        <Panel
          title="Treatments"
          action={
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="border border-hairline bg-background px-2 py-1 text-xs">
              <option value="">All categories</option>
              {categoryRows.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          }
        >
          {treatments.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : treatmentRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No treatments yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {treatmentRows.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{t.name}</div>
                    <div className="text-[11px] text-subtle">
                      {currency(Number(t.price))} · {t.durationMinutes} min · {t.category?.name}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Dialog>
                      <DialogTrigger className="btn-ghost text-xs">Photo</DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle className="font-sans">Photo — {t.name}</DialogTitle>
                        </DialogHeader>
                        <MediaUploader category="SPA_TREATMENT" linkedToId={t.id} label="Photo" />
                      </DialogContent>
                    </Dialog>
                    <button
                      onClick={() => toggle.mutate({ id: t.id, isActive: !t.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        t.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {t.isActive ? "Active" : "Inactive"}
                    </button>
                    <button onClick={() => remove.mutate(t.id)} className="text-subtle hover:text-destructive">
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
