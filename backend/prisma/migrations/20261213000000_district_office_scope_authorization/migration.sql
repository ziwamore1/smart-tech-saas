CREATE TABLE "AdministrativeOrganisation" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "countryId" TEXT,
  "provinceId" TEXT,
  "districtId" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdministrativeOrganisation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdministrativeOffice" (
  "id" TEXT NOT NULL,
  "organisationId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "officeType" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdministrativeOffice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FunctionalDesk" (
  "id" TEXT NOT NULL,
  "officeId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "responsibility" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FunctionalDesk_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdministrativeOfficerAssignment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "officeId" TEXT NOT NULL,
  "deskId" TEXT,
  "assignmentType" TEXT NOT NULL DEFAULT 'PRIMARY',
  "title" TEXT,
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "effectiveTo" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "assignedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdministrativeOfficerAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdministrativePermissionGrant" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "permission" TEXT NOT NULL,
  "sensitivity" TEXT NOT NULL DEFAULT 'INTERNAL',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdministrativePermissionGrant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdministrativeDelegation" (
  "id" TEXT NOT NULL,
  "grantorUserId" TEXT NOT NULL,
  "granteeUserId" TEXT NOT NULL,
  "officeId" TEXT NOT NULL,
  "assignmentId" TEXT,
  "permission" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "effectiveTo" TIMESTAMP(3) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdministrativeDelegation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AdministrativeOrganisation_code_key" ON "AdministrativeOrganisation"("code");
CREATE UNIQUE INDEX "AdministrativeOffice_organisationId_code_key" ON "AdministrativeOffice"("organisationId", "code");
CREATE UNIQUE INDEX "FunctionalDesk_officeId_code_key" ON "FunctionalDesk"("officeId", "code");
CREATE UNIQUE INDEX "AdministrativePermissionGrant_assignmentId_permission_key" ON "AdministrativePermissionGrant"("assignmentId", "permission");
CREATE INDEX "AdministrativeOrganisation_kind_isActive_idx" ON "AdministrativeOrganisation"("kind", "isActive");
CREATE INDEX "AdministrativeOrganisation_provinceId_isActive_idx" ON "AdministrativeOrganisation"("provinceId", "isActive");
CREATE INDEX "AdministrativeOrganisation_districtId_isActive_idx" ON "AdministrativeOrganisation"("districtId", "isActive");
CREATE INDEX "AdministrativeOffice_officeType_isActive_idx" ON "AdministrativeOffice"("officeType", "isActive");
CREATE INDEX "FunctionalDesk_officeId_isActive_idx" ON "FunctionalDesk"("officeId", "isActive");
CREATE INDEX "AdministrativeOfficerAssignment_userId_isActive_effectiveFrom_effectiveTo_idx" ON "AdministrativeOfficerAssignment"("userId", "isActive", "effectiveFrom", "effectiveTo");
CREATE INDEX "AdministrativeOfficerAssignment_officeId_isActive_effectiveFrom_effectiveTo_idx" ON "AdministrativeOfficerAssignment"("officeId", "isActive", "effectiveFrom", "effectiveTo");
CREATE INDEX "AdministrativeOfficerAssignment_deskId_isActive_idx" ON "AdministrativeOfficerAssignment"("deskId", "isActive");
CREATE INDEX "AdministrativePermissionGrant_permission_sensitivity_idx" ON "AdministrativePermissionGrant"("permission", "sensitivity");
CREATE INDEX "AdministrativeDelegation_granteeUserId_isActive_effectiveFrom_effectiveTo_idx" ON "AdministrativeDelegation"("granteeUserId", "isActive", "effectiveFrom", "effectiveTo");
CREATE INDEX "AdministrativeDelegation_officeId_isActive_idx" ON "AdministrativeDelegation"("officeId", "isActive");

ALTER TABLE "AdministrativeOrganisation" ADD CONSTRAINT "AdministrativeOrganisation_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AdministrativeOrganisation" ADD CONSTRAINT "AdministrativeOrganisation_provinceId_fkey" FOREIGN KEY ("provinceId") REFERENCES "Province"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AdministrativeOrganisation" ADD CONSTRAINT "AdministrativeOrganisation_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "District"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AdministrativeOffice" ADD CONSTRAINT "AdministrativeOffice_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "AdministrativeOrganisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FunctionalDesk" ADD CONSTRAINT "FunctionalDesk_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "AdministrativeOffice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdministrativeOfficerAssignment" ADD CONSTRAINT "AdministrativeOfficerAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdministrativeOfficerAssignment" ADD CONSTRAINT "AdministrativeOfficerAssignment_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "AdministrativeOffice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdministrativeOfficerAssignment" ADD CONSTRAINT "AdministrativeOfficerAssignment_deskId_fkey" FOREIGN KEY ("deskId") REFERENCES "FunctionalDesk"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AdministrativeOfficerAssignment" ADD CONSTRAINT "AdministrativeOfficerAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AdministrativePermissionGrant" ADD CONSTRAINT "AdministrativePermissionGrant_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "AdministrativeOfficerAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdministrativeDelegation" ADD CONSTRAINT "AdministrativeDelegation_grantorUserId_fkey" FOREIGN KEY ("grantorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdministrativeDelegation" ADD CONSTRAINT "AdministrativeDelegation_granteeUserId_fkey" FOREIGN KEY ("granteeUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdministrativeDelegation" ADD CONSTRAINT "AdministrativeDelegation_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "AdministrativeOffice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdministrativeDelegation" ADD CONSTRAINT "AdministrativeDelegation_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "AdministrativeOfficerAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
