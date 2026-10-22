import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeDollarSign, CalendarDays, Check, ChevronRight, CircleAlert, Loader2, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { OpsShell } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCapabilities } from "@/hooks/use-capabilities";
import { usePropertyContext } from "@/hooks/use-property-context";
import { canPerform } from "@/lib/capabilities/actions";
import { useNavForRole } from "@/lib/role-nav";
import { listRooms, listRoomTypes } from "@/lib/api/tenants";
import type { AccommodationOperatingModel } from "@/lib/api/types";
import {
  accommodationRateKeys, addAccommodationRatePrice, createAccommodationQuote,
  createAccommodationRatePlan, listAccommodationRatePlans, setAccommodationRatePlanStatus,
  updateAccommodationRatePlan, type AccommodationRatePlan, type RateBasis,
} from "@/lib/api/accommodationRates";

const models: Array<{ id: AccommodationOperatingModel; label: string }> = [
  { id: "HOTEL_LODGE", label: "Hotel & Lodge" },
  { id: "SHORT_STAY_RENTAL", label: "Short-Stay Rental" },
  { id: "SERVICED_APARTMENT", label: "Serviced Apartment" },
  { id: "EXTENDED_STAY", label: "Extended Stay" },
];
const today = () => new Date().toISOString().slice(0, 10);
const modelLabel = (id: string) => models.find((model) => model.id === id)?.label ?? id;
const money = (amount: string, currency = "KES") => `${currency} ${Number(amount).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const Route = createFileRoute("/dashboard/accommodation/rates")({
  head: () => ({ meta: [{ title: "Pricing & Rate Plans | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: AccommodationRatesPage,
});

function AccommodationRatesPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const snapshot = useCapabilities();
  const { filterPropertyId, properties, setSelectedPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();
  const canManage = canPerform(snapshot, "accommodation.manageRates");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState("");
  const plans = useQuery({ queryKey: accommodationRateKeys.plans(filterPropertyId ?? ""), queryFn: () => listAccommodationRatePlans(filterPropertyId!), enabled: isReady && Boolean(filterPropertyId) });
  const roomTypes = useQuery({ queryKey: ["room-types", filterPropertyId], queryFn: () => listRoomTypes(filterPropertyId!), enabled: isReady && Boolean(filterPropertyId) });
  const rooms = useQuery({ queryKey: ["rooms", filterPropertyId], queryFn: () => listRooms(filterPropertyId!), enabled: isReady && Boolean(filterPropertyId) });
  const shown = useMemo(() => (plans.data ?? []).filter((p) => `${p.name} ${p.code} ${p.model}`.toLowerCase().includes(search.toLowerCase())), [plans.data, search]);
  const selected = shown.find((plan) => plan.id === selectedId) ?? plans.data?.find((plan) => plan.id === selectedId) ?? null;
  const refresh = async () => queryClient.invalidateQueries({ queryKey: accommodationRateKeys.plans(filterPropertyId ?? "") });

  const createMutation = useMutation({ mutationFn: (input: Parameters<typeof createAccommodationRatePlan>[1]) => createAccommodationRatePlan(filterPropertyId!, input), onSuccess: async (plan) => { await refresh(); setSelectedId(plan.id); setShowCreate(false); toast.success("Rate plan saved as draft"); }, onError: (e: Error) => setError(e.message) });
  const priceMutation = useMutation({ mutationFn: ({ id, input }: { id: string; input: Parameters<typeof addAccommodationRatePrice>[2] }) => addAccommodationRatePrice(filterPropertyId!, id, input), onSuccess: async () => { await refresh(); toast.success("Date rule saved"); }, onError: (e: Error) => setError(e.message) });
  const statusMutation = useMutation({ mutationFn: ({ id, status }: { id: string; status: "ACTIVE" | "ARCHIVED" }) => setAccommodationRatePlanStatus(filterPropertyId!, id, status), onSuccess: async () => { await refresh(); toast.success("Rate plan status updated"); }, onError: (e: Error) => setError(e.message) });
  const editMutation = useMutation({ mutationFn: ({ id, input }: { id: string; input: Parameters<typeof updateAccommodationRatePlan>[2] }) => updateAccommodationRatePlan(filterPropertyId!, id, input), onSuccess: async () => { await refresh(); toast.success("Rate plan details updated"); }, onError: (e: Error) => setError(e.message) });
  const quoteMutation = useMutation({ mutationFn: (input: Parameters<typeof createAccommodationQuote>[1]) => createAccommodationQuote(filterPropertyId!, input), onError: (e: Error) => setError(e.message) });

  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  return <OpsShell brand="Hospitality" role={`Accommodation · ${user!.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Accommodation" }, { label: "Pricing & Rate Plans" }]}>
    <PageHeader title="Pricing & Rate Plans" subtitle={filterPropertyId ? `Property rates for ${properties.find((p) => p.id === filterPropertyId)?.name ?? "the selected branch"}. Every quote is calculated and stored by the server.` : "Select one branch to manage its accommodation rates."} actions={filterPropertyId && canManage ? <Button onClick={() => { setError(""); setShowCreate(true); }}><Plus className="h-4 w-4" /> New rate plan</Button> : undefined} />
    {!filterPropertyId ? <section className="mt-6 rounded-xl border border-hairline bg-card p-5"><h2 className="font-display text-xl text-ink">Choose one branch</h2><p className="mt-1 text-sm text-subtle">Rate plans are isolated to a single branch. Choose a property to load or create its rates.</p><div className="mt-4 grid gap-2 sm:grid-cols-2">{properties.map((property) => <Button key={property.id} variant="outline" onClick={() => setSelectedPropertyId(property.id)}>{property.name}<ChevronRight className="ml-auto h-4 w-4" /></Button>)}</div></section> : <>
      <div className="mt-5 rounded-xl border border-gold/40 bg-[#F6F1E7] p-4 text-sm text-ink"><p className="flex items-start gap-2"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#C79A4B]" /><span>Accommodation pricing currently supports KES. Tax, fees, discounts, deposits and package pricing have no approved accommodation configuration yet, so previews show those as zero and do not invent charges.</span></p></div>
      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(290px,0.8fr)_minmax(480px,1.5fr)]">
        <section aria-label="Rate plan directory" className="rounded-xl border border-hairline bg-card">
          <div className="border-b border-hairline p-4"><h2 className="font-display text-xl text-ink">Branch rate plans</h2><label className="relative mt-3 block"><Search className="absolute left-3 top-3 h-4 w-4 text-subtle" /><span className="sr-only">Search rate plans</span><Input className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search plans or models" /></label></div>
          {plans.isPending ? <div role="status" className="grid min-h-40 place-items-center"><Loader2 className="h-5 w-5 animate-spin" /></div> : plans.isError ? <ErrorState title="Rate plans could not be loaded" description={plans.error instanceof Error ? plans.error.message : undefined} onRetry={() => void plans.refetch()} /> : shown.length === 0 ? <EmptyState icon={BadgeDollarSign} title={plans.data?.length ? "No matching plans" : "No rate plans yet"} description="Create a model-specific rate plan and add date rules before activating it." action={canManage ? <Button onClick={() => setShowCreate(true)}>Create rate plan</Button> : undefined} /> : <ul className="divide-y divide-hairline">{shown.map((plan) => <li key={plan.id}><button type="button" onClick={() => { setSelectedId(plan.id); setShowCreate(false); setError(""); }} aria-pressed={selectedId === plan.id} className={`w-full border-l-2 p-4 text-left transition-[transform,opacity,background-color] duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selectedId === plan.id ? "border-[#C79A4B] bg-[#F6F1E7]" : "border-transparent hover:bg-surface-secondary"}`}><div className="flex items-start justify-between gap-3"><span className="font-display text-lg text-ink">{plan.name}</span><span className={`rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-wider ${plan.status === "ACTIVE" ? "bg-primary-wash text-primary" : "bg-surface-secondary text-subtle"}`}>{plan.status}</span></div><p className="mt-1 text-xs text-subtle">{modelLabel(plan.model)} · {plan.basis.toLowerCase()} · {plan.currency}</p><p className="mt-2 text-xs text-subtle">{plan.roomType?.name ?? plan.room?.label ?? "Target missing"} · {plan.prices.length} date rule{plan.prices.length === 1 ? "" : "s"}</p></button></li>)}</ul>}
        </section>

        <div className="space-y-5">
          {showCreate ? <CreatePlanForm roomTypes={roomTypes.data ?? []} rooms={rooms.data ?? []} pending={createMutation.isPending} onCancel={() => setShowCreate(false)} onSubmit={(input) => { setError(""); createMutation.mutate(input); }} /> : selected ? <PlanDetail plan={selected} canManage={canManage} pending={priceMutation.isPending || statusMutation.isPending || editMutation.isPending} onAddPrice={(input) => { setError(""); priceMutation.mutate({ id: selected.id, input }); }} onStatus={(status) => statusMutation.mutate({ id: selected.id, status })} onEdit={(input) => editMutation.mutate({ id: selected.id, input })} /> : <section className="grid min-h-56 place-items-center rounded-xl border border-hairline bg-card p-6 text-center"><div><BadgeDollarSign className="mx-auto h-8 w-8 text-[#C79A4B]" /><h2 className="mt-3 font-display text-xl text-ink">Choose a rate plan</h2><p className="mt-1 text-sm text-subtle">Select a plan to manage its restrictions, dated prices and status.</p></div></section>}
          <QuotePreview plans={(plans.data ?? []).filter((p) => p.status === "ACTIVE")} rooms={rooms.data ?? []} pending={quoteMutation.isPending} quote={quoteMutation.data} onQuote={(input) => { setError(""); quoteMutation.mutate(input); }} />
          {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        </div>
      </div>
    </>}
  </OpsShell>;
}

function CreatePlanForm({ roomTypes, rooms, pending, onCancel, onSubmit }: { roomTypes: Array<{ id: string; name: string }>; rooms: Array<{ id: string; label: string }>; pending: boolean; onCancel: () => void; onSubmit: (data: Parameters<typeof createAccommodationRatePlan>[1]) => void }) {
  const [target, setTarget] = useState<"TYPE" | "UNIT">("TYPE");
  const [model, setModel] = useState<AccommodationOperatingModel>("HOTEL_LODGE");
  return <form className="rounded-xl border border-hairline bg-card p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); const data: Parameters<typeof createAccommodationRatePlan>[1] = { model, code: String(d.get("code")), name: String(d.get("name")), basis: String(d.get("basis")) as RateBasis, currency: "KES", ...(target === "TYPE" ? { roomTypeId: String(d.get("roomTypeId")) } : { roomId: String(d.get("roomId")) }), ...(d.get("validFrom") ? { validFrom: String(d.get("validFrom")) } : {}), ...(d.get("validTo") ? { validTo: String(d.get("validTo")) } : {}), ...(d.get("minStayNights") ? { minStayNights: Number(d.get("minStayNights")) } : {}), ...(d.get("maxStayNights") ? { maxStayNights: Number(d.get("maxStayNights")) } : {}), ...(d.get("weeklyRemainderNightlyAmount") ? { weeklyRemainderNightlyAmount: String(d.get("weeklyRemainderNightlyAmount")) } : {}) }; onSubmit(data); }}>
    <h2 className="font-display text-2xl text-ink">New rate plan</h2><p className="mt-1 text-sm text-subtle">A plan belongs to this branch and one accommodation operating model.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2"><Field label="Plan name"><Input name="name" required maxLength={120} placeholder="Flexible nightly" /></Field><Field label="Plan code"><Input name="code" required maxLength={40} placeholder="FLEX-NIGHT" /></Field>
      <Field label="Operating model"><select aria-label="Operating model" value={model} onChange={(e) => setModel(e.target.value as AccommodationOperatingModel)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">{models.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></Field>
      <Field label="Pricing basis"><select name="basis" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="NIGHTLY">Nightly</option><option value="WEEKLY">Weekly (7-night periods)</option><option value="MONTHLY">Monthly hospitality stay</option></select></Field>
      <Field label="Target"><select aria-label="Rate target" value={target} onChange={(e) => setTarget(e.target.value as "TYPE" | "UNIT")} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="TYPE">Unit type</option><option value="UNIT">One unit</option></select></Field>
      <Field label={target === "TYPE" ? "Unit type" : "Unit"}><select required name={target === "TYPE" ? "roomTypeId" : "roomId"} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Choose…</option>{(target === "TYPE" ? roomTypes : rooms).map((item) => <option key={item.id} value={item.id}>{"name" in item ? item.name : item.label}</option>)}</select></Field>
      <Field label="Valid from"><Input name="validFrom" type="date" /></Field><Field label="Valid to (exclusive)"><Input name="validTo" type="date" /></Field>
      <Field label="Minimum nights"><Input name="minStayNights" type="number" min="1" inputMode="numeric" /></Field><Field label="Maximum nights"><Input name="maxStayNights" type="number" min="1" inputMode="numeric" /></Field>
      <Field label="Weekly remainder nightly amount (KES)"><Input name="weeklyRemainderNightlyAmount" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" placeholder="Required only for weekly remainder stays" /></Field></div>
    <div className="mt-4 flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={onCancel}>Cancel</Button><Button disabled={pending} type="submit">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Save draft</Button></div>
  </form>;
}

function PlanDetail({ plan, canManage, pending, onAddPrice, onStatus, onEdit }: { plan: AccommodationRatePlan; canManage: boolean; pending: boolean; onAddPrice: (input: Parameters<typeof addAccommodationRatePrice>[2]) => void; onStatus: (status: "ACTIVE" | "ARCHIVED") => void; onEdit: (input: Parameters<typeof updateAccommodationRatePlan>[2]) => void }) {
  const [editing, setEditing] = useState(false);
  return <section className="rounded-xl border border-hairline bg-card">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline p-4 sm:p-5"><div><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#C79A4B]">{plan.code} · {modelLabel(plan.model)}</p><h2 className="mt-1 font-display text-2xl text-ink">{plan.name}</h2><p className="mt-1 text-sm text-subtle">{plan.roomType?.name ?? plan.room?.label} · {plan.basis.toLowerCase()} · {plan.currency}</p></div><span className="rounded-full bg-surface-secondary px-3 py-1 text-xs font-semibold">{plan.status}</span></div>
    {canManage && <div className="border-b border-hairline p-4"><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => setEditing(!editing)}>{editing ? "Close edit" : "Edit restrictions"}</Button>{plan.status !== "ARCHIVED" && <Button size="sm" variant={plan.status === "ACTIVE" ? "outline" : "default"} disabled={pending} onClick={() => onStatus(plan.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE")}>{plan.status === "ACTIVE" ? "Archive plan" : "Activate plan"}</Button>}</div>
      {editing && <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); onEdit({ name: String(data.get("name")), minStayNights: data.get("min") ? Number(data.get("min")) : null, maxStayNights: data.get("max") ? Number(data.get("max")) : null, validFrom: data.get("from") ? String(data.get("from")) : null, validTo: data.get("to") ? String(data.get("to")) : null }); setEditing(false); }}><Field label="Name"><Input name="name" defaultValue={plan.name} required /></Field><Field label="Minimum nights"><Input name="min" type="number" min="1" defaultValue={plan.minStayNights ?? ""} /></Field><Field label="Maximum nights"><Input name="max" type="number" min="1" defaultValue={plan.maxStayNights ?? ""} /></Field><Field label="Valid from"><Input name="from" type="date" defaultValue={plan.validFrom?.slice(0, 10) ?? ""} /></Field><Field label="Valid to (exclusive)"><Input name="to" type="date" defaultValue={plan.validTo?.slice(0, 10) ?? ""} /></Field><Button className="sm:col-span-2" disabled={pending}>Save plan details</Button></form>}
    </div>}
    <div className="p-4 sm:p-5"><div className="flex items-center justify-between gap-2"><h3 className="font-display text-lg text-ink">Dated price rules</h3><span className="text-xs text-subtle">Higher priority wins each date</span></div>
      {plan.prices.length ? <ul className="mt-3 divide-y divide-hairline rounded-lg border border-hairline">{[...plan.prices].sort((a,b) => a.startDate.localeCompare(b.startDate) || b.priority-a.priority).map((price) => <li key={price.id} className="grid gap-1 border-l-2 border-[#C79A4B] px-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center"><span className="text-sm text-ink">{price.startDate.slice(0,10)} – {price.endDate ? price.endDate.slice(0,10) : "open end"} · {daysLabel(price.daysOfWeek)}</span><span className="font-semibold text-[#14503F]">{money(price.amount, plan.currency)} <span className="text-xs font-normal text-subtle">· priority {price.priority}</span></span></li>)}</ul> : <p className="mt-3 rounded-lg bg-surface-secondary p-3 text-sm text-subtle">No prices yet. Add a dated rule before activating this plan.</p>}
      {canManage && plan.status !== "ARCHIVED" && <form className="mt-4 grid gap-3 rounded-lg bg-[#F6F1E7] p-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); onAddPrice({ startDate: String(d.get("start")), ...(d.get("end") ? { endDate: String(d.get("end")) } : {}), amount: String(d.get("amount")), daysOfWeek: Number(d.get("days")), priority: Number(d.get("priority") || 0) }); e.currentTarget.reset(); }}><div className="sm:col-span-2"><h4 className="text-sm font-semibold text-ink">Add a seasonal or date override</h4><p className="text-xs text-subtle">Date end is exclusive; select weekdays to target a recurring day pattern.</p></div><Field label="Starts"><Input name="start" type="date" defaultValue={today()} required /></Field><Field label="Ends (exclusive)"><Input name="end" type="date" /></Field><Field label="Amount (KES)"><Input name="amount" required pattern="[0-9]+(\.[0-9]{1,2})?" inputMode="decimal" placeholder="0.00" /></Field><Field label="Days of week"><select name="days" defaultValue="127" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="127">Every day</option><option value="62">Monday–Friday</option><option value="65">Saturday–Sunday</option><option value="1">Monday</option><option value="2">Tuesday</option><option value="4">Wednesday</option><option value="8">Thursday</option><option value="16">Friday</option><option value="32">Saturday</option><option value="64">Sunday</option></select></Field><Field label="Priority"><Input name="priority" type="number" defaultValue="10" /></Field><Button className="sm:col-span-2" disabled={pending}><Plus className="h-4 w-4" /> Add price rule</Button></form>}
    </div>
  </section>;
}

function QuotePreview({ plans, rooms, pending, quote, onQuote }: { plans: AccommodationRatePlan[]; rooms: Array<{ id: string; label: string; roomTypeId: string }>; pending: boolean; quote?: import("@/lib/api/accommodationRates").AccommodationQuote; onQuote: (input: Parameters<typeof createAccommodationQuote>[1]) => void }) {
  const [planId, setPlanId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [model, setModel] = useState<AccommodationOperatingModel>("HOTEL_LODGE");
  return <section className="rounded-xl border border-hairline bg-card p-4 sm:p-5"><div className="flex items-center gap-2"><CalendarDays className="h-5 w-5 text-[#2F6570]" /><div><h2 className="font-display text-xl text-ink">Quote preview</h2><p className="text-xs text-subtle">Server-side availability and price check; does not reserve a unit.</p></div></div>
    <form className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); onQuote({ ratePlanId: planId, roomId, operatingModel: model, checkIn: String(d.get("checkIn")), checkOut: String(d.get("checkOut")) }); }}>
      <Field label="Active plan"><select required aria-label="Quote rate plan" value={planId} onChange={(e) => { setPlanId(e.target.value); const plan = plans.find((p) => p.id === e.target.value); if (plan) setModel(plan.model); }} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Choose…</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {modelLabel(p.model)}</option>)}</select></Field>
      <Field label="Operating model"><select aria-label="Quote operating model" value={model} onChange={(e) => setModel(e.target.value as AccommodationOperatingModel)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">{models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>
      <Field label="Unit"><select required aria-label="Quote unit" value={roomId} onChange={(e) => setRoomId(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Choose…</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></Field>
      <Field label="Check in"><Input name="checkIn" type="date" min={today()} defaultValue={today()} required /></Field><Field label="Check out"><Input name="checkOut" type="date" min={today()} required /></Field><Button disabled={pending || !plans.length}><CalendarDays className="h-4 w-4" /> {pending ? "Calculating…" : "Calculate preview"}</Button>
    </form>
    {quote && <div className="mt-4 rounded-lg border border-[#C79A4B]/50 bg-[#F6F1E7] p-4" aria-live="polite"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-display text-lg text-ink">Quote · {modelLabel(quote.operatingModel)}</h3><span className="text-xs text-subtle">Valid until {new Date(quote.expiresAt).toLocaleTimeString()}</span></div><ul className="mt-2 divide-y divide-[#C79A4B]/25">{quote.rateBreakdown.map((line, index) => <li key={`${line.periodStart}-${index}`} className="flex justify-between gap-3 py-2 text-sm"><span>{line.description}</span><strong>{money(line.amount, quote.currency)}</strong></li>)}</ul><div className="mt-2 space-y-1 border-t border-[#C79A4B]/40 pt-2 text-sm"><Line label="Accommodation subtotal" amount={quote.accommodationTotal} currency={quote.currency} /><Line label="Discounts" amount={quote.discountTotal} currency={quote.currency} /><Line label="Fees" amount={quote.feeTotal} currency={quote.currency} /><Line label="Taxes" amount={quote.taxTotal} currency={quote.currency} /><Line label="Total" amount={quote.total} currency={quote.currency} strong /></div><p className="mt-3 text-xs text-subtle">Tax and fee policy is not configured. This quote is an operational preview and does not create a reservation.</p></div>}
  </section>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block min-w-0 text-xs font-medium text-subtle">{label}<span className="mt-1 block">{children}</span></label>; }
function Line({ label, amount, currency, strong = false }: { label: string; amount: string; currency: string; strong?: boolean }) { return <p className={`flex justify-between gap-3 ${strong ? "text-base font-bold text-ink" : "text-subtle"}`}><span>{label}</span><span>{money(amount, currency)}</span></p>; }
function daysLabel(mask: number) { if (mask === 127) return "Every day"; return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].filter((_, i) => mask & (1 << i)).join(" · "); }
