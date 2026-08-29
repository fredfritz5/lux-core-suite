-- EPIC 1 gap-closure — a hotel guest can now self-submit a conference
-- enquiry via the Guest Portal; this links that booking back to the
-- Guest record (nullable — staff-entered corporate bookings have no
-- Guest at all, clientName alone covers those).

ALTER TABLE "conference_bookings" ADD COLUMN IF NOT EXISTS "guestId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'conference_bookings_guestId_fkey'
  ) THEN
    ALTER TABLE "conference_bookings"
      ADD CONSTRAINT "conference_bookings_guestId_fkey"
      FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
