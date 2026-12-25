-- Student ID Card Hub
CREATE TYPE "IdCardOrientation" AS ENUM ('PORTRAIT', 'LANDSCAPE');
CREATE TYPE "IdCardTemplateStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');
CREATE TYPE "IdCardPrintFormat" AS ENUM ('PNG', 'PDF_SINGLE', 'PDF_BULK');

CREATE TABLE "IdCardTemplate" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "orientation" "IdCardOrientation" NOT NULL DEFAULT 'LANDSCAPE',
  "widthMm" DOUBLE PRECISION NOT NULL DEFAULT 85.6,
  "heightMm" DOUBLE PRECISION NOT NULL DEFAULT 53.98,
  "status" "IdCardTemplateStatus" NOT NULL DEFAULT 'DRAFT',
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "thumbnailUrl" TEXT,
  "designJson" JSONB NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IdCardTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IdCardTemplateVersion" (
  "id" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "designJson" JSONB NOT NULL,
  "note" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IdCardTemplateVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IdCardPrintLog" (
  "id" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "printedById" TEXT,
  "format" "IdCardPrintFormat" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IdCardPrintLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IdCardTemplateVersion_templateId_version_key" ON "IdCardTemplateVersion"("templateId", "version");
CREATE INDEX "IdCardTemplate_schoolId_status_idx" ON "IdCardTemplate"("schoolId", "status");
CREATE INDEX "IdCardTemplate_schoolId_isDefault_idx" ON "IdCardTemplate"("schoolId", "isDefault");
CREATE INDEX "IdCardTemplateVersion_templateId_createdAt_idx" ON "IdCardTemplateVersion"("templateId", "createdAt");
CREATE INDEX "IdCardPrintLog_studentId_createdAt_idx" ON "IdCardPrintLog"("studentId", "createdAt");
CREATE INDEX "IdCardPrintLog_templateId_createdAt_idx" ON "IdCardPrintLog"("templateId", "createdAt");

ALTER TABLE "IdCardTemplate" ADD CONSTRAINT "IdCardTemplate_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IdCardTemplate" ADD CONSTRAINT "IdCardTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "IdCardTemplateVersion" ADD CONSTRAINT "IdCardTemplateVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "IdCardTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IdCardTemplateVersion" ADD CONSTRAINT "IdCardTemplateVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "IdCardPrintLog" ADD CONSTRAINT "IdCardPrintLog_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "IdCardTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IdCardPrintLog" ADD CONSTRAINT "IdCardPrintLog_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IdCardPrintLog" ADD CONSTRAINT "IdCardPrintLog_printedById_fkey" FOREIGN KEY ("printedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
