-- ID card exam number, Ministry header setting and starter template version
ALTER TABLE "Student" ADD COLUMN "examNumber" TEXT;
ALTER TABLE "School" ADD COLUMN "showMinistryHeader" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "IdCardTemplate" ADD COLUMN "starterVersion" INTEGER;
