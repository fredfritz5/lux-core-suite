import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, ExternalLink, Globe, Loader2, Plus } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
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
import {
  createProperty,
  createRoom,
  createRoomType,
  getMyTenant,
  listProperties,
  listRoomTypes,
  listRooms,
  updateTenantDomain,
} from "@/lib/api/tenants";
import { ApiError } from "@/lib/api/client";
import { currency } from "@/lib/format";
import { getPublicSiteUrl, getTenantSiteUrl } from "@/lib/site-urls";

export const Route = createFileRoute("/admin/property")({
  component: PropertySetup,
});

function useInvalidateAll() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["properties"] });
    queryClient.invalidateQueries({ queryKey: ["room-types"] });
    queryClient.invalidateQueries({ queryKey: ["rooms"] });
  };
}

const propertySchema = z.object({ name: z.string().min(1, "Name is required") });

function NewPropertyDialog() {
  const [open, setOpen] = useState(false);
  const invalidate = useInvalidateAll();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<{ name: string }>({ resolver: zodResolver(propertySchema) });

  const create = useMutation({
    mutationFn: (values: { name: string }) => createProperty(values.name),
    onSuccess: () => {
      toast.success("Property added");
      invalidate();
      reset();
      setOpen(false);
    },
    onError: () => toast.error("Could not add the property."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> New property
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New property</DialogTitle>
          <DialogDescription>Add another property to this account.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">Property name</Label>
            <Input id="name" {...register("name")} />
            {errors.name && <p className="text-xs text-danger">{errors.name.message}</p>}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Add property
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const roomTypeSchema = z.object({
  propertyId: z.string().min(1, "Select a property"),
  name: z.string().min(1, "Name is required"),
  basePrice: z
    .string()
    .min(1, "Rate is required")
    .refine((v) => Number(v) > 0, "Rate must be greater than zero"),
});
type RoomTypeForm = z.infer<typeof roomTypeSchema>;

function NewRoomTypeDialog({ propertyId }: { propertyId: string }) {
  const [open, setOpen] = useState(false);
  const invalidate = useInvalidateAll();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RoomTypeForm>({ resolver: zodResolver(roomTypeSchema), defaultValues: { propertyId } });

  const create = useMutation({
    mutationFn: (values: RoomTypeForm) => createRoomType({ ...values, basePrice: Number(values.basePrice) }),
    onSuccess: () => {
      toast.success("Room type added");
      invalidate();
      reset({ propertyId });
      setOpen(false);
    },
    onError: () => toast.error("Could not add the room type."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="ghost" size="sm">
          <Plus className="h-3.5 w-3.5" /> Room type
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New room type</DialogTitle>
          <DialogDescription>Room types set the nightly rate used across reservations and invoices.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <input type="hidden" {...register("propertyId")} />
          <div className="space-y-1.5">
            <Label htmlFor="rt-name">Name</Label>
            <Input id="rt-name" placeholder="Deluxe King" {...register("name")} />
            {errors.name && <p className="text-xs text-danger">{errors.name.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rt-price">Nightly rate (KSh)</Label>
            <Input id="rt-price" type="number" step="0.01" {...register("basePrice")} />
            {errors.basePrice && <p className="text-xs text-danger">{errors.basePrice.message}</p>}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Add room type
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const roomSchema = z.object({
  propertyId: z.string().min(1),
  roomTypeId: z.string().min(1, "Select a room type"),
  label: z.string().min(1, "Room label is required"),
});
type RoomForm = z.infer<typeof roomSchema>;

function NewRoomDialog({ propertyId, roomTypeIds }: { propertyId: string; roomTypeIds: string[] }) {
  const [open, setOpen] = useState(false);
  const invalidate = useInvalidateAll();
  const roomTypes = useQuery({ queryKey: ["room-types"], queryFn: listRoomTypes, enabled: open });
  const {
    handleSubmit,
    control,
    register,
    reset,
    formState: { errors },
  } = useForm<RoomForm>({ resolver: zodResolver(roomSchema), defaultValues: { propertyId } });

  const create = useMutation({
    mutationFn: createRoom,
    onSuccess: () => {
      toast.success("Room added");
      invalidate();
      reset({ propertyId });
      setOpen(false);
    },
    onError: () => toast.error("Could not add the room."),
  });

  const availableTypes = (roomTypes.data ?? []).filter((t) => roomTypeIds.includes(t.id));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="ghost" size="sm">
          <Plus className="h-3.5 w-3.5" /> Room
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New room</DialogTitle>
          <DialogDescription>Add a physical room under one of this property's room types.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <input type="hidden" {...register("propertyId")} />
          <div className="space-y-1.5">
            <Label>Room type</Label>
            <Controller
              control={control}
              name="roomTypeId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select room type" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableTypes.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.roomTypeId && <p className="text-xs text-danger">{errors.roomTypeId.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="room-label">Room label</Label>
            <Input id="room-label" placeholder="101" {...register("label")} />
            {errors.label && <p className="text-xs text-danger">{errors.label.message}</p>}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Add room
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const domainSchema = z.object({
  domain: z
    .string()
    .min(1, "Enter a domain")
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "Enter a plain domain, e.g. barakasuites.co.ke"),
});
type DomainForm = z.infer<typeof domainSchema>;

function YourSitePanel() {
  const queryClient = useQueryClient();
  const tenant = useQuery({ queryKey: ["tenant", "me"], queryFn: getMyTenant });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<DomainForm>({ resolver: zodResolver(domainSchema) });

  const saveDomain = useMutation({
    mutationFn: (values: DomainForm) => updateTenantDomain(values.domain),
    onSuccess: () => {
      toast.success("Domain connected");
      queryClient.invalidateQueries({ queryKey: ["tenant", "me"] });
      reset();
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError && error.status === 409
          ? error.message
          : "Could not connect that domain. Please try again.",
      );
    },
  });

  if (tenant.isLoading || !tenant.data) return null;

  const siteUrl = tenant.data.domain
    ? `https://${tenant.data.domain}`
    : (getTenantSiteUrl(tenant.data.slug) ?? `https://${tenant.data.slug}`);

  return (
    <GlassPanel className="mb-8 p-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-eyebrow">Your public site</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Live the moment you signed up — guests can already book here.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              navigator.clipboard.writeText(siteUrl);
              toast.success("Link copied");
            }}
            className="flex shrink-0 items-center gap-2 rounded-md bg-white/5 px-3 py-2 font-mono text-xs text-foreground ring-1 ring-white/10 transition-colors hover:bg-white/10"
          >
            {siteUrl}
            <Copy className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
          <a href={siteUrl} target="_blank" rel="noreferrer">
            <PrimaryButton variant="ghost" size="sm">
              <ExternalLink className="h-3.5 w-3.5" /> Visit
            </PrimaryButton>
          </a>
        </div>
      </div>

      <div className="mt-4 border-t border-white/5 pt-4">
        {tenant.data.domain ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Globe className="h-3.5 w-3.5 text-emerald" />
            Custom domain connected: <span className="text-foreground">{tenant.data.domain}</span>
          </p>
        ) : (
          <form onSubmit={handleSubmit((v) => saveDomain.mutate(v))} className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="domain" className="text-xs">
                Already own a domain? Connect it (optional)
              </Label>
              <Input id="domain" placeholder="barakasuites.co.ke" {...register("domain")} />
              {errors.domain && <p className="text-xs text-danger">{errors.domain.message}</p>}
            </div>
            <PrimaryButton type="submit" variant="ghost" size="sm" disabled={saveDomain.isPending}>
              {saveDomain.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Connect
            </PrimaryButton>
          </form>
        )}
      </div>
    </GlassPanel>
  );
}

// For hotels that already have their own website and won't want to replace
// it — this is the actual adoption-friction fix: a small snippet that adds
// a "Book Direct" button to THEIR site, opening our already-built booking
// flow in a modal instead of asking guests to go somewhere new. widget.js
// is one universal static file (web/public/widget.js) — the tenant-specific
// part is entirely in this snippet's data-src attribute, generated here.
function WidgetPanel() {
  const tenant = useQuery({ queryKey: ["tenant", "me"], queryFn: getMyTenant });
  if (tenant.isLoading || !tenant.data) return null;

  const siteUrl = tenant.data.domain
    ? `https://${tenant.data.domain}`
    : (getTenantSiteUrl(tenant.data.slug) ?? `https://${tenant.data.slug}`);
  const scriptOrigin = getPublicSiteUrl() ?? siteUrl;

  const snippet = `<script src="${scriptOrigin}/widget.js" data-src="${siteUrl}/?embed=1" data-label="Book Direct" async></script>`;

  return (
    <GlassPanel className="mb-8 p-4">
      <div className="min-w-0">
        <div className="text-eyebrow">Website widget</div>
        <p className="mt-1 text-xs text-muted-foreground">
          Already have your own website? Paste this snippet onto any page — it adds a floating "Book Direct" button
          that opens your booking flow in a window, right on your own site.
        </p>
      </div>

      <div className="mt-4 flex items-start gap-2">
        <pre className="min-w-0 flex-1 overflow-x-auto rounded-md bg-white/5 p-3 font-mono text-[11px] leading-relaxed text-foreground ring-1 ring-white/10">
          {snippet}
        </pre>
        <PrimaryButton
          variant="ghost"
          size="sm"
          onClick={() => {
            navigator.clipboard.writeText(snippet);
            toast.success("Snippet copied");
          }}
        >
          <Copy className="h-3.5 w-3.5" /> Copy
        </PrimaryButton>
      </div>
    </GlassPanel>
  );
}

function PropertySetup() {
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties });
  const roomTypes = useQuery({ queryKey: ["room-types"], queryFn: listRoomTypes });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: listRooms });

  const isLoading = properties.isLoading || roomTypes.isLoading || rooms.isLoading;

  const byProperty = useMemo(
    () =>
      (properties.data ?? []).map((p) => ({
        property: p,
        roomTypes: (roomTypes.data ?? []).filter((t) => t.propertyId === p.id),
        rooms: (rooms.data ?? []).filter((r) => r.propertyId === p.id),
      })),
    [properties.data, roomTypes.data, rooms.data],
  );

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Setup"
        title="Property"
        description="Properties, room types and rooms. This is where your physical inventory is defined."
        actions={<NewPropertyDialog />}
      />

      <YourSitePanel />
      <WidgetPanel />

      {isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : byProperty.length === 0 ? (
        <p className="text-sm text-muted-foreground">No properties yet — add your first one above.</p>
      ) : (
        <div className="space-y-8">
          {byProperty.map(({ property, roomTypes: types, rooms: propertyRooms }) => (
            <GlassPanel key={property.id} className="p-6">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="font-display text-lg font-medium">{property.name}</h2>
                <div className="flex gap-2">
                  <NewRoomTypeDialog propertyId={property.id} />
                  <NewRoomDialog propertyId={property.id} roomTypeIds={types.map((t) => t.id)} />
                </div>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  <div className="text-eyebrow mb-2">Room types</div>
                  {types.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No room types yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {types.map((t) => (
                        <li
                          key={t.id}
                          className="flex items-center justify-between rounded-md bg-white/[0.03] px-3 py-2 text-sm ring-1 ring-white/5"
                        >
                          <span>{t.name}</span>
                          <span className="font-display tabular-nums text-muted-foreground">
                            {currency(t.basePrice)}/night
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <div className="text-eyebrow mb-2">Rooms ({propertyRooms.length})</div>
                  {propertyRooms.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No rooms yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {propertyRooms.map((r) => (
                        <span
                          key={r.id}
                          className="rounded-md bg-white/[0.03] px-2.5 py-1 text-xs ring-1 ring-white/5"
                        >
                          {r.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </GlassPanel>
          ))}
        </div>
      )}
    </div>
  );
}
