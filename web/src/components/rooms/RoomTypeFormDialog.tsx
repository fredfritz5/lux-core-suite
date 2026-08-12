import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createRoomType, updateRoomType } from "@/lib/api/tenants";
import {
  ROOM_AMENITY_GROUPS,
  ROOM_AMENITY_LABELS,
  ROOM_CATEGORY_LABELS,
  BED_TYPE_LABELS,
} from "@/lib/room-taxonomy";
import type { BedType, RoomAmenity, RoomCategory, RoomType } from "@/lib/api/types";

interface FormState {
  name: string;
  category: RoomCategory;
  description: string;
  basePrice: string;
  weekendPrice: string;
  holidayPrice: string;
  extraAdultCharge: string;
  extraChildCharge: string;
  maxAdults: string;
  maxChildren: string;
  maxOccupancy: string;
  numberOfBeds: string;
  bedConfiguration: BedType[];
  sizeSqm: string;
  sizeSqft: string;
  amenities: RoomAmenity[];
  smokingAllowed: boolean;
  petsAllowed: boolean;
  partiesAllowed: boolean;
  extraBedAllowed: boolean;
  childrenAllowed: boolean;
  visibility: boolean;
  minStay: string;
  maxStay: string;
  instantBooking: boolean;
  advanceBookingWindowDays: string;
  cancellationPolicy: string;
  refundPolicy: string;
  videoTourUrl: string;
  tour360Url: string;
}

function blankForm(): FormState {
  return {
    name: "",
    category: "STANDARD",
    description: "",
    basePrice: "",
    weekendPrice: "",
    holidayPrice: "",
    extraAdultCharge: "",
    extraChildCharge: "",
    maxAdults: "",
    maxChildren: "",
    maxOccupancy: "",
    numberOfBeds: "",
    bedConfiguration: [],
    sizeSqm: "",
    sizeSqft: "",
    amenities: [],
    smokingAllowed: false,
    petsAllowed: false,
    partiesAllowed: false,
    extraBedAllowed: true,
    childrenAllowed: true,
    visibility: true,
    minStay: "",
    maxStay: "",
    instantBooking: true,
    advanceBookingWindowDays: "",
    cancellationPolicy: "",
    refundPolicy: "",
    videoTourUrl: "",
    tour360Url: "",
  };
}

function formFromExisting(rt: RoomType): FormState {
  return {
    name: rt.name,
    category: rt.category,
    description: rt.description ?? "",
    basePrice: rt.basePrice,
    weekendPrice: rt.weekendPrice ?? "",
    holidayPrice: rt.holidayPrice ?? "",
    extraAdultCharge: rt.extraAdultCharge ?? "",
    extraChildCharge: rt.extraChildCharge ?? "",
    maxAdults: rt.maxAdults?.toString() ?? "",
    maxChildren: rt.maxChildren?.toString() ?? "",
    maxOccupancy: rt.maxOccupancy?.toString() ?? "",
    numberOfBeds: rt.numberOfBeds?.toString() ?? "",
    bedConfiguration: rt.bedConfiguration,
    sizeSqm: rt.sizeSqm ?? "",
    sizeSqft: rt.sizeSqft ?? "",
    amenities: rt.amenities,
    smokingAllowed: rt.smokingAllowed,
    petsAllowed: rt.petsAllowed,
    partiesAllowed: rt.partiesAllowed,
    extraBedAllowed: rt.extraBedAllowed,
    childrenAllowed: rt.childrenAllowed,
    visibility: rt.visibility,
    minStay: rt.minStay?.toString() ?? "",
    maxStay: rt.maxStay?.toString() ?? "",
    instantBooking: rt.instantBooking,
    advanceBookingWindowDays: rt.advanceBookingWindowDays?.toString() ?? "",
    cancellationPolicy: rt.cancellationPolicy ?? "",
    refundPolicy: rt.refundPolicy ?? "",
    videoTourUrl: rt.videoTourUrl ?? "",
    tour360Url: rt.tour360Url ?? "",
  };
}

function numOrUndefined(v: string) {
  return v.trim() === "" ? undefined : Number(v);
}

function strOrUndefined(v: string) {
  return v.trim() === "" ? undefined : v.trim();
}

function toPayload(f: FormState) {
  return {
    name: f.name.trim(),
    category: f.category,
    description: strOrUndefined(f.description),
    basePrice: Number(f.basePrice),
    weekendPrice: numOrUndefined(f.weekendPrice),
    holidayPrice: numOrUndefined(f.holidayPrice),
    extraAdultCharge: numOrUndefined(f.extraAdultCharge),
    extraChildCharge: numOrUndefined(f.extraChildCharge),
    maxAdults: numOrUndefined(f.maxAdults),
    maxChildren: numOrUndefined(f.maxChildren),
    maxOccupancy: numOrUndefined(f.maxOccupancy),
    numberOfBeds: numOrUndefined(f.numberOfBeds),
    bedConfiguration: f.bedConfiguration,
    sizeSqm: numOrUndefined(f.sizeSqm),
    sizeSqft: numOrUndefined(f.sizeSqft),
    amenities: f.amenities,
    smokingAllowed: f.smokingAllowed,
    petsAllowed: f.petsAllowed,
    partiesAllowed: f.partiesAllowed,
    extraBedAllowed: f.extraBedAllowed,
    childrenAllowed: f.childrenAllowed,
    visibility: f.visibility,
    minStay: numOrUndefined(f.minStay),
    maxStay: numOrUndefined(f.maxStay),
    instantBooking: f.instantBooking,
    advanceBookingWindowDays: numOrUndefined(f.advanceBookingWindowDays),
    cancellationPolicy: strOrUndefined(f.cancellationPolicy),
    refundPolicy: strOrUndefined(f.refundPolicy),
    videoTourUrl: strOrUndefined(f.videoTourUrl),
    tour360Url: strOrUndefined(f.tour360Url),
  };
}

export function RoomTypeFormDialog({
  propertyId,
  existing,
  trigger,
}: {
  propertyId: string;
  existing?: RoomType;
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() =>
    existing ? formFromExisting(existing) : blankForm(),
  );
  const queryClient = useQueryClient();
  const isEdit = Boolean(existing);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const toggleInArray = <T,>(arr: T[], value: T): T[] =>
    arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];

  const save = useMutation({
    mutationFn: () =>
      isEdit
        ? updateRoomType(existing!.id, toPayload(form))
        : createRoomType({ propertyId, ...toPayload(form) }),
    onSuccess: () => {
      toast.success(isEdit ? "Room type updated" : "Room type added");
      queryClient.invalidateQueries({ queryKey: ["room-types", propertyId] });
      setOpen(false);
      if (!isEdit) setForm(blankForm());
    },
    onError: () =>
      toast.error(isEdit ? "Could not update the room type." : "Could not add the room type."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-sans">
            {isEdit ? `Edit ${existing!.name}` : "New room type"}
          </DialogTitle>
        </DialogHeader>

        <Tabs defaultValue="basics">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="basics">Basics</TabsTrigger>
            <TabsTrigger value="capacity">Capacity & beds</TabsTrigger>
            <TabsTrigger value="pricing">Pricing</TabsTrigger>
            <TabsTrigger value="amenities">Amenities</TabsTrigger>
            <TabsTrigger value="policies">Policies</TabsTrigger>
          </TabsList>

          <TabsContent value="basics" className="space-y-4">
            <div>
              <Label>Name</Label>
              <Input
                className="mt-1.5"
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="e.g. Club Superior King"
              />
            </div>
            <div>
              <Label>Category</Label>
              <Select
                value={form.category}
                onValueChange={(v) => set("category", v as RoomCategory)}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(ROOM_CATEGORY_LABELS) as RoomCategory[]).map((c) => (
                    <SelectItem key={c} value={c}>
                      {ROOM_CATEGORY_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Description</Label>
              <Textarea
                className="mt-1.5"
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                rows={3}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={form.visibility} onCheckedChange={(v) => set("visibility", v)} />
              Visible on the guest site
            </label>
          </TabsContent>

          <TabsContent value="capacity" className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Max adults</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={1}
                  value={form.maxAdults}
                  onChange={(e) => set("maxAdults", e.target.value)}
                />
              </div>
              <div>
                <Label>Max children</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={0}
                  value={form.maxChildren}
                  onChange={(e) => set("maxChildren", e.target.value)}
                />
              </div>
              <div>
                <Label>Max occupancy</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={1}
                  value={form.maxOccupancy}
                  onChange={(e) => set("maxOccupancy", e.target.value)}
                />
              </div>
              <div>
                <Label>Number of beds</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={1}
                  value={form.numberOfBeds}
                  onChange={(e) => set("numberOfBeds", e.target.value)}
                />
              </div>
              <div>
                <Label>Size (sqm)</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={0}
                  value={form.sizeSqm}
                  onChange={(e) => set("sizeSqm", e.target.value)}
                />
              </div>
              <div>
                <Label>Size (sqft)</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={0}
                  value={form.sizeSqft}
                  onChange={(e) => set("sizeSqft", e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>Bed configuration</Label>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(Object.keys(BED_TYPE_LABELS) as BedType[]).map((bt) => (
                  <label key={bt} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={form.bedConfiguration.includes(bt)}
                      onCheckedChange={() =>
                        set("bedConfiguration", toggleInArray(form.bedConfiguration, bt))
                      }
                    />
                    {BED_TYPE_LABELS[bt]}
                  </label>
                ))}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="pricing" className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Base price / night (KSh)</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={0}
                  value={form.basePrice}
                  onChange={(e) => set("basePrice", e.target.value)}
                  required
                />
              </div>
              <div>
                <Label>Weekend price</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={0}
                  value={form.weekendPrice}
                  onChange={(e) => set("weekendPrice", e.target.value)}
                />
              </div>
              <div>
                <Label>Holiday price</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={0}
                  value={form.holidayPrice}
                  onChange={(e) => set("holidayPrice", e.target.value)}
                />
              </div>
              <div>
                <Label>Extra adult charge</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={0}
                  value={form.extraAdultCharge}
                  onChange={(e) => set("extraAdultCharge", e.target.value)}
                />
              </div>
              <div>
                <Label>Extra child charge</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={0}
                  value={form.extraChildCharge}
                  onChange={(e) => set("extraChildCharge", e.target.value)}
                />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="amenities">
            <p className="text-sm text-subtle mb-2">{form.amenities.length} selected</p>
            <Accordion type="multiple" className="max-h-80 overflow-y-auto pr-2">
              {ROOM_AMENITY_GROUPS.map((group) => (
                <AccordionItem key={group.label} value={group.label}>
                  <AccordionTrigger className="text-sm">{group.label}</AccordionTrigger>
                  <AccordionContent>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {group.amenities.map((a) => (
                        <label key={a} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={form.amenities.includes(a)}
                            onCheckedChange={() =>
                              set("amenities", toggleInArray(form.amenities, a))
                            }
                          />
                          {ROOM_AMENITY_LABELS[a]}
                        </label>
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </TabsContent>

          <TabsContent value="policies" className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={form.smokingAllowed}
                  onCheckedChange={(v) => set("smokingAllowed", v)}
                />{" "}
                Smoking allowed
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={form.petsAllowed} onCheckedChange={(v) => set("petsAllowed", v)} />{" "}
                Pets allowed
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={form.partiesAllowed}
                  onCheckedChange={(v) => set("partiesAllowed", v)}
                />{" "}
                Parties allowed
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={form.extraBedAllowed}
                  onCheckedChange={(v) => set("extraBedAllowed", v)}
                />{" "}
                Extra bed allowed
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={form.childrenAllowed}
                  onCheckedChange={(v) => set("childrenAllowed", v)}
                />{" "}
                Children allowed
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={form.instantBooking}
                  onCheckedChange={(v) => set("instantBooking", v)}
                />{" "}
                Instant booking
              </label>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <Label>Min stay (nights)</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={1}
                  value={form.minStay}
                  onChange={(e) => set("minStay", e.target.value)}
                />
              </div>
              <div>
                <Label>Max stay (nights)</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={1}
                  value={form.maxStay}
                  onChange={(e) => set("maxStay", e.target.value)}
                />
              </div>
              <div>
                <Label>Advance booking (days)</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={0}
                  value={form.advanceBookingWindowDays}
                  onChange={(e) => set("advanceBookingWindowDays", e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>Cancellation policy</Label>
              <Textarea
                className="mt-1.5"
                rows={2}
                value={form.cancellationPolicy}
                onChange={(e) => set("cancellationPolicy", e.target.value)}
              />
            </div>
            <div>
              <Label>Refund policy</Label>
              <Textarea
                className="mt-1.5"
                rows={2}
                value={form.refundPolicy}
                onChange={(e) => set("refundPolicy", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Video tour URL</Label>
                <Input
                  className="mt-1.5"
                  value={form.videoTourUrl}
                  onChange={(e) => set("videoTourUrl", e.target.value)}
                />
              </div>
              <div>
                <Label>360° tour URL</Label>
                <Input
                  className="mt-1.5"
                  value={form.tour360Url}
                  onChange={(e) => set("tour360Url", e.target.value)}
                />
              </div>
            </div>
          </TabsContent>
        </Tabs>

        <button
          onClick={() => {
            if (!form.name.trim() || !form.basePrice) {
              toast.error("Name and base price are required.");
              return;
            }
            save.mutate();
          }}
          disabled={save.isPending}
          className="btn-primary mt-2 justify-center"
        >
          {save.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isEdit ? (
            "Save changes"
          ) : (
            "Create room type"
          )}
        </button>
      </DialogContent>
    </Dialog>
  );
}
