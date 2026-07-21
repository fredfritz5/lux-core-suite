-- CHECKING_IN: reception actively processing a guest — a real,
-- visible intermediate state between CONFIRMED and CHECKED_IN.
ALTER TYPE "ReservationStatus" ADD VALUE 'CHECKING_IN';
