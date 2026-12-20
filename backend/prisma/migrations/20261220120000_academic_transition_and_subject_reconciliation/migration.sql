-- Additive academic management upgrade:
-- 1. Class progression / graduation metadata
-- 2. Academic year transition batches + permanent promotion/graduation history
-- 3. Student subject assignment provenance, duplicate-safe uniqueness and audit history
-- No existing academic records are deleted.

CREATE TYPE "AcademicTransitionStatus" AS ENUM ('NOT_STARTED', 'PREVIEW_READY', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_EXCEPTIONS', 'FAILED', 'CANCELLED');
CREATE TYPE "AcademicTransitionMode" AS ENUM ('AUTOMATIC', 'MANUAL');
CREATE TYPE "PromotionType" AS ENUM ('AUTOMATIC', 'MANUAL', 'GRADUATION', 'REPETITION', 'CORRECTION');
CREATE TYPE "PromotionOutcome" AS ENUM ('PROMOTED', 'REPEATED', 'GRADUATED', 'EXCLUDED', 'REVIEW');

-- Class progression configuration (nullable/additive)
ALTER TABLE "Class"
  ADD COLUMN "progressionGroup" TEXT,
  ADD COLUMN "nextClassId" TEXT,
  ADD COLUMN "isFinalClass" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Class_schoolId_progressionGroup_idx" ON "Class"("schoolId", "progressionGroup");
CREATE INDEX "Class_nextClassId_idx" ON "Class"("nextClassId");
ALTER TABLE "Class" ADD CONSTRAINT "Class_nextClassId_fkey" FOREIGN KEY ("nextClassId") REFERENCES "Class"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Student promotion flags (default false: no existing student behaviour changes automatically)
ALTER TABLE "Student"
  ADD COLUMN "promotionRequiresReview" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "repeatRequested" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Student_promotionRequiresReview_idx" ON "Student"("promotionRequiresReview");

-- Class subject configuration metadata (additive)
ALTER TABLE "ClassSubject"
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "academicYearId" TEXT;
CREATE INDEX "ClassSubject_schoolId_classId_isActive_idx" ON "ClassSubject"("schoolId", "classId", "isActive");
CREATE INDEX "ClassSubject_academicYearId_idx" ON "ClassSubject"("academicYearId");
ALTER TABLE "ClassSubject" ADD CONSTRAINT "ClassSubject_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Student subject assignment provenance and NULL-safe duplicate protection
ALTER TABLE "StudentSubject"
  ADD COLUMN "academicYearKey" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "isCompulsory" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'LEGACY';
UPDATE "StudentSubject" SET "academicYearKey" = COALESCE("academicYearId", '');

-- Deactivate duplicate rows and move them to a unique legacy key so the
-- non-null academicYearKey uniqueness constraint can be created safely.
-- Rows are preserved (isActive=false), never deleted.
WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "studentId", "subjectId", "classId", "academicYearKey"
      ORDER BY "isActive" DESC, "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "StudentSubject"
)
UPDATE "StudentSubject" s
SET
  "isActive" = false,
  "academicYearKey" = 'legacy-duplicate:' || s."id",
  "updatedAt" = CURRENT_TIMESTAMP
FROM ranked r
WHERE s."id" = r."id" AND r.rn > 1;

DROP INDEX IF EXISTS "StudentSubject_studentId_subjectId_classId_academicYearId_key";
CREATE UNIQUE INDEX "StudentSubject_studentId_subjectId_classId_academicYearKey_key"
  ON "StudentSubject"("studentId", "subjectId", "classId", "academicYearKey");
CREATE INDEX "StudentSubject_schoolId_classId_academicYearId_isActive_idx"
  ON "StudentSubject"("schoolId", "classId", "academicYearId", "isActive");

-- Subject assignment audit history
CREATE TABLE "StudentSubjectHistory" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "classId" TEXT,
  "academicYearId" TEXT,
  "previousState" TEXT,
  "newState" TEXT NOT NULL,
  "changeType" TEXT NOT NULL,
  "source" TEXT,
  "reason" TEXT,
  "changedById" TEXT,
  "changedByEmail" TEXT,
  "bulkOperationId" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentSubjectHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StudentSubjectHistory_studentId_createdAt_idx" ON "StudentSubjectHistory"("studentId", "createdAt");
CREATE INDEX "StudentSubjectHistory_schoolId_createdAt_idx" ON "StudentSubjectHistory"("schoolId", "createdAt");
CREATE INDEX "StudentSubjectHistory_bulkOperationId_idx" ON "StudentSubjectHistory"("bulkOperationId");
CREATE INDEX "StudentSubjectHistory_subjectId_idx" ON "StudentSubjectHistory"("subjectId");
CREATE INDEX "StudentSubjectHistory_classId_idx" ON "StudentSubjectHistory"("classId");
CREATE INDEX "StudentSubjectHistory_academicYearId_idx" ON "StudentSubjectHistory"("academicYearId");
ALTER TABLE "StudentSubjectHistory" ADD CONSTRAINT "StudentSubjectHistory_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentSubjectHistory" ADD CONSTRAINT "StudentSubjectHistory_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentSubjectHistory" ADD CONSTRAINT "StudentSubjectHistory_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentSubjectHistory" ADD CONSTRAINT "StudentSubjectHistory_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudentSubjectHistory" ADD CONSTRAINT "StudentSubjectHistory_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudentSubjectHistory" ADD CONSTRAINT "StudentSubjectHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Academic year transition batches
CREATE TABLE "AcademicYearTransition" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "fromAcademicYearId" TEXT NOT NULL,
  "toAcademicYearId" TEXT NOT NULL,
  "mode" "AcademicTransitionMode" NOT NULL DEFAULT 'AUTOMATIC',
  "status" "AcademicTransitionStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "initiatedById" TEXT,
  "initiatedByEmail" TEXT,
  "options" JSONB,
  "preview" JSONB,
  "report" JSONB,
  "errors" JSONB,
  "totalStudents" INTEGER NOT NULL DEFAULT 0,
  "eligibleCount" INTEGER NOT NULL DEFAULT 0,
  "promotedCount" INTEGER NOT NULL DEFAULT 0,
  "repeatedCount" INTEGER NOT NULL DEFAULT 0,
  "graduatedCount" INTEGER NOT NULL DEFAULT 0,
  "excludedCount" INTEGER NOT NULL DEFAULT 0,
  "reviewCount" INTEGER NOT NULL DEFAULT 0,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "processedCount" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AcademicYearTransition_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AcademicYearTransition_schoolId_fromAcademicYearId_toAcademicYearId_idx"
  ON "AcademicYearTransition"("schoolId", "fromAcademicYearId", "toAcademicYearId");
CREATE INDEX "AcademicYearTransition_schoolId_status_idx" ON "AcademicYearTransition"("schoolId", "status");
CREATE INDEX "AcademicYearTransition_toAcademicYearId_idx" ON "AcademicYearTransition"("toAcademicYearId");
CREATE INDEX "AcademicYearTransition_initiatedById_idx" ON "AcademicYearTransition"("initiatedById");
ALTER TABLE "AcademicYearTransition" ADD CONSTRAINT "AcademicYearTransition_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AcademicYearTransition" ADD CONSTRAINT "AcademicYearTransition_fromAcademicYearId_fkey" FOREIGN KEY ("fromAcademicYearId") REFERENCES "AcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AcademicYearTransition" ADD CONSTRAINT "AcademicYearTransition_toAcademicYearId_fkey" FOREIGN KEY ("toAcademicYearId") REFERENCES "AcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AcademicYearTransition" ADD CONSTRAINT "AcademicYearTransition_initiatedById_fkey" FOREIGN KEY ("initiatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Permanent per-student promotion / graduation history
CREATE TABLE "StudentPromotion" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "studentName" TEXT,
  "fromAcademicYearId" TEXT NOT NULL,
  "toAcademicYearId" TEXT NOT NULL,
  "fromClassId" TEXT,
  "fromClassName" TEXT,
  "toClassId" TEXT,
  "toClassName" TEXT,
  "fromStatus" "StudentStatus" NOT NULL,
  "toStatus" "StudentStatus" NOT NULL,
  "outcome" "PromotionOutcome" NOT NULL,
  "promotionType" "PromotionType" NOT NULL,
  "reason" TEXT,
  "notes" TEXT,
  "effectiveDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "graduationDate" TIMESTAMP(3),
  "curriculumPathway" TEXT,
  "processedById" TEXT,
  "processedByEmail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentPromotion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StudentPromotion_batchId_studentId_key" ON "StudentPromotion"("batchId", "studentId");
CREATE INDEX "StudentPromotion_studentId_createdAt_idx" ON "StudentPromotion"("studentId", "createdAt");
CREATE INDEX "StudentPromotion_schoolId_toAcademicYearId_outcome_idx" ON "StudentPromotion"("schoolId", "toAcademicYearId", "outcome");
CREATE INDEX "StudentPromotion_batchId_idx" ON "StudentPromotion"("batchId");
CREATE INDEX "StudentPromotion_fromClassId_idx" ON "StudentPromotion"("fromClassId");
CREATE INDEX "StudentPromotion_toClassId_idx" ON "StudentPromotion"("toClassId");
CREATE INDEX "StudentPromotion_processedById_idx" ON "StudentPromotion"("processedById");
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "AcademicYearTransition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_fromAcademicYearId_fkey" FOREIGN KEY ("fromAcademicYearId") REFERENCES "AcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_toAcademicYearId_fkey" FOREIGN KEY ("toAcademicYearId") REFERENCES "AcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_fromClassId_fkey" FOREIGN KEY ("fromClassId") REFERENCES "Class"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_toClassId_fkey" FOREIGN KEY ("toClassId") REFERENCES "Class"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_processedById_fkey" FOREIGN KEY ("processedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
