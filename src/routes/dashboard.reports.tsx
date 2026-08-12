import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, ListChecks, Loader2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import { listReservations } from "@/lib/api/reservations";
import { listPayments } from "@/lib/api/payments";
import { listGuests } from "@/lib/api/guests";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/reports")({
  head: () => ({ meta: [{ title: "Reports — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <PropertyProvider>
      <ReportsPage />
    </PropertyProvider>
  ),
});

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function ReportsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const { filterPropertyId } = usePropertyContext();

  const reservations = useQuery({
    queryKey: ["reservations", filterPropertyId],
    queryFn: () => listReservations(filterPropertyId),
    enabled: isReady,
  });
  const payments = useQuery({
    queryKey: ["payments", filterPropertyId],
    queryFn: () => listPayments(filterPropertyId),
    enabled: isReady,
  });
  const guests = useQuery({
    queryKey: ["guests", filterPropertyId],
    queryFn: () => listGuests(filterPropertyId),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const busy = reservations.isLoading || payments.isLoading || guests.isLoading;

  const exportReservations = () =>
    downloadCsv("reservations.csv", [
      ["Guest", "Room", "Room type", "Check-in", "Check-out", "Status", "Source"],
      ...(reservations.data ?? []).map((r) => [
        r.guest?.name ?? "",
        r.room?.label ?? "",
        r.room?.roomType?.name ?? "",
        r.checkIn,
        r.checkOut,
        r.status,
        r.source,
      ]),
    ]);

  const exportPayments = () =>
    downloadCsv("payments.csv", [
      ["Guest", "Room", "Method", "Amount", "Status", "Receipt", "Date"],
      ...(payments.data ?? []).map((p) => [
        p.reservation?.guest?.name ?? "",
        p.reservation?.room?.label ?? "",
        p.method,
        p.amount,
        p.status,
        p.mpesaReceiptNumber ?? "",
        p.createdAt,
      ]),
    ]);

  const exportGuests = () =>
    downloadCsv("guests.csv", [
      ["Name", "Phone", "Email", "Guest since"],
      ...(guests.data ?? []).map((g) => [g.name, g.phone ?? "", g.email ?? "", g.createdAt]),
    ]);

  const reports = [
    {
      title: "Reservations",
      description: "Every booking with its guest, room and status.",
      count: reservations.data?.length ?? 0,
      onExport: exportReservations,
    },
    {
      title: "Payments",
      description: "Every cash and M-Pesa transaction recorded.",
      count: payments.data?.length ?? 0,
      onExport: exportPayments,
    },
    {
      title: "Guests",
      description: "Every guest profile on file.",
      count: guests.data?.length ?? 0,
      onExport: exportGuests,
    },
  ];

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <ListChecks className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Reports</h1>
        </div>
        <PropertySwitcher />
      </div>
      <p className="mt-2 text-sm text-subtle">
        Export your live data as CSV for accounting, audits, or further analysis.
      </p>

      {busy ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {reports.map((r) => (
            <div key={r.title} className="flex flex-col border border-hairline bg-card p-6">
              <div className="text-[11px] uppercase tracking-[0.2em] text-subtle">
                {r.count} records
              </div>
              <h2 className="mt-2 font-sans font-semibold text-xl">{r.title}</h2>
              <p className="mt-2 flex-1 text-sm text-subtle">{r.description}</p>
              <button onClick={r.onExport} className="btn-ghost mt-4 w-fit text-sm">
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </div>
          ))}
        </div>
      )}
    </OpsShell>
  );
}
