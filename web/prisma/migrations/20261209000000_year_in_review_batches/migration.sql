-- CreateEnum
CREATE TYPE "YearInReviewBatchScope" AS ENUM ('MISSING', 'OUTDATED', 'ALL');

-- AlterTable
ALTER TABLE "YearInReviewVideo" ADD COLUMN     "batchId" TEXT,
ADD COLUMN     "bulk" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "design" TEXT,
ADD COLUMN     "sizeBytes" INTEGER;

-- Videos made so far are marked with the design before the December 2026
-- look and music change (#1474). VIDEO_DESIGN in
-- lib/year-in-review-render.server.ts was bumped for that change alongside
-- this migration, so they start out counted as made before the latest design.
UPDATE "YearInReviewVideo"
SET "design" = '2026-12 grain, mixed shader backgrounds, Figtree, achievements list, twin avatars, regulars on aurora, strong grain, 120 BPM';

-- CreateTable
CREATE TABLE "YearInReviewBatch" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "scope" "YearInReviewBatchScope" NOT NULL,
    "size" INTEGER NOT NULL,
    "started" INTEGER NOT NULL DEFAULT 0,
    "ready" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "YearInReviewBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "YearInReviewBatch_finishedAt_createdAt_idx" ON "YearInReviewBatch"("finishedAt", "createdAt");

-- CreateIndex
CREATE INDEX "YearInReviewVideo_year_idx" ON "YearInReviewVideo"("year");

-- AddForeignKey
ALTER TABLE "YearInReviewVideo" ADD CONSTRAINT "YearInReviewVideo_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "YearInReviewBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YearInReviewBatch" ADD CONSTRAINT "YearInReviewBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
