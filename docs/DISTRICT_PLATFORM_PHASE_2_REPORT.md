# District Platform Phase 2 Report

## Phase

Configurable office structure and database-backed administrative scope authorization.

## Implemented

- `AdministrativeOrganisation` with configurable national, provincial or district scope.
- `AdministrativeOffice` for PEO, DEBS and other office types.
- `FunctionalDesk` with configurable responsibilities; desks are not employment positions.
- Effective-dated `AdministrativeOfficerAssignment` linked to existing `User` identities.
- Acting assignments and per-assignment permission grants.
- Effective-dated `AdministrativeDelegation` records for delegated permissions.
- `resolveAdministrativeScope()` and `assertCanAccessScope()` in the district platform service.
- Authenticated `/api/v1/administration/scope/me` endpoint for server-backed scope bootstrap.
- Super-admin management endpoints for organisations, offices, desks and officer assignments.
- Cross-district scope denial tests at the service layer.

## Safety Boundaries

- No authority-verified functional desks, officer appointments or permission grants were seeded.
- Zambia geography seeding creates one configurable provincial education administration and PEO office per province, plus one configurable district education administration and DEBS office per district. The current 10/116 hierarchy produces 126 organisations and 126 offices. Functional desks remain unseeded because their official names and responsibilities require authority-provided fixtures.
- No existing school roles or JWT claims were changed.
- Existing school authorization remains separate from administrative scope authorization.
- The new scope resolver checks active effective-dated assignments and delegations against the requested province/district and permission.
- Phase 2 does not yet authorize reporting, data exchange or document endpoints; those domains must call the scope service before they are added.

## Database Migration

- `backend/prisma/migrations/20261213000000_district_office_scope_authorization/migration.sql`
- The migration was applied to the configured production Supabase database through its session pooler. Production migration status reports 91 local migrations and `Database schema is up to date!`.
- Production retains two historical migrations that are not present in this repository checkout: `20260622152703_add_notification_device` and `20260729140619_add_class_id_to_student_and_admission_sequence`. Prisma applied only the pending Phase 2 migration.
- `prisma migrate dev --create-only` could not be used because an older repository migration fails against Prisma's shadow database with `type "DocumentType" does not exist`; the Phase 2 SQL was written explicitly and reviewed before deployment.

## Verification

- `npx prisma validate`: passed.
- `npx prisma generate`: passed.
- Backend `npm run build`: passed; 687 files compiled.
- Production geography and fixture verification: 10 active provinces, 116 active districts, 126 active organisations, 126 active offices, 0 orphan districts, 0 school assignments and 0 administrative audit events.
- Production district organisation and DEBS office codes were normalized to province-qualified values: 116/116 organisations and 116/116 offices qualified, with no duplicate records. This keeps future same-name districts from colliding.
- Idempotent production seed reruns preserve existing records and reactivate fixture records without changing school assignments automatically.
- Focused Jest invocation exceeded the available timeout in this environment and did not produce a test result.

## Not Implemented

- Authority-verified functional desk fixtures, named officer appointments or permission grants.
- Delegation creation/revocation API and approval workflow.
- Scope enforcement on reporting/data exchange/document endpoints, which do not exist yet.
- Province/district officer operational dashboards.
