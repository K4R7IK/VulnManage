-- CreateEnum
CREATE TYPE "Criticality" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "criticality" "Criticality",
ADD COLUMN     "description" TEXT,
ADD COLUMN     "environment" TEXT,
ADD COLUMN     "inInventory" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "inventoryAt" TIMESTAMP(3),
ADD COLUMN     "owner" TEXT,
ALTER COLUMN "firstSeenAt" DROP NOT NULL,
ALTER COLUMN "lastSeenAt" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Scan" ADD COLUMN     "unknownHostCount" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "Asset_tenantId_inInventory_lastSeenAt_idx" ON "Asset"("tenantId", "inInventory", "lastSeenAt");
