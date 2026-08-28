import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { findOrCreateGuest } from "../guests/guestService.js";

// Restaurant Business Unit Program, Phase 12 — a real future-dated table
// booking, backed by the same Postgres EXCLUDE USING gist mechanism
// reservationService.ts uses for rooms — see this model's own comment in
// schema.prisma for why a hard DB-level guarantee is the right tool here
// (a table, like a room, genuinely cannot seat two parties for the same
// window at once).
const EXCLUSION_VIOLATION_SQLSTATE = "23P01";

export class TableReservationPropertyMismatchError extends Error {
  constructor(tableId: string, propertyId: string) {
    super(`Table ${tableId} does not belong to property ${propertyId}`);
  }
}

export class TableNotAvailableError extends Error {
  constructor(tableId: string) {
    super(`Table ${tableId} is already reserved for an overlapping time`);
  }
}

export class InvalidReservationStatusTransitionError extends Error {}

const DEFAULT_DURATION_MINUTES = 90;

export function listTableReservations(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantTableReservation.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { table: { select: { id: true, name: true } }, guest: { select: { id: true, name: true, phone: true } } },
      orderBy: { startsAt: "asc" },
    }),
  );
}

interface CreateTableReservationInput {
  tableId: string;
  guestName: string;
  phone?: string;
  partySize: number;
  startsAt: Date;
  durationMinutes?: number;
  notes?: string;
}

export async function createTableReservation(tenantId: string, propertyId: string, input: CreateTableReservationInput) {
  return withTenant(tenantId, async (tx) => {
    const table = await tx.restaurantTable.findUniqueOrThrow({ where: { id: input.tableId }, select: { propertyId: true } });
    if (table.propertyId !== propertyId) {
      throw new TableReservationPropertyMismatchError(input.tableId, propertyId);
    }

    const guest = input.phone ? await findOrCreateGuest(tx, tenantId, { name: input.guestName, phone: input.phone }) : null;

    const startsAt = input.startsAt;
    const endsAt = new Date(startsAt.getTime() + (input.durationMinutes ?? DEFAULT_DURATION_MINUTES) * 60_000);

    try {
      return await tx.restaurantTableReservation.create({
        data: {
          tenantId,
          propertyId,
          tableId: input.tableId,
          guestId: guest?.id,
          guestName: input.guestName,
          phone: input.phone,
          partySize: input.partySize,
          startsAt,
          endsAt,
          notes: input.notes,
        },
        include: { table: { select: { id: true, name: true } }, guest: { select: { id: true, name: true, phone: true } } },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientUnknownRequestError && error.message.includes(EXCLUSION_VIOLATION_SQLSTATE)) {
        throw new TableNotAvailableError(input.tableId);
      }
      throw error;
    }
  });
}

async function transitionTableReservation(
  tenantId: string,
  id: string,
  to: "SEATED" | "COMPLETED" | "CANCELLED" | "NO_SHOW",
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await tx.restaurantTableReservation.findUniqueOrThrow({ where: { id } });
    assertPropertyContextMatch(reservation.propertyId, contextPropertyId);

    // Deliberately simple, not a full state-machine module — same
    // "kept deliberately simple this phase" call RestaurantTableStatus's
    // own comment already made for live floor status. Only two real
    // rules matter: you can't act on a reservation that's already in a
    // terminal state, and COMPLETED only makes sense once someone was
    // actually SEATED.
    const terminal = ["COMPLETED", "CANCELLED", "NO_SHOW"];
    if (terminal.includes(reservation.status)) {
      throw new InvalidReservationStatusTransitionError(`Reservation is already ${reservation.status.toLowerCase()}.`);
    }
    if (to === "COMPLETED" && reservation.status !== "SEATED") {
      throw new InvalidReservationStatusTransitionError("Only a seated reservation can be marked completed.");
    }

    return tx.restaurantTableReservation.update({ where: { id }, data: { status: to } });
  });
}

export const markSeated = (tenantId: string, id: string, contextPropertyId?: string) =>
  transitionTableReservation(tenantId, id, "SEATED", contextPropertyId);

export const markCompleted = (tenantId: string, id: string, contextPropertyId?: string) =>
  transitionTableReservation(tenantId, id, "COMPLETED", contextPropertyId);

export const cancelTableReservation = (tenantId: string, id: string, contextPropertyId?: string) =>
  transitionTableReservation(tenantId, id, "CANCELLED", contextPropertyId);

export const markNoShow = (tenantId: string, id: string, contextPropertyId?: string) =>
  transitionTableReservation(tenantId, id, "NO_SHOW", contextPropertyId);
