import type { Prisma, RoomType } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";

// UX-5 / Import-II — the one place a RoomType is written. Before this file
// the logic lived inline in POST /room-types, so a bulk path (Excel import,
// quick setup) would have had to either copy it or bypass it. Now the manual
// route, the Excel import executor and the quick-setup endpoint all call
// createRoomType, exactly as every unit writer calls createUnits.
//
// `existingTx` is the same opt-in as withTenant's: a caller that already
// holds a transaction (an import batch, quick setup) passes it so the
// room-type write, its audit event and the caller's own writes commit or
// roll back together. Without it the function opens its own, as before.

export type RoomTypeData = Omit<Prisma.RoomTypeUncheckedCreateInput, "id" | "tenantId" | "propertyId" | "createdAt" | "updatedAt">;

export interface CreateRoomTypeInput {
  tenantId: string;
  // Always the enforced property (req.propertyContext / the import job's
  // bound property) — never a value read from a request body or a file.
  propertyId: string;
  data: RoomTypeData;
}

export async function createRoomType(input: CreateRoomTypeInput, existingTx?: Prisma.TransactionClient): Promise<RoomType> {
  return withTenant(
    input.tenantId,
    async (tx) => {
      const roomType = await tx.roomType.create({
        data: { ...input.data, tenantId: input.tenantId, propertyId: input.propertyId },
      });
      await recordAuditEvent(tx, input.tenantId, {
        action: "room_type.created",
        resourceType: "room_type",
        resourceId: roomType.id,
        propertyId: input.propertyId,
        businessUnitId: "accommodation",
        metadata: { name: roomType.name, basePrice: String(roomType.basePrice) },
      });
      return roomType;
    },
    existingTx,
  );
}
