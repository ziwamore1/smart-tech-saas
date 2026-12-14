-- District Platform organization-scoped visual identity and dashboard preferences.
-- Additive only; no organization receives a seeded theme.

ALTER TABLE "AdministrativeOrganisation"
ADD COLUMN "branding" JSONB NOT NULL DEFAULT '{}';
