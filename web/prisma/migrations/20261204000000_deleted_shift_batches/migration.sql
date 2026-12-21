-- CreateTable
CREATE TABLE "DeletedShiftBatch" (
    "id" TEXT NOT NULL,
    "location" TEXT,
    "firstShiftStart" TIMESTAMP(3) NOT NULL,
    "lastShiftStart" TIMESTAMP(3) NOT NULL,
    "shiftCount" INTEGER NOT NULL,
    "volunteerCount" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "deletedById" TEXT,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "restoredAt" TIMESTAMP(3),

    CONSTRAINT "DeletedShiftBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeletedShiftBatch_location_deletedAt_idx" ON "DeletedShiftBatch"("location", "deletedAt");
