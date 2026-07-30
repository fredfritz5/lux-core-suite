-- AlterTable
ALTER TABLE "channels" ADD COLUMN     "commissionRatePercent" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "channelId" TEXT;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "channels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

