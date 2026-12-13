-- District Platform Phase 4: versioned institutional report and workflow registry.
-- Additive only. No official report definitions, schedules or workflow content
-- are seeded; authority-provided definitions must be loaded through the API.

-- CreateEnum
CREATE TYPE "DefinitionVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');

-- CreateEnum
CREATE TYPE "ReportingFrequency" AS ENUM ('ANNUAL', 'TERM', 'MONTHLY', 'ADHOC');

-- CreateTable
CREATE TABLE "InstitutionalReportDefinition" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ownerScopeType" TEXT NOT NULL DEFAULT 'DISTRICT',
    "sourceCatalogueCode" TEXT,
    "departmentCode" TEXT,
    "sensitivity" TEXT NOT NULL DEFAULT 'INTERNAL',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstitutionalReportDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstitutionalReportVersion" (
    "id" TEXT NOT NULL,
    "reportDefinitionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "DefinitionVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "schema" JSONB NOT NULL,
    "fieldMappings" JSONB NOT NULL DEFAULT '{}',
    "validationRules" JSONB NOT NULL DEFAULT '[]',
    "workflowVersionId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstitutionalReportVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportingSchedule" (
    "id" TEXT NOT NULL,
    "reportDefinitionVersionId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "frequency" "ReportingFrequency" NOT NULL,
    "targetLevel" TEXT NOT NULL DEFAULT 'SCHOOL',
    "periodRule" JSONB NOT NULL,
    "dueRule" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportingSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowDefinition" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "scopeType" TEXT NOT NULL DEFAULT 'DISTRICT',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowVersion" (
    "id" TEXT NOT NULL,
    "workflowDefinitionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "DefinitionVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "stages" JSONB NOT NULL,
    "transitions" JSONB NOT NULL DEFAULT '[]',
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InstitutionalReportDefinition_code_key" ON "InstitutionalReportDefinition"("code");

-- CreateIndex
CREATE INDEX "InstitutionalReportDefinition_ownerScopeType_isActive_idx" ON "InstitutionalReportDefinition"("ownerScopeType", "isActive");

-- CreateIndex
CREATE INDEX "InstitutionalReportDefinition_sourceCatalogueCode_idx" ON "InstitutionalReportDefinition"("sourceCatalogueCode");

-- CreateIndex
CREATE INDEX "InstitutionalReportVersion_reportDefinitionId_status_idx" ON "InstitutionalReportVersion"("reportDefinitionId", "status");

-- CreateIndex
CREATE INDEX "InstitutionalReportVersion_workflowVersionId_idx" ON "InstitutionalReportVersion"("workflowVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "InstitutionalReportVersion_reportDefinitionId_version_key" ON "InstitutionalReportVersion"("reportDefinitionId", "version");

-- CreateIndex
CREATE INDEX "ReportingSchedule_reportDefinitionVersionId_isActive_idx" ON "ReportingSchedule"("reportDefinitionVersionId", "isActive");

-- CreateIndex
CREATE INDEX "ReportingSchedule_frequency_isActive_idx" ON "ReportingSchedule"("frequency", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ReportingSchedule_reportDefinitionVersionId_code_key" ON "ReportingSchedule"("reportDefinitionVersionId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowDefinition_code_key" ON "WorkflowDefinition"("code");

-- CreateIndex
CREATE INDEX "WorkflowDefinition_scopeType_isActive_idx" ON "WorkflowDefinition"("scopeType", "isActive");

-- CreateIndex
CREATE INDEX "WorkflowVersion_workflowDefinitionId_status_idx" ON "WorkflowVersion"("workflowDefinitionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowVersion_workflowDefinitionId_version_key" ON "WorkflowVersion"("workflowDefinitionId", "version");

-- AddForeignKey
ALTER TABLE "InstitutionalReportVersion" ADD CONSTRAINT "InstitutionalReportVersion_reportDefinitionId_fkey" FOREIGN KEY ("reportDefinitionId") REFERENCES "InstitutionalReportDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionalReportVersion" ADD CONSTRAINT "InstitutionalReportVersion_workflowVersionId_fkey" FOREIGN KEY ("workflowVersionId") REFERENCES "WorkflowVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionalReportVersion" ADD CONSTRAINT "InstitutionalReportVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportingSchedule" ADD CONSTRAINT "ReportingSchedule_reportDefinitionVersionId_fkey" FOREIGN KEY ("reportDefinitionVersionId") REFERENCES "InstitutionalReportVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowVersion" ADD CONSTRAINT "WorkflowVersion_workflowDefinitionId_fkey" FOREIGN KEY ("workflowDefinitionId") REFERENCES "WorkflowDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowVersion" ADD CONSTRAINT "WorkflowVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
