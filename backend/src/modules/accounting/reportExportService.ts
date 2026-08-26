import ExcelJS from "exceljs";
import { getRevenueByDepartment } from "./accountingService.js";

// Phase D3 §20 — the first real .xlsx export (every prior export in this
// codebase is client-side CSV, see dashboard.reports.tsx's downloadCsv).
// Scoped to the one report that ties every Business Unit's earned
// revenue together in one place — the natural first candidate, not an
// attempt to convert every existing CSV export in this same pass.
const DEPARTMENT_LABELS: Record<string, string> = {
  room: "Room",
  kitchen: "Kitchen",
  laundry: "Laundry",
  facilities: "Facilities",
  bar: "Bar",
  coffeeShop: "Coffee Shop",
  spa: "Spa",
  conferenceEvents: "Conference & Events",
  poolRecreation: "Pool & Recreation",
  transportation: "Transportation",
  gym: "Gym",
};

export async function generateRevenueByDepartmentWorkbook(tenantId: string, propertyId?: string): Promise<Buffer> {
  const revenue = await getRevenueByDepartment(tenantId, propertyId);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Hospitality Core";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Revenue by Department");
  sheet.columns = [
    { header: "Department", key: "department", width: 28 },
    { header: "Revenue billed (KSh)", key: "amount", width: 22 },
  ];
  sheet.getRow(1).font = { bold: true };

  for (const [key, label] of Object.entries(DEPARTMENT_LABELS)) {
    const amount = (revenue as unknown as Record<string, number>)[key] ?? 0;
    sheet.addRow({ department: label, amount });
  }
  const totalRow = sheet.addRow({ department: "Total", amount: revenue.total });
  totalRow.font = { bold: true };

  sheet.getColumn("amount").numFmt = "#,##0.00";

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
