import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { listBuildings, getAccommodationModels, accommodationKeys } from "@/lib/api/accommodation";
import { createRoom, setRoomEligibility, updateRoom } from "@/lib/api/tenants";
import type { AccommodationOperatingModel, AccommodationUnitKind, Building, Room, RoomType } from "@/lib/api/types";
import { defaultOfferings, FURNISHING_LABEL, MODEL_LABEL, UNIT_KIND_LABEL } from "@/lib/accommodation-taxonomy";

const KINDS = Object.keys(UNIT_KIND_LABEL) as AccommodationUnitKind[];
const MODELS = Object.keys(MODEL_LABEL) as AccommodationOperatingModel[];
const FURNISHING = ["FURNISHED", "SEMI_FURNISHED", "UNFURNISHED"] as const;
type Form = { roomTypeId: string; label: string; name: string; kind: AccommodationUnitKind; buildingId: string; parentUnitId: string; furnishing: "" | "FURNISHED" | "SEMI_FURNISHED" | "UNFURNISHED"; floor: string; wing: string; bedrooms: string; bathrooms: string; sizeSqm: string; sellable: boolean; models: AccommodationOperatingModel[] };
const blank = (roomTypes: RoomType[]): Form => ({ roomTypeId: roomTypes[0]?.id ?? "", label: "", name: "", kind: "ROOM", buildingId: "", parentUnitId: "", furnishing: "", floor: "", wing: "", bedrooms: "", bathrooms: "", sizeSqm: "", sellable: true, models: [] });
function initial(room: Room | null, types: RoomType[]): Form {
  if (!room) return blank(types);
  return { roomTypeId: room.roomTypeId, label: room.label, name: room.name ?? "", kind: room.unitKind ?? "ROOM", buildingId: room.buildingId ?? "", parentUnitId: room.parentUnitId ?? "", furnishing: room.furnishing ?? "", floor: room.floor ?? "", wing: room.wing ?? "", bedrooms: room.bedrooms == null ? "" : String(room.bedrooms), bathrooms: room.bathrooms == null ? "" : String(room.bathrooms), sizeSqm: room.sizeSqm == null ? "" : String(room.sizeSqm), sellable: room.isSellable !== false, models: room.eligibleModels ?? [] };
}

export function AccommodationUnitSheet({ open, onOpenChange, propertyId, room, roomTypes, rooms, canManage, canConfigure }: { open: boolean; onOpenChange: (open: boolean) => void; propertyId: string; room: Room | null; roomTypes: RoomType[]; rooms: Room[]; canManage: boolean; canConfigure: boolean }) {
  const [form, setForm] = useState<Form>(() => initial(room, roomTypes));
  const qc = useQueryClient();
  const buildings = useQuery({ queryKey: accommodationKeys.buildings(propertyId), queryFn: () => listBuildings(propertyId), enabled: open });
  const models = useQuery({ queryKey: accommodationKeys.models(propertyId), queryFn: () => getAccommodationModels(propertyId), enabled: open });
  const activeModels = models.data?.effective.active ?? [];
  const currentHasComponents = Boolean(room && rooms.some((other) => other.parentUnitId === room.id));
  const candidates = useMemo(() => rooms.filter((r) => r.id !== room?.id && !r.parentUnitId && !currentHasComponents), [rooms, room?.id, currentHasComponents]);
  useEffect(() => { if (open) setForm(initial(room, roomTypes)); }, [open, room, roomTypes]);
  useEffect(() => { if (open && !room && activeModels.length && form.models.length === 0) { const defaults = defaultOfferings(form.kind, form.furnishing || null, activeModels); if (defaults.length) setForm((f) => ({ ...f, models: defaults })); } }, [open, room, activeModels, form.kind, form.furnishing, form.models.length]);
  const changedEligibility = Boolean(room && canConfigure && JSON.stringify([...form.models].sort()) !== JSON.stringify([...(room.eligibleModels ?? [])].sort()));
  const save = useMutation({
    mutationFn: async () => {
      if (!form.label.trim() || !form.roomTypeId) throw new Error("Unit identifier and unit type are required.");
      const payload = { roomTypeId: form.roomTypeId, label: form.label.trim(), name: form.name.trim() || undefined, unitKind: form.kind, buildingId: form.buildingId || null, parentUnitId: form.parentUnitId || null, furnishing: form.furnishing || null, floor: form.floor.trim() || undefined, wing: form.wing.trim() || undefined, bedrooms: form.bedrooms === "" ? null : Number(form.bedrooms), bathrooms: form.bathrooms === "" ? null : Number(form.bathrooms), sizeSqm: form.sizeSqm === "" ? null : Number(form.sizeSqm), isSellable: form.sellable, ...(!room && canConfigure ? { eligibleModels: form.models } : {}) };
      let saved: Room;
      if (room) {
        saved = await updateRoom(room.id, payload, propertyId);
      } else {
        saved = await createRoom({ propertyId, ...payload });
      }
      return saved;
    },
    onSuccess: async () => { toast.success(room ? "Accommodation unit updated" : "Accommodation unit created"); await Promise.all([qc.invalidateQueries({ queryKey: ["rooms", propertyId] }), qc.invalidateQueries({ queryKey: accommodationKeys.setupStatus(propertyId) })]); onOpenChange(false); },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not save this unit."),
  });
  const saveEligibility = useMutation({ mutationFn: () => setRoomEligibility(propertyId, room!.id, form.models), onSuccess: async (result) => { toast.success(`Eligibility updated. ${result.futureCommitmentsUnaffected} existing commitments remain unchanged.`); await Promise.all([qc.invalidateQueries({ queryKey: ["rooms", propertyId] }), qc.invalidateQueries({ queryKey: accommodationKeys.setupStatus(propertyId) })]); onOpenChange(false); }, onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not update model eligibility.") });
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const toggleModel = (m: AccommodationOperatingModel) => set("models", form.models.includes(m) ? form.models.filter((x) => x !== m) : [...form.models, m]);
  const selectedType = roomTypes.find((x) => x.id === form.roomTypeId);

  return <Sheet open={open} onOpenChange={onOpenChange}><SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
    <SheetHeader><SheetTitle className="font-display text-2xl">{room ? `Accommodation unit · ${room.label}` : "Add accommodation unit"}</SheetTitle><SheetDescription>Physical attributes, eligible operating models, and location for this branch.</SheetDescription></SheetHeader>
    <div className="mt-6 grid gap-5">
      <section className="grid gap-3 rounded-xl border border-hairline bg-card p-4 sm:grid-cols-2"><h3 className="font-semibold sm:col-span-2">Identity and location</h3>
        <Field label="Unit identifier *"><Input value={form.label} onChange={(e) => set("label", e.target.value)} placeholder="A101 or Room 105" /></Field>
        <Field label="Unit type *"><select aria-label="Unit type" className="h-10 rounded-md border border-input bg-background px-3" value={form.kind} onChange={(e) => set("kind", e.target.value as AccommodationUnitKind)}>{KINDS.map((k) => <option key={k} value={k}>{UNIT_KIND_LABEL[k]}</option>)}</select></Field>
        <Field label="Room / unit type *"><select aria-label="Room or unit type" className="h-10 rounded-md border border-input bg-background px-3" value={form.roomTypeId} onChange={(e) => set("roomTypeId", e.target.value)}><option value="">Choose type</option>{roomTypes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="Display name"><Input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Garden apartment" /></Field>
        <Field label="Building (optional)"><select aria-label="Building" className="h-10 rounded-md border border-input bg-background px-3" value={form.buildingId} onChange={(e) => set("buildingId", e.target.value)}><option value="">No building</option>{(buildings.data ?? []).filter((b: Building) => b.status === "ACTIVE").map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
        <Field label="Parent unit (optional)"><select aria-label="Parent unit" className="h-10 rounded-md border border-input bg-background px-3" value={form.parentUnitId} onChange={(e) => set("parentUnitId", e.target.value)}><option value="">No parent</option>{candidates.map((r) => <option key={r.id} value={r.id}>{r.label} · {UNIT_KIND_LABEL[r.unitKind ?? "ROOM"]}</option>)}</select></Field>
        <Field label="Floor"><Input value={form.floor} onChange={(e) => set("floor", e.target.value)} /></Field><Field label="Block / wing"><Input value={form.wing} onChange={(e) => set("wing", e.target.value)} /></Field>
      </section>
      <section className="grid gap-3 rounded-xl border border-hairline bg-card p-4 sm:grid-cols-2"><h3 className="font-semibold sm:col-span-2">Physical attributes</h3>
        <Field label="Furnishing"><select aria-label="Furnishing" className="h-10 rounded-md border border-input bg-background px-3" value={form.furnishing} onChange={(e) => set("furnishing", e.target.value as Form["furnishing"])}><option value="">Not specified</option>{FURNISHING.map((x) => <option key={x} value={x}>{FURNISHING_LABEL[x]}</option>)}</select></Field>
        <Field label="Bedrooms"><Input type="number" min="0" max="50" step="1" value={form.bedrooms} onChange={(e) => set("bedrooms", e.target.value)} /></Field><Field label="Bathrooms"><Input type="number" min="0" max="50" step="0.5" value={form.bathrooms} onChange={(e) => set("bathrooms", e.target.value)} /></Field><Field label="Size (m²)"><Input type="number" min="0.01" step="0.01" value={form.sizeSqm} onChange={(e) => set("sizeSqm", e.target.value)} /></Field>
        <div className="sm:col-span-2"><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={form.sellable} onChange={(e) => set("sellable", e.target.checked)} className="mt-1" /> Available for sale under eligible models</label><p className="mt-1 text-xs text-subtle">Room Type capacity: {selectedType?.maxOccupancy ?? "Not set"}. Capacity is configured on the Room Type.</p></div>
        {room && <div className="text-sm sm:col-span-2"><span className="font-medium">Operational status: </span>{room.status}<p className="text-xs text-subtle">Status changes must use Housekeeping or Maintenance workflows.</p></div>}
      </section>
      <section className="rounded-xl border border-hairline bg-card p-4"><h3 className="font-semibold">Eligible operating models</h3><p className="mt-1 text-xs text-subtle">A unit can support multiple models, but the occupancy ledger still prevents overlapping stays.</p>{models.isLoading ? <Loader2 className="mt-3 h-5 w-5 animate-spin" /> : models.isError ? <p className="mt-3 text-sm text-destructive">Models could not be loaded. Retry by closing and reopening this editor.</p> : activeModels.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2">{MODELS.filter((m) => activeModels.includes(m)).map((m) => <label key={m} className="flex gap-2 rounded-md border border-hairline p-3 text-sm"><input type="checkbox" checked={form.models.includes(m)} disabled={!canConfigure} onChange={() => toggleModel(m)} />{MODEL_LABEL[m]}</label>)}</div> : <p className="mt-3 text-sm text-subtle">No active accommodation models are configured for this branch.</p>}{!canConfigure && <p className="mt-2 text-xs text-subtle">Read-only: you do not have permission to change model eligibility. For a new unit, the backend applies its existing default; ask an authorized manager to set its offering.</p>}{room && canConfigure && form.models.length === 0 && <p className="mt-2 text-xs text-amber-700">No models selected: this unit will not be offered for new bookings.</p>}</section>
      {!canManage && <p className="rounded-md bg-muted p-3 text-sm">Read-only access. You may inspect unit details but cannot save changes.</p>}
      <div className="flex flex-wrap justify-end gap-2 pb-6"><Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>{canManage && <Button disabled={save.isPending || models.isLoading || models.isError || !roomTypes.length} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{room ? "Save unit details" : "Create unit"}</Button>}{room && canConfigure && changedEligibility && <Button variant="outline" disabled={saveEligibility.isPending || models.isLoading || models.isError} onClick={() => saveEligibility.mutate()}>{saveEligibility.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Save eligibility</Button>}</div>
    </div>
  </SheetContent></Sheet>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="grid gap-1.5 text-sm"><Label>{label}</Label>{children}</label>; }
