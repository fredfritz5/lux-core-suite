import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Calendar } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { usePropertyName } from "@/hooks/use-property-name";

function defaultDate(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export const Route = createFileRoute("/_public/booking")({
  head: () => ({ meta: [{ title: "Book Your Stay" }] }),
  component: Booking,
});

// The header's "Book Stay" entry point — picks dates, then hands off to
// the real rooms list (with live availability per room type) rather than
// duplicating that logic here.
function Booking() {
  const propertyName = usePropertyName();
  const navigate = useNavigate();
  const [checkIn, setCheckIn] = useState(defaultDate(1));
  const [checkOut, setCheckOut] = useState(defaultDate(3));

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} />
      <section className="container-luxe flex min-h-[70vh] flex-col items-center justify-center pt-32 pb-24 text-center">
        <div className="eyebrow">Reserve Your Stay</div>
        <h1 className="display-2 mt-4">When would you like to arrive?</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigate({ to: "/rooms", search: { checkIn, checkOut } });
          }}
          className="glass-card shadow-luxe mt-12 grid w-full max-w-2xl grid-cols-1 gap-px overflow-hidden rounded-sm bg-border sm:grid-cols-[1fr_1fr_auto]"
        >
          <label className="flex items-center gap-4 bg-card p-5 text-left">
            <Calendar className="h-4 w-4 text-primary shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="eyebrow !text-[10px]">Arrival</div>
              <input
                type="date"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
                className="w-full bg-transparent font-medium text-foreground focus:outline-none"
              />
            </div>
          </label>
          <label className="flex items-center gap-4 bg-card p-5 text-left">
            <Calendar className="h-4 w-4 text-primary shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="eyebrow !text-[10px]">Departure</div>
              <input
                type="date"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
                className="w-full bg-transparent font-medium text-foreground focus:outline-none"
              />
            </div>
          </label>
          <button type="submit" className="btn-luxe p-2 m-2 sm:m-2">
            View Rooms
          </button>
        </form>
      </section>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}
