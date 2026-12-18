-- Add aggregate-target concept for cross-exam weighting
ALTER TABLE "TermAssessmentConfiguration" ADD COLUMN "aggregateExamType" TEXT;
CREATE INDEX "TermAssessmentConfiguration_aggregateExamType_idx" ON "TermAssessmentConfiguration"("aggregateExamType");

-- Backfill: existing cross-exam weighted groups implicitly targeted END_TERM (legacy behavior)
-- We leave NULL for non-cross-exam/single-exam rows; runtime will treat NULL as legacy END_TERM for cross-exam groups.
