-- District Platform Phase 5: district-issued report requests, school targets,
-- confirmed submission versions, district review actions and immutable
-- acceptance snapshots. Additive only; no official reporting content is seeded.

-- CreateEnum
CREATE TYPE "ReportRequestStatus" AS ENUM ('OPEN', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReportTargetStatus" AS ENUM ('PENDING', 'DRAFT', 'SUBMITTED', 'RETURNED', 'ACCEPTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReportSubmissionStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'RETURNED', 'ACCEPTED');

-- CreateEnum
CREATE TYPE "ReportSubmissionVersionStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'RETURNED', 'ACCEPTED');

-- CreateEnum
CREATE TYPE "ReportReviewActionType" AS ENUM ('RETURNED', 'ACCEPTED');

-- CreateTable
CREATE TABLE "InstitutionalReportRequest" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "reportDefinitionVersionId" TEXT NOT NULL,
    "scheduleId" TEXT,
    "districtId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "periodLabel" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "ReportRequestStatus" NOT NULL DEFAULT 'OPEN',
    "instructions" TEXT,
    "issuedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstitutionalReportRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportRequestTarget" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "status" "ReportTargetStatus" NOT NULL DEFAULT 'PENDING',
    "openedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "returnedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportRequestTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportSubmission" (
    "id" TEXT NOT NULL,
    "requestTargetId" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "status" "ReportSubmissionStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportSubmissionVersion" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "ReportSubmissionVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "reference" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "payloadChecksum" TEXT,
    "submittedAt" TIMESTAMP(3),
    "submittedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportSubmissionVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportReviewAction" (
    "id" TEXT NOT NULL,
    "requestTargetId" TEXT NOT NULL,
    "submissionVersionId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "action" "ReportReviewActionType" NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportReviewAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportApprovalSnapshot" (
    "id" TEXT NOT NULL,
    "submissionVersionId" TEXT NOT NULL,
    "requestTargetId" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "snapshot" JSONB NOT NULL,
    "checksum" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportApprovalSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InstitutionalReportRequest_reference_key" ON "InstitutionalReportRequest"("reference");

-- CreateIndex
CREATE INDEX "InstitutionalReportRequest_districtId_status_periodStart_idx" ON "InstitutionalReportRequest"("districtId", "status", "periodStart");

-- CreateIndex
CREATE INDEX "InstitutionalReportRequest_reportDefinitionVersionId_status_idx" ON "InstitutionalReportRequest"("reportDefinitionVersionId", "status");

-- CreateIndex
CREATE INDEX "InstitutionalReportRequest_scheduleId_idx" ON "InstitutionalReportRequest"("scheduleId");

-- CreateIndex
CREATE INDEX "InstitutionalReportRequest_dueAt_status_idx" ON "InstitutionalReportRequest"("dueAt", "status");

-- CreateIndex
CREATE INDEX "ReportRequestTarget_requestId_status_idx" ON "ReportRequestTarget"("requestId", "status");

-- CreateIndex
CREATE INDEX "ReportRequestTarget_schoolId_status_idx" ON "ReportRequestTarget"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ReportRequestTarget_requestId_schoolId_key" ON "ReportRequestTarget"("requestId", "schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "ReportSubmission_requestTargetId_key" ON "ReportSubmission"("requestTargetId");

-- CreateIndex
CREATE INDEX "ReportSubmission_schoolId_status_idx" ON "ReportSubmission"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ReportSubmissionVersion_reference_key" ON "ReportSubmissionVersion"("reference");

-- CreateIndex
CREATE INDEX "ReportSubmissionVersion_submissionId_status_idx" ON "ReportSubmissionVersion"("submissionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ReportSubmissionVersion_submissionId_version_key" ON "ReportSubmissionVersion"("submissionId", "version");

-- CreateIndex
CREATE INDEX "ReportReviewAction_requestTargetId_createdAt_idx" ON "ReportReviewAction"("requestTargetId", "createdAt");

-- CreateIndex
CREATE INDEX "ReportReviewAction_reviewerId_createdAt_idx" ON "ReportReviewAction"("reviewerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReportApprovalSnapshot_submissionVersionId_key" ON "ReportApprovalSnapshot"("submissionVersionId");

-- CreateIndex
CREATE INDEX "ReportApprovalSnapshot_schoolId_createdAt_idx" ON "ReportApprovalSnapshot"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "ReportApprovalSnapshot_requestTargetId_idx" ON "ReportApprovalSnapshot"("requestTargetId");

-- AddForeignKey
ALTER TABLE "InstitutionalReportRequest" ADD CONSTRAINT "InstitutionalReportRequest_reportDefinitionVersionId_fkey" FOREIGN KEY ("reportDefinitionVersionId") REFERENCES "InstitutionalReportVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionalReportRequest" ADD CONSTRAINT "InstitutionalReportRequest_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "ReportingSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionalReportRequest" ADD CONSTRAINT "InstitutionalReportRequest_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "District"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionalReportRequest" ADD CONSTRAINT "InstitutionalReportRequest_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportRequestTarget" ADD CONSTRAINT "ReportRequestTarget_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InstitutionalReportRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportRequestTarget" ADD CONSTRAINT "ReportRequestTarget_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportSubmission" ADD CONSTRAINT "ReportSubmission_requestTargetId_fkey" FOREIGN KEY ("requestTargetId") REFERENCES "ReportRequestTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportSubmission" ADD CONSTRAINT "ReportSubmission_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportSubmissionVersion" ADD CONSTRAINT "ReportSubmissionVersion_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "ReportSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportSubmissionVersion" ADD CONSTRAINT "ReportSubmissionVersion_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportReviewAction" ADD CONSTRAINT "ReportReviewAction_requestTargetId_fkey" FOREIGN KEY ("requestTargetId") REFERENCES "ReportRequestTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportReviewAction" ADD CONSTRAINT "ReportReviewAction_submissionVersionId_fkey" FOREIGN KEY ("submissionVersionId") REFERENCES "ReportSubmissionVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportReviewAction" ADD CONSTRAINT "ReportReviewAction_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportApprovalSnapshot" ADD CONSTRAINT "ReportApprovalSnapshot_submissionVersionId_fkey" FOREIGN KEY ("submissionVersionId") REFERENCES "ReportSubmissionVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportApprovalSnapshot" ADD CONSTRAINT "ReportApprovalSnapshot_requestTargetId_fkey" FOREIGN KEY ("requestTargetId") REFERENCES "ReportRequestTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportApprovalSnapshot" ADD CONSTRAINT "ReportApprovalSnapshot_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportApprovalSnapshot" ADD CONSTRAINT "ReportApprovalSnapshot_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
