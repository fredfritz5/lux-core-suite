import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";

// Phase 5 - one safe way to make "add items to an open order" idempotent for every order engine (Restaurant now, Bar now, others
// later). The key row is written in the SAME transaction as the item rows:
//   * the first request inserts the key and goes on to add the items;
//   * a repeat (double tap, retry after a lost response) finds the key and adds nothing;
//   * two requests racing each other: the second INSERT waits on the unique index until the first commits, then sees the key;
//   * if the add fails and rolls back, the key rolls back with it, so a corrected retry is allowed.
// Reusing a key for a DIFFERENT order or a DIFFERENT payload is a client bug and is refused, never silently replayed.

export class RequestKeyReusedError extends Error {
  constructor() {
    super("That request key was already used for a different order or different items. Start a new request.");
  }
}

export type OrderRequestScope = "kitchen_order_items" | "bar_order_items";

// Stable JSON: object keys sorted, so the same intent always hashes the same regardless of property order.
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as object).sort().map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export const hashPayload = (payload: unknown): string => createHash("sha256").update(stable(payload)).digest("hex");

export async function claimOrderRequestKey(
  tx: Prisma.TransactionClient,
  a: { tenantId: string; propertyId: string; scope: OrderRequestScope; orderId: string; key: string; payload: unknown },
): Promise<"CLAIMED" | "REPLAY"> {
  const payloadHash = hashPayload(a.payload);
  // ON CONFLICT DO NOTHING (not a caught unique violation): a failed INSERT would abort the whole PostgreSQL transaction.
  const inserted = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO order_request_keys ("id", "tenantId", "propertyId", "scope", "orderId", "clientRequestId", "payloadHash")
    VALUES (${randomUUID()}, ${a.tenantId}, ${a.propertyId}, ${a.scope}, ${a.orderId}, ${a.key}, ${payloadHash})
    ON CONFLICT ("tenantId", "scope", "clientRequestId") DO NOTHING
    RETURNING "id"`;
  if (inserted.length === 1) return "CLAIMED";
  const existing = await tx.orderRequestKey.findUniqueOrThrow({ where: { tenantId_scope_clientRequestId: { tenantId: a.tenantId, scope: a.scope, clientRequestId: a.key } } });
  if (existing.orderId !== a.orderId || existing.payloadHash !== payloadHash) throw new RequestKeyReusedError();
  return "REPLAY";
}
