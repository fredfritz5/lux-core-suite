import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Loader2, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { listProperties, listRoomTypes, listRooms } from "@/lib/api/tenants";
import { createReservation } from "@/lib/api/reservations";
import { ApiError } from "@/lib/api/client";

const schema = z
  .object({
    propertyId: z.string().min(1, "Select a property"),
    roomId: z.string().min(1, "Select a room"),
    guestName: z.string().min(1, "Guest name is required"),
    guestPhone: z.string().optional(),
    guestEmail: z.union([z.literal(""), z.string().email()]).optional(),
    checkIn: z.string().min(1, "Check-in date is required"),
    checkOut: z.string().min(1, "Check-out date is required"),
    source: z.enum(["DIRECT", "WALK_IN", "EXTERNAL_CHANNEL"]),
  })
  .refine((data) => data.checkOut > data.checkIn, {
    message: "Check-out must be after check-in",
    path: ["checkOut"],
  });

type FormValues = z.infer<typeof schema>;

export function NewReservationDialog({ trigger }: { trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const roomTypes = useQuery({ queryKey: ["room-types"], queryFn: () => listRoomTypes(), enabled: open });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: open });

  const {
    register,
    handleSubmit,
    control,
    watch,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { source: "WALK_IN" },
  });

  const selectedPropertyId = watch("propertyId");
  const roomsForProperty = useMemo(
    () => (rooms.data ?? []).filter((r) => r.propertyId === selectedPropertyId),
    [rooms.data, selectedPropertyId],
  );

  const dataLoading = properties.isLoading || roomTypes.isLoading || rooms.isLoading;
  const needsPropertySetup = !dataLoading && (properties.data ?? []).length === 0;
  const needsRoomSetup = !dataLoading && !needsPropertySetup && (rooms.data ?? []).length === 0;

  const create = useMutation({
    mutationFn: createReservation,
    onSuccess: () => {
      toast.success("Reservation created");
      queryClient.invalidateQueries({ queryKey: ["reservations"] });
      reset({ source: "WALK_IN" });
      setOpen(false);
    },
    onError: (error) => {
      const message =
        error instanceof ApiError && error.status === 409
          ? error.message
          : "Could not create the reservation. Please check the details and try again.";
      toast.error(message);
    },
  });

  const onSubmit = (values: FormValues) => {
    create.mutate({
      propertyId: values.propertyId,
      roomId: values.roomId,
      guest: {
        name: values.guestName,
        phone: values.guestPhone || undefined,
        email: values.guestEmail || undefined,
      },
      checkIn: values.checkIn,
      checkOut: values.checkOut,
      source: values.source,
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <PrimaryButton variant="emerald" size="sm">
            <Plus className="h-3.5 w-3.5" /> New reservation
          </PrimaryButton>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New reservation</DialogTitle>
          <DialogDescription>
            {needsPropertySetup || needsRoomSetup
              ? "There's a setup step to finish before you can take a reservation."
              : "Create a booking directly. If the room isn't actually free for these dates, you'll get a clear conflict error instead of a silent double-booking."}
          </DialogDescription>
        </DialogHeader>

        {dataLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : needsPropertySetup ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <Building2 className="h-8 w-8 text-muted-foreground" />
            <p className="max-w-xs text-sm text-muted-foreground">
              You need to add a property before you can create a reservation — that's where rooms and
              rates live.
            </p>
            <Link to="/admin/property" onClick={() => setOpen(false)}>
              <PrimaryButton variant="emerald" size="sm">
                Go to Property setup
              </PrimaryButton>
            </Link>
          </div>
        ) : needsRoomSetup ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <Building2 className="h-8 w-8 text-muted-foreground" />
            <p className="max-w-xs text-sm text-muted-foreground">
              You have a property, but no rooms yet. Add a room type and at least one room before
              taking a reservation.
            </p>
            <Link to="/admin/property" onClick={() => setOpen(false)}>
              <PrimaryButton variant="emerald" size="sm">
                Go to Property setup
              </PrimaryButton>
            </Link>
          </div>
        ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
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
                      {(properties.data ?? []).map((p) => (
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

            <div className="space-y-1.5">
              <Label>Room</Label>
              <Controller
                control={control}
                name="roomId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange} disabled={!selectedPropertyId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select room" />
                    </SelectTrigger>
                    <SelectContent>
                      {roomsForProperty.map((r) => {
                        const type = roomTypes.data?.find((t) => t.id === r.roomTypeId);
                        return (
                          <SelectItem key={r.id} value={r.id}>
                            {r.label} {type ? `· ${type.name}` : ""}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.roomId && <p className="text-xs text-danger">{errors.roomId.message}</p>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="guestName">Guest name</Label>
              <Input id="guestName" {...register("guestName")} />
              {errors.guestName && <p className="text-xs text-danger">{errors.guestName.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="guestPhone">Guest phone</Label>
              <Input id="guestPhone" placeholder="2547XXXXXXXX" {...register("guestPhone")} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="guestEmail">Guest email (optional)</Label>
            <Input id="guestEmail" type="email" {...register("guestEmail")} />
            {errors.guestEmail && <p className="text-xs text-danger">{errors.guestEmail.message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="checkIn">Check-in</Label>
              <Input id="checkIn" type="date" {...register("checkIn")} />
              {errors.checkIn && <p className="text-xs text-danger">{errors.checkIn.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="checkOut">Check-out</Label>
              <Input id="checkOut" type="date" {...register("checkOut")} />
              {errors.checkOut && <p className="text-xs text-danger">{errors.checkOut.message}</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Source</Label>
            <Controller
              control={control}
              name="source"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WALK_IN">Walk-in</SelectItem>
                    <SelectItem value="DIRECT">Direct</SelectItem>
                    <SelectItem value="EXTERNAL_CHANNEL">External channel</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Create reservation
            </PrimaryButton>
          </DialogFooter>
        </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
