import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Loader2, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ApiError } from "@/lib/api/client";
import { applyRoleTemplate, listRoleTemplates, type RoleTemplate, type RoleTemplateArea } from "@/lib/api/roleTemplates";
import { businessUnitName } from "@/lib/business-unit-names";

// The Owner's role-template picker. A template is a ready-made, recommended set of permissions for a
// job (Waiter, Cashier, Night Auditor...). Adding one creates an ordinary custom role the Owner can
// rename, edit in the permission grid or delete — it is not a special kind of role, and it gives
// nobody any access until the role is given to a login.
//
// Server rules mirrored here (the server enforces them regardless):
//   * Owner-only;
//   * an existing role is never overwritten (409) — added templates show "Added";
//   * a template for a business unit this organization has not set up cannot be added yet.

const AREA_ORDER: RoleTemplateArea[] = [
  "MANAGEMENT",
  "ACCOMMODATION",
  "RESTAURANT",
  "BAR",
  "COFFEE_SHOP",
  "SPA",
  "GYM",
  "CONFERENCE_EVENTS",
  "LAUNDRY",
  "POOL",
  "TRANSPORT",
];

const AREA_LABEL: Record<RoleTemplateArea, string> = {
  PLATFORM: "Platform",
  MANAGEMENT: "Management and shared services",
  ACCOMMODATION: "Accommodation",
  RESTAURANT: "Restaurant",
  BAR: "Bar and lounge",
  COFFEE_SHOP: "Coffee shop",
  SPA: "Spa",
  GYM: "Gym",
  CONFERENCE_EVENTS: "Conference and events",
  LAUNDRY: "Laundry",
  POOL: "Pool and recreation",
  TRANSPORT: "Transport",
};

export function RoleTemplatesDialog({
  existingKeys,
  onChanged,
  onClose,
}: {
  existingKeys: ReadonlySet<string>;
  onChanged: () => void;
  onClose: () => void;
}) {
  const templates = useQuery({ queryKey: ["role-templates"], queryFn: listRoleTemplates });
  // Keys added during this visit, so a row flips to "Added" immediately, before the role list reloads.
  const [justAdded, setJustAdded] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | "ALL" | null>(null);

  const isAdded = (key: string) => existingKeys.has(key) || justAdded.has(key);
  const canAdd = (t: RoleTemplate) => t.unitActive && !isAdded(t.key);

  const groups = useMemo(() => {
    const byArea = new Map<RoleTemplateArea, RoleTemplate[]>();
    for (const t of templates.data ?? []) {
      byArea.set(t.area, [...(byArea.get(t.area) ?? []), t]);
    }
    return AREA_ORDER.filter((a) => byArea.has(a)).map((a) => ({ area: a, items: byArea.get(a)! }));
  }, [templates.data]);

  const available = (templates.data ?? []).filter(canAdd);

  const messageFor = (error: unknown) => (error instanceof ApiError ? error.message : "Could not add the role.");

  const addOne = async (t: RoleTemplate) => {
    setBusy(t.key);
    try {
      await applyRoleTemplate(t.key);
      setJustAdded((prev) => new Set(prev).add(t.key));
      toast.success(`${t.name} added. Review its permissions before giving it to anyone.`);
      onChanged();
    } catch (error) {
      toast.error(messageFor(error));
    } finally {
      setBusy(null);
    }
  };

  // One at a time on purpose: each add writes a role and its permissions and is audited.
  const addAll = async () => {
    setBusy("ALL");
    const added: string[] = [];
    let failed = 0;
    for (const t of available) {
      try {
        await applyRoleTemplate(t.key);
        added.push(t.key);
      } catch {
        failed += 1;
      }
    }
    setJustAdded((prev) => new Set([...prev, ...added]));
    setBusy(null);
    onChanged();
    if (failed === 0) toast.success(`${added.length} role${added.length === 1 ? "" : "s"} added.`);
    else toast.error(`${added.length} added, ${failed} could not be added. Try those one by one to see why.`);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-sans">Role templates</DialogTitle>
          <DialogDescription>
            Ready-made roles for common jobs. Adding one creates a normal role you can rename, edit or delete. It gives nobody access until you
            give the role to a staff login.
          </DialogDescription>
        </DialogHeader>

        {templates.isLoading ? (
          <div className="grid h-32 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
        ) : templates.isError ? (
          <p className="text-sm text-destructive">{templates.error instanceof ApiError ? templates.error.message : "Could not load the templates."}</p>
        ) : (
          <div className="grid gap-5">
            <div className="flex items-center justify-between gap-3 rounded-md bg-stone/50 p-3">
              <p className="text-xs text-subtle">
                {available.length === 0 ? "Everything available is already added." : `${available.length} role${available.length === 1 ? "" : "s"} available to add.`}
              </p>
              <button type="button" className="btn-primary text-xs" disabled={available.length === 0 || busy !== null} onClick={addAll}>
                {busy === "ALL" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add all available
              </button>
            </div>

            {groups.map(({ area, items }) => (
              <section key={area} aria-label={AREA_LABEL[area]}>
                <h3 className="mb-2 text-[10px] font-medium uppercase tracking-widest text-subtle">{AREA_LABEL[area]}</h3>
                <ul className="divide-y divide-hairline rounded-md border border-hairline">
                  {items.map((t) => {
                    const added = isAdded(t.key);
                    return (
                      <li key={t.key} className="flex items-start justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{t.name}</span>
                            {t.grantsFinancialAuthority && <Badge variant="warning">Handles money</Badge>}
                            {t.readiness === "PARTIAL" && <Badge variant="neutral">Some permissions come later</Badge>}
                          </div>
                          <p className="mt-0.5 text-xs leading-5 text-subtle">{t.summary}</p>
                          {!t.unitActive && t.businessUnitId && (
                            <p className="mt-1 text-[11px] font-medium text-warning">
                              Needs the {businessUnitName(t.businessUnitId)} business unit, which is not set up in this organization yet.
                            </p>
                          )}
                        </div>
                        {added ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-success"><Check className="h-3.5 w-3.5" /> Added</span>
                        ) : (
                          <button
                            type="button"
                            className="btn-ghost shrink-0 px-2 py-1 text-[11px] disabled:opacity-50"
                            disabled={!t.unitActive || busy !== null}
                            onClick={() => addOne(t)}
                            aria-label={`Add the ${t.name} role`}
                          >
                            {busy === t.key ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />} Add
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
