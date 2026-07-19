import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { listReservations } from "@/lib/api/reservations";
import { listPayments } from "@/lib/api/payments";
import { listGuests } from "@/lib/api/guests";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/reports")({
  component: Reports,
});

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function Reports() {
  const { selectedPropertyId } = usePropertyContext();
  const reservations = useQuery({
    queryKey: ["reservations", selectedPropertyId],
    queryFn: () => listReservations(selectedPropertyId),
  });
  const payments = useQuery({
    queryKey: ["payments", selectedPropertyId],
    queryFn: () => listPayments(selectedPropertyId),
  });
  const guests = useQuery({ queryKey: ["guests"], queryFn: listGuests });

  const isLoading = reservations.isLoading || payments.isLoading || guests.isLoading;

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
      description: "Every guest profile, deduplicated by phone number.",
      count: guests.data?.length ?? 0,
      onExport: exportGuests,
    },
  ];

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Insights"
        title="Reports"
        description="Export your live data as CSV for accounting, audits, or further analysis."
      />

      {isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          {reports.map((r) => (
            <GlassPanel key={r.title} className="flex flex-col p-6">
              <div className="text-eyebrow">{r.count} records</div>
              <h2 className="mt-1 font-display text-lg font-medium">{r.title}</h2>
              <p className="mt-2 flex-1 text-sm text-muted-foreground">{r.description}</p>
              <PrimaryButton variant="ghost" size="sm" className="mt-4 w-fit" onClick={r.onExport}>
                <Download className="h-3.5 w-3.5" /> Export CSV
              </PrimaryButton>
            </GlassPanel>
          ))}
        </div>
      )}
    </div>
  );
}
