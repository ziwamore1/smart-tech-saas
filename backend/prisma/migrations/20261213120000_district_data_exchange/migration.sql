-- District Platform Phase 3: source-derived school data exchange snapshots.
-- Additive only. Schools remain the canonical owner of source records.

-- CreateEnum
CREATE TYPE "DataSnapshotStatus" AS ENUM ('READY', 'FAILED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "DataVerificationStatus" AS ENUM ('UNVERIFIED', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DataFreshnessStatus" AS ENUM ('FRESH', 'STALE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "DataQualitySeverity" AS ENUM ('INFO', 'WARNING', 'ERROR');

-- CreateTable
CREATE TABLE "DataCatalogueEntry" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "sourceModule" TEXT NOT NULL,
    "sourceModel" TEXT,
    "sensitivity" TEXT NOT NULL DEFAULT 'INTERNAL',
    "version" TEXT NOT NULL DEFAULT '1.0',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataCatalogueEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataMapping" (
    "id" TEXT NOT NULL,
    "catalogueEntryId" TEXT NOT NULL,
    "sourceField" TEXT NOT NULL,
    "targetField" TEXT NOT NULL,
    "transformation" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataSnapshot" (
    "id" TEXT NOT NULL,
    "catalogueEntryId" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "reportingPeriodStart" TIMESTAMP(3) NOT NULL,
    "reportingPeriodEnd" TIMESTAMP(3) NOT NULL,
    "academicYearId" TEXT,
    "termId" TEXT,
    "sourceExtractedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "DataSnapshotStatus" NOT NULL DEFAULT 'READY',
    "verificationStatus" "DataVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "checksum" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "provenance" JSONB NOT NULL DEFAULT '{}',
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataFreshnessRecord" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "sourceModule" TEXT NOT NULL,
    "sourceUpdatedAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "DataFreshnessStatus" NOT NULL,
    "ageSeconds" INTEGER,
    "details" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "DataFreshnessRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataQualityFinding" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "severity" "DataQualitySeverity" NOT NULL,
    "code" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataQualityFinding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DataCatalogueEntry_code_key" ON "DataCatalogueEntry"("code");

-- CreateIndex
CREATE INDEX "DataCatalogueEntry_category_isActive_idx" ON "DataCatalogueEntry"("category", "isActive");

-- CreateIndex
CREATE INDEX "DataCatalogueEntry_sourceModule_idx" ON "DataCatalogueEntry"("sourceModule");

-- CreateIndex
CREATE INDEX "DataMapping_catalogueEntryId_isActive_idx" ON "DataMapping"("catalogueEntryId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "DataMapping_catalogueEntryId_sourceField_key" ON "DataMapping"("catalogueEntryId", "sourceField");

-- CreateIndex
CREATE INDEX "DataSnapshot_schoolId_category_reportingPeriodStart_idx" ON "DataSnapshot"("schoolId", "category", "reportingPeriodStart");

-- CreateIndex
CREATE INDEX "DataSnapshot_schoolId_createdAt_idx" ON "DataSnapshot"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "DataSnapshot_catalogueEntryId_status_idx" ON "DataSnapshot"("catalogueEntryId", "status");

-- CreateIndex
CREATE INDEX "DataSnapshot_termId_idx" ON "DataSnapshot"("termId");

-- CreateIndex
CREATE INDEX "DataSnapshot_checksum_idx" ON "DataSnapshot"("checksum");

-- CreateIndex
CREATE INDEX "DataFreshnessRecord_snapshotId_idx" ON "DataFreshnessRecord"("snapshotId");

-- CreateIndex
CREATE INDEX "DataFreshnessRecord_status_checkedAt_idx" ON "DataFreshnessRecord"("status", "checkedAt");

-- CreateIndex
CREATE INDEX "DataQualityFinding_snapshotId_severity_idx" ON "DataQualityFinding"("snapshotId", "severity");

-- CreateIndex
CREATE INDEX "DataQualityFinding_code_createdAt_idx" ON "DataQualityFinding"("code", "createdAt");

-- AddForeignKey
ALTER TABLE "DataMapping" ADD CONSTRAINT "DataMapping_catalogueEntryId_fkey" FOREIGN KEY ("catalogueEntryId") REFERENCES "DataCatalogueEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataSnapshot" ADD CONSTRAINT "DataSnapshot_catalogueEntryId_fkey" FOREIGN KEY ("catalogueEntryId") REFERENCES "DataCatalogueEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataSnapshot" ADD CONSTRAINT "DataSnapshot_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataSnapshot" ADD CONSTRAINT "DataSnapshot_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataSnapshot" ADD CONSTRAINT "DataSnapshot_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataSnapshot" ADD CONSTRAINT "DataSnapshot_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataFreshnessRecord" ADD CONSTRAINT "DataFreshnessRecord_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "DataSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataQualityFinding" ADD CONSTRAINT "DataQualityFinding_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "DataSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
