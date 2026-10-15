import { useMemo, useRef } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { AlertTriangle, ArrowRight, BedDouble, Building2, CircleDollarSign, DoorOpen, Loader2, MapPin, ShieldCheck } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { listProperties, listRooms } from "@/lib/api/tenants";
import { listPayments } from "@/lib/api/payments";
import { getDashboardReport } from "@/lib/api/reports";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import { landingForBranch } from "@/lib/post-auth-routing";

gsap.registerPlugin(useGSAP);

export const Route = createFileRoute("/dashboard/owner/")({
  head: () => ({ meta: [{ title: "Owner Portfolio | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: OwnerPage,
});

function OwnerPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const navigate = useNavigate();
  const { setSelectedPropertyId } = usePropertyContext();
  const pageRef = useRef<HTMLDivElement>(null);

  // These requests are intentionally organization-wide. They power the
  // Owner's portfolio and are never used by a branch-assigned role.
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  const rooms = useQuery({ queryKey: ["rooms", "owner-portfolio"], queryFn: () => listRooms(), enabled: isReady });
  const payments = useQuery({ queryKey: ["payments", "owner-portfolio"], queryFn: () => listPayments(), enabled: isReady });
  const report = useQuery({ queryKey: ["reports", "dashboard", "owner-portfolio"], queryFn: () => getDashboardReport(), enabled: isReady });

  const rows = useMemo(() => {
    return (properties.data ?? []).map((property) => {
      const propertyRooms = (rooms.data ?? []).filter((room) => room.propertyId === property.id);
      const occupied = propertyRooms.filter((room) => room.status === "OCCUPIED").length;
      const unavailable = propertyRooms.filter((room) => room.status === "OUT_OF_SERVICE" || room.status === "OUT_OF_ORDER").length;
      const maintenance = propertyRooms.filter((room) => room.maintenanceNeeded).length;
      const revenue = (payments.data ?? [])
        .filter((payment) => {
          const directPropertyId = (payment as { propertyId?: string }).propertyId;
          return payment.status === "COMPLETED" && (directPropertyId === property.id || payment.reservation?.propertyId === property.id);
        })
        .reduce((sum, payment) => sum + Number(payment.amount), 0);

      return {
        property,
        rooms: propertyRooms.length,
        occupied,
        occupancy: propertyRooms.length > 0 ? (occupied / propertyRooms.length) * 100 : 0,
        unavailable,
        maintenance,
        revenue,
      };
    });
  }, [properties.data, rooms.data, payments.data]);

  const attentionItems = useMemo(
    () =>
      rows.flatMap((row) => {
        const items: { branch: string; message: string; tone: "warning" | "critical" }[] = [];
        if (row.property.status === "INACTIVE") items.push({ branch: row.property.name, message: "Branch is inactive", tone: "critical" });
        if (row.rooms === 0) items.push({ branch: row.property.name, message: "No rooms are configured", tone: "warning" });
        if (row.unavailable > 0) items.push({ branch: row.property.name, message: `${row.unavailable} room${row.unavailable === 1 ? " is" : "s are"} unavailable`, tone: "critical" });
        if (row.maintenance > 0) items.push({ branch: row.property.name, message: `${row.maintenance} room${row.maintenance === 1 ? " needs" : "s need"} maintenance`, tone: "warning" });
        return items;
      }),
    [rows],
  );

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      gsap.from("[data-owner-reveal]", { autoAlpha: 0, y: 18, duration: 0.55, stagger: 0.07, ease: "power2.out" });
    },
    { scope: pageRef, dependencies: [rows.length] },
  );

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }

  const busy = properties.isLoading || rooms.isLoading || payments.isLoading || report.isLoading;
  const totalRooms = rooms.data?.length ?? 0;
  const occupiedRooms = (rooms.data ?? []).filter((room) => room.status === "OCCUPIED").length;
  const totalRevenue = rows.reduce((sum, row) => sum + row.revenue, 0);
  const occupancy = totalRooms > 0 ? (occupiedRooms / totalRooms) * 100 : report.data?.occupancy ?? 0;

  const openBranch = async (propertyId: string) => {
    setSelectedPropertyId(propertyId);
    navigate({ to: await landingForBranch(propertyId) });
  };

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems}>
      <div ref={pageRef}>
        <section data-owner-reveal className="relative overflow-hidden rounded-xl bg-[#123D32] px-6 py-7 text-[#F7F2E8] shadow-[var(--shadow-lg)] sm:px-8 sm:py-9">
          <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full border border-[#D5AA5A]/20" aria-hidden="true" />
          <div className="absolute -right-3 -top-5 h-36 w-36 rounded-full border border-[#D5AA5A]/20" aria-hidden="true" />
          <div className="relative max-w-3xl">
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.24em] text-[#E2C182]"><ShieldCheck className="h-4 w-4" /> Organization command center</div>
            <h1 className="mt-4 font-display text-4xl uppercase leading-none tracking-wide sm:text-5xl">Your portfolio, clearly.</h1>
            <p className="mt-4 max-w-2xl text-sm leading-6 text-[#DCE7E0] sm:text-base">Review the whole organization here. Open a branch only when you are ready to work inside its operations.</p>
          </div>
        </section>

        {busy ? (
          <div className="mt-16 grid h-64 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>
        ) : (
          <>
            <section data-owner-reveal aria-label="Portfolio totals" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <PortfolioStat icon={Building2} label="Active branches" value={`${rows.filter((row) => row.property.status === "ACTIVE").length} / ${rows.length}`} />
              <PortfolioStat icon={BedDouble} label="Rooms in inventory" value={String(totalRooms)} detail={`${occupiedRooms} occupied now`} />
              <PortfolioStat icon={DoorOpen} label="Portfolio occupancy" value={`${occupancy.toFixed(1)}%`} />
              <PortfolioStat icon={CircleDollarSign} label="Revenue collected" value={currency(totalRevenue, { compact: true })} dark />
            </section>

            <section data-owner-reveal className="mt-5 rounded-xl border border-hairline bg-card shadow-[var(--shadow-sm)]">
              <div className="flex items-center justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
                <div><div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-gold-dark">Management attention</div><h2 className="mt-1 font-sans text-lg font-semibold">Across every branch</h2></div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${attentionItems.length > 0 ? "bg-warning-bg text-warning" : "bg-success-bg text-success"}`}>{attentionItems.length > 0 ? `${attentionItems.length} to review` : "All clear"}</span>
              </div>
              {attentionItems.length === 0 ? (
                <div className="flex items-center gap-3 px-5 py-5 text-sm text-subtle sm:px-6"><ShieldCheck className="h-5 w-5 text-success" /> No branch-level room or activation issues need attention.</div>
              ) : (
                <ul className="grid divide-y divide-hairline md:grid-cols-2 md:divide-y-0">
                  {attentionItems.slice(0, 6).map((item) => (
                    <li key={`${item.branch}-${item.message}`} className="flex items-start gap-3 px-5 py-4 sm:px-6">
                      <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${item.tone === "critical" ? "text-destructive" : "text-warning"}`} />
                      <div><div className="text-sm font-medium">{item.branch}</div><div className="mt-0.5 text-xs text-subtle">{item.message}</div></div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section data-owner-reveal className="mt-8">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-gold-dark">Branch directory</div><h2 className="mt-1 font-sans text-2xl font-semibold tracking-tight">Choose where to work</h2></div>
                <p className="text-xs text-subtle">Opening a branch scopes every operational screen to it.</p>
              </div>
              {rows.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-hairline bg-card p-10 text-center text-sm text-subtle">No branches have been created yet.</div>
              ) : (
                <div className="mt-4 grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                  {rows.map((row) => (
                    <button key={row.property.id} type="button" onClick={() => void openBranch(row.property.id)} className="group overflow-hidden rounded-xl border border-hairline bg-card text-left shadow-[var(--shadow-sm)] transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[var(--shadow-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
                      <div className="flex items-start justify-between gap-4 border-b border-hairline p-5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${row.property.status === "ACTIVE" ? "bg-success" : "bg-destructive"}`} /><span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-subtle">{row.property.status}</span></div>
                          <h3 className="mt-3 truncate font-sans text-xl font-semibold">{row.property.name}</h3>
                          <div className="mt-1 flex items-center gap-1.5 truncate text-xs text-subtle"><MapPin className="h-3.5 w-3.5 shrink-0" /> {row.property.address || "Address not added"}</div>
                        </div>
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-soft text-primary transition-transform duration-200 group-hover:translate-x-0.5"><ArrowRight className="h-4 w-4" /></span>
                      </div>
                      <div className="grid grid-cols-3 divide-x divide-hairline px-2 py-4">
                        <BranchMetric label="Occupancy" value={`${row.occupancy.toFixed(0)}%`} />
                        <BranchMetric label="Rooms" value={String(row.rooms)} />
                        <BranchMetric label="Revenue" value={currency(row.revenue, { compact: true })} />
                      </div>
                      <div className="flex items-center justify-between bg-stone/45 px-5 py-3 text-xs">
                        <span className={row.unavailable + row.maintenance > 0 ? "font-medium text-warning" : "text-subtle"}>{row.unavailable + row.maintenance > 0 ? `${row.unavailable + row.maintenance} operational item${row.unavailable + row.maintenance === 1 ? "" : "s"} to review` : "Operations clear"}</span>
                        <span className="font-semibold text-primary">Open branch</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </OpsShell>
  );
}

function PortfolioStat({ icon: Icon, label, value, detail, dark = false }: { icon: typeof Building2; label: string; value: string; detail?: string; dark?: boolean }) {
  return (
    <div className={`rounded-xl border p-5 shadow-[var(--shadow-sm)] ${dark ? "border-[#123D32] bg-[#123D32] text-white" : "border-hairline bg-card"}`}>
      <div className="flex items-center justify-between gap-3"><div className={`text-[10px] font-semibold uppercase tracking-[0.18em] ${dark ? "text-[#DCE7E0]" : "text-subtle"}`}>{label}</div><Icon className={`h-4 w-4 ${dark ? "text-[#E2C182]" : "text-primary"}`} /></div>
      <div className="mt-4 font-sans text-3xl font-semibold tracking-tight">{value}</div>
      {detail && <div className={`mt-1 text-xs ${dark ? "text-[#DCE7E0]" : "text-subtle"}`}>{detail}</div>}
    </div>
  );
}

function BranchMetric({ label, value }: { label: string; value: string }) {
  return <div className="px-3 text-center"><div className="text-[10px] uppercase tracking-[0.14em] text-subtle">{label}</div><div className="mt-1 truncate text-sm font-semibold tabular-nums">{value}</div></div>;
}
