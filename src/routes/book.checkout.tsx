import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2, Lock } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { roomTypes } from "@/lib/mock-data";

export const Route = createFileRoute("/book/checkout")({
  head: () => ({ meta: [{ title: "Checkout — Lumière" }, { name: "robots", content: "noindex" }] }),
  component: Checkout,
});

function Checkout() {
  const room = roomTypes[0];
  const nights = 3;
  const sub = room.price * nights;
  const tax = Math.round(sub * 0.14);
  const total = sub + tax;

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-12 md:px-10">
      <div className="text-eyebrow">Step 2 of 2</div>
      <h1 className="mt-2 font-display text-3xl font-medium tracking-tight md:text-4xl">
        Complete your reservation
      </h1>

      <div className="mt-10 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <form className="space-y-6">
          <Section title="Guest details">
            <div className="grid grid-cols-2 gap-3">
              <Input label="First name" placeholder="Marcus" />
              <Input label="Last name" placeholder="Sterling" />
              <Input label="Email" placeholder="marcus@example.com" className="col-span-2" />
              <Input label="Phone" placeholder="+33 6 12 34 56 78" className="col-span-2" />
            </div>
          </Section>

          <Section title="Preferences" subtitle="Optional — passed to your room attendant">
            <textarea
              rows={3}
              placeholder="Late arrival, allergies, celebration…"
              className="w-full rounded-md border-0 bg-white/5 p-3 text-sm ring-1 ring-white/10 placeholder:text-muted-foreground/70 focus:bg-white/[0.08] focus:outline-none focus:ring-emerald/40"
            />
          </Section>

          <Section title="Payment" subtitle="Secured by Hospitality Core Payments">
            <div className="space-y-3">
              <Input label="Card number" placeholder="4242 4242 4242 4242" />
              <div className="grid grid-cols-2 gap-3">
                <Input label="Expiry" placeholder="12 / 28" />
                <Input label="CVC" placeholder="123" />
              </div>
              <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" className="accent-emerald" defaultChecked />
                Save this card for future stays across the collection
              </label>
            </div>
          </Section>
        </form>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <GlassPanel strong className="overflow-hidden">
            <div className="flex gap-4 border-b border-white/5 p-5">
              <img
                src={room.image}
                alt={room.name}
                width={160}
                height={120}
                className="h-20 w-24 rounded-md object-cover"
              />
              <div>
                <div className="text-[10px] uppercase tracking-widest text-gold/80">
                  Lumière Grand Paris
                </div>
                <div className="font-display text-lg font-medium">{room.name}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">Fri, 12 Nov → Mon, 15 Nov · 3 nights</div>
              </div>
            </div>
            <div className="space-y-2 p-5 text-sm">
              <Row label={`$${room.price} × ${nights} nights`} value={`$${sub}`} />
              <Row label="Taxes & fees" value={`$${tax}`} />
              <Row label="Direct booking discount" value={<span className="text-emerald">− $0</span>} />
              <div className="my-3 h-px bg-white/5" />
              <Row
                label={<span className="font-medium">Total (USD)</span>}
                value={<span className="font-display text-xl text-foreground">${total}</span>}
              />
            </div>
            <div className="border-t border-white/5 p-5">
              <Link to="/book/confirmation">
                <PrimaryButton variant="gold" className="w-full">
                  Confirm & pay ${total}
                </PrimaryButton>
              </Link>
              <p className="mt-4 flex items-center justify-center gap-1.5 text-[10px] uppercase tracking-widest text-muted-foreground">
                <Lock className="h-3 w-3" /> Secured payment · 3D Secure
              </p>
            </div>
          </GlassPanel>

          <div className="mt-4 flex items-start gap-2 rounded-md bg-emerald-soft p-3 ring-1 ring-emerald/20">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald" />
            <p className="text-xs leading-relaxed text-foreground/80">
              Free cancellation until 24 hours before arrival. You will not be charged until check-in.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <GlassPanel className="p-6">
      <div className="mb-4">
        <div className="font-display text-base font-medium">{title}</div>
        {subtitle && <div className="mt-0.5 text-xs text-muted-foreground">{subtitle}</div>}
      </div>
      {children}
    </GlassPanel>
  );
}
function Input({
  label,
  placeholder,
  className = "",
}: {
  label: string;
  placeholder?: string;
  className?: string;
}) {
  return (
    <label className={"block " + className}>
      <span className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</span>
      <input
        placeholder={placeholder}
        className="mt-1.5 w-full rounded-md border-0 bg-white/5 px-3 py-2 text-sm ring-1 ring-white/10 placeholder:text-muted-foreground/50 focus:bg-white/[0.08] focus:outline-none focus:ring-emerald/40"
      />
    </label>
  );
}
function Row({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}
