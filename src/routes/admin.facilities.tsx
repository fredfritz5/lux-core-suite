import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { RestrictedNotice } from "@/components/hospitality/restricted-notice";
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
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import {
  cancelFacilityBooking,
  createFacility,
  createFacilityBooking,
  deleteFacility,
  listFacilities,
  listFacilityBookings,
} from "@/lib/api/facilities";
import { getMyTenant, listProperties } from "@/lib/api/tenants";
import { currency, formatDate } from "@/lib/format";
import type { FacilityType } from "@/lib/api/types";
import { usePropertyContext } from "@/hooks/use-property-context";
import { FacilitySettingsFields } from "@/components/hospitality/facility-settings-fields";
import { FACILITY_TYPE_FIELDS, type FacilitySettings } from "@/lib/facility-fields";

export const Route = createFileRoute("/admin/facilities")({
  component: Facilities,
});

const FACILITY_TYPE_LABELS: Record<FacilityType, string> = {
  EVENT_SPACE: "Event space",
  CONFERENCE_ROOM: "Conference room",
  POOL: "Pool",
  GYM: "Gym",
  SPA: "Spa",
  RESTAURANT_TABLE: "Restaurant table",
  OTHER: "Other",
};

const createFacilitySchema = z.object({
  propertyId: z.string().min(1, "Select a property"),
  type: z.enum(["EVENT_SPACE", "CONFERENCE_ROOM", "POOL", "GYM", "SPA", "RESTAURANT_TABLE", "OTHER"]),
  name: z.string().min(1, "Name is required"),
  description: z.string().optional(),
  capacity: z.string().optional(),
  pricingMode: z.enum(["HOURLY", "FLAT"]),
  basePrice: z.string().min(1, "Price is required").refine((v) => Number(v) > 0, "Must be greater than zero"),
  settingsJson: z.string().optional(),
});
type CreateFacilityForm = z.infer<typeof createFacilitySchema>;

function NewFacilityDialog({
  properties,
  enabledTypes,
}: {
  properties: { id: string; name: string }[];
  enabledTypes: FacilityType[];
}) {
  const [open, setOpen] = useState(false);
  const [settingsValues, setSettingsValues] = useState<FacilitySettings>({});
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    formState: { errors },
  } = useForm<CreateFacilityForm>({
    resolver: zodResolver(createFacilitySchema),
    defaultValues: { pricingMode: "HOURLY" },
  });

  const selectedType = watch("type");
  const hasTypedFields = selectedType ? Boolean(FACILITY_TYPE_FIELDS[selectedType]) : false;

  // Switching type mid-form (e.g. Pool → Gym) should never carry over the
  // previous type's answers into the new one's fields.
  useEffect(() => {
    setSettingsValues({});
  }, [selectedType]);

  const create = useMutation({
    mutationFn: (v: CreateFacilityForm) => {
      let settings: Record<string, unknown> | undefined;
      if (hasTypedFields) {
        // Drop empty/unset values (an unchecked checkbox group, an untouched
        // number field) rather than saving a settings object full of blanks.
        const cleaned = Object.fromEntries(
          Object.entries(settingsValues).filter(
            ([, val]) => val !== undefined && val !== "" && !(Array.isArray(val) && val.length === 0),
          ),
        );
        settings = Object.keys(cleaned).length > 0 ? cleaned : undefined;
      } else if (v.settingsJson?.trim()) {
        try {
          settings = JSON.parse(v.settingsJson) as Record<string, unknown>;
        } catch {
          throw new Error("Settings must be valid JSON, e.g. {\"seating\": \"Boardroom\"}");
        }
      }
      return createFacility({
        propertyId: v.propertyId,
        type: v.type,
        name: v.name,
        description: v.description || undefined,
        capacity: v.capacity ? Number(v.capacity) : undefined,
        pricingMode: v.pricingMode,
        basePrice: Number(v.basePrice),
        settings,
      });
    },
    onSuccess: () => {
      toast.success("Facility added");
      queryClient.invalidateQueries({ queryKey: ["facilities"] });
      reset({ pricingMode: "HOURLY" });
      setSettingsValues({});
      setOpen(false);
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not add the facility. Please try again."),
  });

  if (enabledTypes.length === 0) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> Facility
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New facility</DialogTitle>
          <DialogDescription>
            A bookable resource guests can reserve for a time slot — conference room, pool, gym, spa.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1.5">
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
                      {properties.map((p) => (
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
            <div className="col-span-2 space-y-1.5">
              <Label>Type</Label>
              <Controller
                control={control}
                name="type"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select type" />
                    </SelectTrigger>
                    <SelectContent>
                      {enabledTypes.map((t) => (
                        <SelectItem key={t} value={t}>
                          {FACILITY_TYPE_LABELS[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.type && <p className="text-xs text-danger">{errors.type.message}</p>}
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="f-name">Name</Label>
              <Input id="f-name" placeholder="Garden Conference Room" {...register("name")} />
              {errors.name && <p className="text-xs text-danger">{errors.name.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="f-capacity">Capacity</Label>
              <Input id="f-capacity" type="number" {...register("capacity")} />
            </div>
            <div className="space-y-1.5">
              <Label>Pricing</Label>
              <Controller
                control={control}
                name="pricingMode"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="HOURLY">Per hour</SelectItem>
                      <SelectItem value="FLAT">Flat rate</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="f-price">Price (KSh)</Label>
              <Input id="f-price" type="number" step="0.01" {...register("basePrice")} />
              {errors.basePrice && <p className="text-xs text-danger">{errors.basePrice.message}</p>}
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="f-description">Description</Label>
              <Textarea id="f-description" rows={2} {...register("description")} />
            </div>
            {hasTypedFields ? (
              <FacilitySettingsFields type={selectedType} values={settingsValues} onChange={setSettingsValues} />
            ) : (
              <div className="col-span-2 space-y-1.5">
                <Label htmlFor="f-settings">
                  Additional settings <span className="text-muted-foreground">(optional JSON)</span>
                </Label>
                <Textarea
                  id="f-settings"
                  rows={2}
                  placeholder='{"seating": "Boardroom", "avEquipment": ["Projector", "Mic"]}'
                  {...register("settingsJson")}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Add facility
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const bookingSchema = z.object({
  facilityId: z.string().min(1, "Select a facility"),
  guestName: z.string().min(1, "Name is required"),
  guestPhone: z.string().optional(),
  startsAt: z.string().min(1, "Start time is required"),
  endsAt: z.string().min(1, "End time is required"),
});
type BookingForm = z.infer<typeof bookingSchema>;

function NewBookingDialog({ facilityIds }: { facilityIds: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<BookingForm>({ resolver: zodResolver(bookingSchema) });

  const create = useMutation({
    mutationFn: (v: BookingForm) =>
      createFacilityBooking({
        facilityId: v.facilityId,
        guestName: v.guestName,
        guestPhone: v.guestPhone || undefined,
        startsAt: new Date(v.startsAt).toISOString(),
        endsAt: new Date(v.endsAt).toISOString(),
      }),
    onSuccess: () => {
      toast.success("Booking created");
      queryClient.invalidateQueries({ queryKey: ["facility-bookings"] });
      reset();
      setOpen(false);
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not create the booking. Please try again."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="ghost" size="sm">
          <Plus className="h-3.5 w-3.5" /> Booking
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New facility booking</DialogTitle>
          <DialogDescription>Book a facility on behalf of a guest or walk-in.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Facility</Label>
            <Controller
              control={control}
              name="facilityId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue placeholder={facilityIds.length ? "Select facility" : "Add a facility first"} />
                  </SelectTrigger>
                  <SelectContent>
                    {facilityIds.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.facilityId && <p className="text-xs text-danger">{errors.facilityId.message}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="b-name">Guest name</Label>
              <Input id="b-name" {...register("guestName")} />
              {errors.guestName && <p className="text-xs text-danger">{errors.guestName.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="b-phone">Phone</Label>
              <Input id="b-phone" placeholder="2547XXXXXXXX" {...register("guestPhone")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="b-starts">Starts</Label>
              <Input id="b-starts" type="datetime-local" {...register("startsAt")} />
              {errors.startsAt && <p className="text-xs text-danger">{errors.startsAt.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="b-ends">Ends</Label>
              <Input id="b-ends" type="datetime-local" {...register("endsAt")} />
              {errors.endsAt && <p className="text-xs text-danger">{errors.endsAt.message}</p>}
            </div>
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Create booking
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Facilities() {
  const { data: auth } = useAuth();
  const canManage = auth?.user.role === "OWNER" || auth?.user.role === "GM";

  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();
  const facilities = useQuery({
    queryKey: ["facilities", selectedPropertyId],
    queryFn: () => listFacilities(selectedPropertyId),
  });
  const bookings = useQuery({ queryKey: ["facility-bookings"], queryFn: () => listFacilityBookings() });
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties });
  const tenant = useQuery({ queryKey: ["tenant", "me"], queryFn: getMyTenant });

  const remove = useMutation({
    mutationFn: deleteFacility,
    onSuccess: () => {
      toast.success("Facility removed");
      queryClient.invalidateQueries({ queryKey: ["facilities"] });
    },
    onError: () => toast.error("Could not remove the facility."),
  });

  const cancel = useMutation({
    mutationFn: cancelFacilityBooking,
    onSuccess: () => {
      toast.success("Booking cancelled");
      queryClient.invalidateQueries({ queryKey: ["facility-bookings"] });
    },
    onError: () => toast.error("Could not cancel the booking."),
  });

  if (!auth) return null;
  if (!canManage && auth.user.role !== "FRONT_DESK") {
    return <RestrictedNotice />;
  }

  const facilityRows = facilities.data ?? [];
  // The tenant's real enabledFacilityTypes, straight from /tenants/me — not
  // derived from facilities that already exist. Deriving it from existing
  // rows was a real bug: a newly-enabled type with zero facilities created
  // yet would show an empty list, hiding the "Add facility" button and
  // making it impossible to ever create the first one of that type.
  const enabledTypes = tenant.data?.enabledFacilityTypes ?? [];

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Operations"
        title="Facilities"
        description="Event spaces, conference rooms, pools, gyms — bookable by time slot, same double-booking guarantee as rooms."
        actions={
          canManage && (
            <NewFacilityDialog
              properties={(properties.data ?? []).map((p) => ({ id: p.id, name: p.name }))}
              enabledTypes={enabledTypes}
            />
          )
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <GlassPanel className="overflow-hidden xl:col-span-1">
          <div className="border-b border-border p-5">
            <div className="text-eyebrow">Inventory</div>
            <h2 className="mt-1 font-display text-lg font-medium">Facilities</h2>
          </div>
          {facilities.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : facilityRows.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              {enabledTypes.length === 0
                ? "No facility types enabled yet. Ask a Super Admin to enable one for this account (event space, pool, gym, etc.), then come back here to add it."
                : "No facilities yet — click \"Facility\" above to add your first one."}
            </p>
          ) : (
            <div className="divide-y divide-white/5">
              {facilityRows.map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{f.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {FACILITY_TYPE_LABELS[f.type]}
                      {f.capacity ? ` · Capacity ${f.capacity}` : ""} ·{" "}
                      {currency(f.basePrice)}
                      {f.pricingMode === "HOURLY" ? "/hr" : ""}
                    </div>
                  </div>
                  {canManage && (
                    <PrimaryButton variant="ghost" size="sm" onClick={() => remove.mutate(f.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </PrimaryButton>
                  )}
                </div>
              ))}
            </div>
          )}
        </GlassPanel>

        <GlassPanel className="overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between border-b border-border p-5">
            <div>
              <div className="text-eyebrow">Schedule</div>
              <h2 className="mt-1 font-display text-lg font-medium">Bookings</h2>
            </div>
            <NewBookingDialog facilityIds={facilityRows.map((f) => ({ id: f.id, name: f.name }))} />
          </div>
          {bookings.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (bookings.data ?? []).length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No bookings yet.</p>
          ) : (
            <div className="divide-y divide-white/5">
              {(bookings.data ?? []).map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{b.facility?.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {b.guest?.name} · {formatDate(b.startsAt, "MMM d, HH:mm")} →{" "}
                      {formatDate(b.endsAt, "HH:mm")}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <StatusPill tone={b.status === "CONFIRMED" ? "emerald" : "muted"}>{b.status}</StatusPill>
                    {b.status === "CONFIRMED" && (
                      <PrimaryButton variant="ghost" size="sm" onClick={() => cancel.mutate(b.id)}>
                        Cancel
                      </PrimaryButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassPanel>
      </div>
    </div>
  );
}
