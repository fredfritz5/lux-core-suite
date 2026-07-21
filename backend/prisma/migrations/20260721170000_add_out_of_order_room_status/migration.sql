-- OUT_OF_ORDER: unplanned unavailability (broken AC, flood) — distinct
-- from the existing OUT_OF_SERVICE (planned, e.g. renovation).
ALTER TYPE "RoomStatus" ADD VALUE 'OUT_OF_ORDER';
