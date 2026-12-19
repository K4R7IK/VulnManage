-- Add the open-period start. Existing findings get their last reopen date,
-- or their first seen date when they were never reopened.
ALTER TABLE "Finding" ADD COLUMN "openedAt" TIMESTAMP(3);

UPDATE "Finding" f
SET "openedAt" = COALESCE(
  (SELECT MAX(e."at") FROM "FindingEvent" e
   WHERE e."findingId" = f."id" AND e."type" = 'REOPENED'),
  f."firstSeenAt"
);

ALTER TABLE "Finding" ALTER COLUMN "openedAt" SET NOT NULL;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "slaCritical" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "slaHigh" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "slaLow" INTEGER NOT NULL DEFAULT 180,
ADD COLUMN     "slaMedium" INTEGER NOT NULL DEFAULT 90;

-- CreateIndex
CREATE INDEX "Finding_tenantId_status_openedAt_idx" ON "Finding"("tenantId", "status", "openedAt");
