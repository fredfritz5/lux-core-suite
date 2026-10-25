import type { ImportRowStatus, Prisma } from "@prisma/client";
import { IMPORT_WORKBOOKS, isAvailableWorkbook } from "./importRegistry.js";

// Import-II — read side of the execution ledger (import_row_results). Kept
// free of any dependency on importJobService so that service can attach an
// execution summary to a job's detail without an import cycle.

export const EXECUTION_ROW_LIST_LIMIT = 1000;

export interface ExecutionRowReport {
  sheetId: string;
  sheetName: string;
  rowNumber: number;
  targetEntity: string;
  // What the customer typed (room number / room type name) — the thing they
  // recognise. Never the uploaded cell contents beyond that one key value.
  label: string;
  status: ImportRowStatus;
  createdRecordId: string | null;
  attemptCount: number;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface ExecutionSummary {
  total: number;
  counts: Record<ImportRowStatus, number>;
  rows: ExecutionRowReport[];
  rowsTruncated: boolean;
}

const EMPTY_COUNTS = (): Record<ImportRowStatus, number> => ({ PENDING: 0, SUCCEEDED: 0, SKIPPED_DUPLICATE: 0, FAILED: 0, EXCLUDED: 0 });

export async function loadExecutionSummary(tx: Prisma.TransactionClient, jobId: string): Promise<ExecutionSummary | null> {
  const grouped = await tx.importRowResult.groupBy({ by: ["status"], where: { importJobId: jobId }, _count: { _all: true } });
  if (grouped.length === 0) return null;
  const counts = EMPTY_COUNTS();
  let total = 0;
  for (const g of grouped) {
    counts[g.status] = g._count._all;
    total += g._count._all;
  }
  const found = await tx.importRowResult.findMany({
    where: { importJobId: jobId },
    take: EXECUTION_ROW_LIST_LIMIT,
    select: {
      sheetId: true,
      sheetName: true,
      rowNumber: true,
      targetEntity: true,
      label: true,
      status: true,
      createdRecordId: true,
      attemptCount: true,
      errorCode: true,
      errorMessage: true,
    },
  });
  // Worksheet order is the registry's dependency order (Room Types, then
  // Rooms) — the order the file is processed and read in. Sorting by the
  // sheet NAME would depend on database collation, which ignores spaces.
  const order = new Map<string, number>();
  for (const workbook of IMPORT_WORKBOOKS) if (isAvailableWorkbook(workbook)) workbook.sheets.forEach((sheet, index) => order.set(sheet.id, index));
  const rows = found.sort((a, b) => (order.get(a.sheetId) ?? 99) - (order.get(b.sheetId) ?? 99) || a.rowNumber - b.rowNumber);
  return { total, counts, rows, rowsTruncated: total > rows.length };
}
