CREATE TABLE "Country" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Country_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Province" (
  "id" TEXT NOT NULL,
  "countryId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Province_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "District" (
  "id" TEXT NOT NULL,
  "provinceId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "District_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Zone" (
  "id" TEXT NOT NULL,
  "districtId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Zone_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SchoolAdministrativeAssignment" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "districtId" TEXT NOT NULL,
  "zoneId" TEXT,
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "effectiveTo" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "verificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "reason" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SchoolAdministrativeAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdministrativeAuditEvent" (
  "id" TEXT NOT NULL,
  "actorUserId" TEXT,
  "action" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "scopeType" TEXT,
  "scopeId" TEXT,
  "metadata" JSONB,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdministrativeAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Country_code_key" ON "Country"("code");
CREATE UNIQUE INDEX "Province_countryId_code_key" ON "Province"("countryId", "code");
CREATE UNIQUE INDEX "Province_countryId_name_key" ON "Province"("countryId", "name");
CREATE UNIQUE INDEX "District_provinceId_code_key" ON "District"("provinceId", "code");
CREATE UNIQUE INDEX "District_provinceId_name_key" ON "District"("provinceId", "name");
CREATE UNIQUE INDEX "Zone_districtId_code_key" ON "Zone"("districtId", "code");
CREATE UNIQUE INDEX "Zone_districtId_name_key" ON "Zone"("districtId", "name");
CREATE UNIQUE INDEX "SchoolAdministrativeAssignment_active_school_key"
  ON "SchoolAdministrativeAssignment"("schoolId")
  WHERE "status" = 'ACTIVE' AND "effectiveTo" IS NULL;

CREATE INDEX "Country_isActive_idx" ON "Country"("isActive");
CREATE INDEX "Province_countryId_isActive_idx" ON "Province"("countryId", "isActive");
CREATE INDEX "District_provinceId_isActive_idx" ON "District"("provinceId", "isActive");
CREATE INDEX "Zone_districtId_isActive_idx" ON "Zone"("districtId", "isActive");
CREATE INDEX "SchoolAdministrativeAssignment_schoolId_effectiveFrom_effectiveTo_idx" ON "SchoolAdministrativeAssignment"("schoolId", "effectiveFrom", "effectiveTo");
CREATE INDEX "SchoolAdministrativeAssignment_districtId_status_idx" ON "SchoolAdministrativeAssignment"("districtId", "status");
CREATE INDEX "SchoolAdministrativeAssignment_zoneId_status_idx" ON "SchoolAdministrativeAssignment"("zoneId", "status");
CREATE INDEX "SchoolAdministrativeAssignment_verificationStatus_idx" ON "SchoolAdministrativeAssignment"("verificationStatus");
CREATE INDEX "AdministrativeAuditEvent_actorUserId_createdAt_idx" ON "AdministrativeAuditEvent"("actorUserId", "createdAt");
CREATE INDEX "AdministrativeAuditEvent_entityType_entityId_idx" ON "AdministrativeAuditEvent"("entityType", "entityId");
CREATE INDEX "AdministrativeAuditEvent_scopeType_scopeId_createdAt_idx" ON "AdministrativeAuditEvent"("scopeType", "scopeId", "createdAt");
CREATE INDEX "AdministrativeAuditEvent_action_createdAt_idx" ON "AdministrativeAuditEvent"("action", "createdAt");

ALTER TABLE "Province" ADD CONSTRAINT "Province_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "District" ADD CONSTRAINT "District_provinceId_fkey" FOREIGN KEY ("provinceId") REFERENCES "Province"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Zone" ADD CONSTRAINT "Zone_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "District"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SchoolAdministrativeAssignment" ADD CONSTRAINT "SchoolAdministrativeAssignment_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SchoolAdministrativeAssignment" ADD CONSTRAINT "SchoolAdministrativeAssignment_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "District"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SchoolAdministrativeAssignment" ADD CONSTRAINT "SchoolAdministrativeAssignment_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
