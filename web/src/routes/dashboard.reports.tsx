import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, ListChecks, Loader2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCapabilities } from "@/hooks/use-capabilities";
import { can } from "@/lib/capabilities/model";
import { usePropertyContext } from "@/hooks/use-property-context";
import { listReservations } from "@/lib/api/reservations";
import { listPayments } from "@/lib/api/payments";
import { listGuests } from "@/lib/api/guests";
import { exportRevenueByDepartment } from "@/lib/api/accounting";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/reports")({
  head: () => ({ meta: [{ title: "Reports | Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => <ReportsPage />,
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

function ReportsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { filterPropertyId } = usePropertyContext();
  // WP-8A2 — the page opens with `reports`; each export reads an API with
  // its own backend gate, so each is only offered (and fetched) when the
  // user holds that capability, instead of failing with a 403.
  const capabilities = useCapabilities();
  const canReservations = can(capabilities, "accommodation.reservations.view");
  const canPayments = can(capabilities, "payments");
  const canGuests = can(capabilities, "guests.view");
  const canRevenue = can(capabilities, "accounting");

  const reservations = useQuery({
    queryKey: ["reservations", filterPropertyId],
    queryFn: () => listReservations(filterPropertyId),
    enabled: isReady && canReservations,
  });
  const payments = useQuery({
    queryKey: ["payments", filterPropertyId],
    queryFn: () => listPayments(filterPropertyId),
    enabled: isReady && canPayments,
  });
  const guests = useQuery({
    queryKey: ["guests", filterPropertyId],
    queryFn: () => listGuests(filterPropertyId),
    enabled: isReady && canGuests,
  });
  // Declared before the loading early-return (it was after it, a
  // rules-of-hooks violation that could throw "Rendered more hooks" on a
  // cold load).
  const exportRevenue = useMutation({
    mutationFn: () => exportRevenueByDepartment(filterPropertyId),
    onError: () => toast.error("Could not generate the report."),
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
    // EPIC1 Phase 8 gap-closure — most payments aren't reservation-linked
    // at all (Bar/Coffee Shop/Spa/Conference & Events/Pool & Recreation/
    // Transportation/Gym sales all have reservationId null), so every one
    // of them used to export with a blank Guest and Room and nothing else
    // identifying what was actually sold. Business Unit + Description
    // (Payment's own always-present human-readable label) make every row
    // identifiable regardless of whether it's reservation-linked.
    downloadCsv("payments.csv", [
      ["Business Unit", "Description", "Guest", "Room", "Method", "Amount", "Status", "Receipt", "Date"],
      ...(payments.data ?? []).map((p) => [
        p.businessUnitId,
        p.description,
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
    { allowed: canReservations, title: "Reservations", description: "Every booking with its guest, room and status.", count: reservations.data?.length ?? 0, onExport: exportReservations, format: "CSV" as const },
    { allowed: canPayments, title: "Payments", description: "Every cash and M-Pesa transaction recorded.", count: payments.data?.length ?? 0, onExport: exportPayments, format: "CSV" as const },
    { allowed: canGuests, title: "Guests", description: "Every guest profile on file.", count: guests.data?.length ?? 0, onExport: exportGuests, format: "CSV" as const },
    {
      allowed: canRevenue,
      title: "Revenue by Department",
      description: "What every Business Unit has billed: room, kitchen, laundry, facilities, bar, coffee shop, spa, conference & events, pool & recreation, transportation, and gym, in one workbook.",
      count: null,
      onExport: () => exportRevenue.mutate(),
      format: "XLSX" as const,
      isPending: exportRevenue.isPending,
    },
  ].filter((r) => r.allowed);

  return (
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <ListChecks className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Reports</h1>
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">Export your live data as CSV for accounting, audits, or further analysis.</p>

      {busy ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {reports.map((r) => (
            <div key={r.title} className="flex flex-col border border-hairline bg-card p-6">
              <div className="text-[11px] uppercase tracking-[0.2em] text-subtle">{r.count === null ? "Summary" : `${r.count} records`}</div>
              <h2 className="mt-2 font-sans font-semibold text-xl">{r.title}</h2>
              <p className="mt-2 flex-1 text-sm text-subtle">{r.description}</p>
              <button onClick={r.onExport} disabled={"isPending" in r && r.isPending} className="btn-ghost mt-4 w-fit text-sm disabled:opacity-50">
                {"isPending" in r && r.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Export {r.format}
              </button>
            </div>
          ))}
        </div>
      )}
    </OpsShell>
  );
}
