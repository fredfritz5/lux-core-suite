-- Digital pre-arrival check-in: registration (ID type/number, no photo
-- storage) and a plain key-issuance log. All nullable — no backfill
-- needed, since these describe something that either hasn't happened yet
-- (a future check-in) or genuinely never happened for past reservations.

CREATE TYPE "IdType" AS ENUM ('NATIONAL_ID', 'PASSPORT', 'DRIVING_LICENSE', 'OTHER');

ALTER TABLE "reservations" ADD COLUMN "idType" "IdType";
ALTER TABLE "reservations" ADD COLUMN "idNumber" TEXT;
ALTER TABLE "reservations" ADD COLUMN "registrationCompletedAt" TIMESTAMP(3);
ALTER TABLE "reservations" ADD COLUMN "keyLabel" TEXT;
ALTER TABLE "reservations" ADD COLUMN "keyIssuedAt" TIMESTAMP(3);
ALTER TABLE "reservations" ADD COLUMN "keyReturnedAt" TIMESTAMP(3);
