-- AlterTable
ALTER TABLE "guests" ADD COLUMN     "passwordResetExpiresAt" TIMESTAMP(3),
ADD COLUMN     "passwordResetToken" TEXT,
ADD COLUMN     "portalActivatedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "guests_passwordResetToken_key" ON "guests"("passwordResetToken");
