-- CreateEnum
CREATE TYPE "YearInReviewEventKind" AS ENUM ('OPENED', 'PLAYED', 'FINISHED', 'DOWNLOADED', 'SHARED');

-- CreateEnum
CREATE TYPE "YearInReviewPlatform" AS ENUM ('WEB', 'APP');

-- CreateTable
CREATE TABLE "YearInReviewEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "kind" "YearInReviewEventKind" NOT NULL,
    "platform" "YearInReviewPlatform" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "YearInReviewEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "YearInReviewEvent_year_createdAt_idx" ON "YearInReviewEvent"("year", "createdAt");

-- CreateIndex
CREATE INDEX "YearInReviewEvent_userId_year_idx" ON "YearInReviewEvent"("userId", "year");

-- AddForeignKey
ALTER TABLE "YearInReviewEvent" ADD CONSTRAINT "YearInReviewEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
