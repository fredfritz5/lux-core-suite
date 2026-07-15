import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";

export const Route = createFileRoute("/book/confirmation")({
  head: () => ({ meta: [{ title: "Reservation confirmed — Lumière" }, { name: "robots", content: "noindex" }] }),
  component: Confirmation,
});

function Confirmation() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-24 text-center md:px-10">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-soft ring-1 ring-emerald/40">
        <CheckCircle2 className="h-6 w-6 text-emerald" />
      </div>
      <div className="mt-6 text-eyebrow text-gold/80">Confirmation · LUM-48210</div>
      <h1 className="mt-3 font-display text-4xl font-medium tracking-tight md:text-5xl text-balance">
        A room is being prepared for you.
      </h1>
      <p className="mx-auto mt-6 max-w-lg text-base leading-relaxed text-muted-foreground">
        Your Executive Suite is confirmed for Friday 12 November. A concierge will be in touch shortly with
        your arrival details. We look forward to welcoming you.
      </p>

      <GlassPanel strong className="mx-auto mt-12 max-w-xl p-6 text-left">
        <div className="grid grid-cols-2 gap-6 text-sm">
          <Field label="Guest" value="Marcus Sterling" />
          <Field label="Confirmation" value="LUM-48210" />
          <Field label="Arrival" value="Fri, 12 Nov · 3:00 PM" />
          <Field label="Departure" value="Mon, 15 Nov · 12:00 PM" />
          <Field label="Room" value="Executive Suite · 402" />
          <Field label="Total charged" value="$2,120" />
        </div>
      </GlassPanel>

      <div className="mt-10 flex justify-center gap-3">
        <Link to="/book">
          <PrimaryButton variant="ghost">Back to stays</PrimaryButton>
        </Link>
        <PrimaryButton variant="gold">Add to calendar</PrimaryButton>
      </div>
    </div>
  );
}
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="mt-1 font-medium text-foreground">{value}</div>
    </div>
  );
}
