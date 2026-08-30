-- EPIC1 Phase 10 gap-closure.
--
-- 1. rooms gains a real duplicate-prevention constraint: two rooms with
--    the identical label at the same property is a plausible staff
--    mistake (double-click "Add," or a bulk-paste with an overlapping
--    range) with no safety net today, and breaks the natural
--    expectation that a room label uniquely identifies a physical room
--    across front desk, housekeeping, and reservations.
-- 2. suppliers gains the same protection, tenant-wide (Supplier has no
--    propertyId of its own).
-- 3. MediaCategory gains CONFERENCE_VENUE — the one "photograph a
--    physical space" entity (alongside Facility/Pool Area, which both
--    already have their own category) with no photo-upload category at
--    all.
--
-- First attempt at this migration found a real pre-existing duplicate
-- room label in live data (a different tenant's property than the ones
-- checked by hand before writing this) — the CREATE UNIQUE INDEX failed
-- with a real conflict. Rather than guessing which of the two rows is
-- "correct" and deleting one (risking real reservation/order history
-- tied to whichever room is discarded), every row beyond the first
-- (ordered by createdAt, so the room's original identity is preserved)
-- in any (propertyId, label) group gets a disambiguating suffix
-- appended to its label, using the row's own id so the new label is
-- guaranteed unique — flags it for staff attention without destroying
-- or guessing at anything. Same treatment for suppliers, in case the
-- same class of pre-existing duplicate exists there too.

WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY "propertyId", label ORDER BY "createdAt", id) AS rn
  FROM "rooms"
)
UPDATE "rooms" r
SET label = r.label || ' [dup-' || substring(r.id, 1, 6) || ']'
FROM ranked
WHERE r.id = ranked.id AND ranked.rn > 1;

WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY "tenantId", name ORDER BY "createdAt", id) AS rn
  FROM "suppliers"
)
UPDATE "suppliers" s
SET name = s.name || ' [dup-' || substring(s.id, 1, 6) || ']'
FROM ranked
WHERE s.id = ranked.id AND ranked.rn > 1;

ALTER TABLE "rooms" ADD CONSTRAINT "rooms_propertyId_label_key" UNIQUE ("propertyId", "label");

ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_tenantId_name_key" UNIQUE ("tenantId", "name");

ALTER TYPE "MediaCategory" ADD VALUE 'CONFERENCE_VENUE';
