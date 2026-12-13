# District Platform Phase 3 Report

## Phase

Read-only school data exchange with source-derived, aggregate-only snapshots, provenance, freshness and quality metadata.

## Implemented

- `DataCatalogueEntry` for configurable source catalogue entries.
- `DataMapping` for documented source-to-target field mappings.
- Immutable `DataSnapshot` records linked to the existing `School`, `AcademicYear`, `Term` and `User` models.
- `DataFreshnessRecord` and `DataQualityFinding` metadata for every snapshot.
- Built-in catalogue and adapters for:
  - `SCHOOL_PROFILE`: institutional identity, classification, capacity and active administrative assignment.
  - `ENROLLMENT`: aggregate enrollment counts by status, class and academic year.
  - `ATTENDANCE`: aggregate attendance counts by status, distinct learner coverage and date range.
  - `STAFF_AGGREGATE`: aggregate teacher and HR profile counts by role, gender and employment status.
  - `ACADEMIC_AGGREGATE`: approved computed results aggregated by subject, grade and result-sheet status.
- SHA-256 payload checksums and monotonic snapshot versions per school/category/reporting period.
- Provenance includes adapter version, catalogue version, source modules, filters, active assignment and district.
- Freshness is classified as `FRESH`, `STALE` or `UNKNOWN` using a seven-day source window.
- Quality findings are generated for missing administrative assignments, missing EMIS numbers and empty source datasets.
- `DATA_EXCHANGE_READ` scope enforcement for non-super-admin users using the Phase 2 administrative scope service.
- Super-admin-only catalogue creation, mapping creation and snapshot verification.
- Audit events for catalogue creation, mapping creation, snapshot generation and snapshot review.
- Idempotent data catalogue seed: 5 active catalog entries and 19 mappings.
- Privacy boundary: no learner or staff identities are included in snapshot payloads; attendance and enrollment are aggregate-only, and academic snapshots only use `VERIFIED`, `PUBLISHED` or `LOCKED` computed results.

## API

Base path: `/api/v1/administration/data-exchange`

- `GET /catalogue`
- `GET /catalogue/:code`
- `POST /catalogue` (SuperAdmin)
- `POST /catalogue/:code/mappings` (SuperAdmin)
- `POST /schools/:schoolId/snapshots`
- `GET /schools/:schoolId/snapshots`
- `GET /snapshots/:snapshotId`
- `PATCH /snapshots/:snapshotId/review` (SuperAdmin)

## Safety Boundaries

- Existing school `School`, `Student`, `Teacher`, enrollment, attendance and result records remain canonical and are not copied back or overwritten.
- No official district, provincial or national reporting template was invented; the catalogue describes internal source fields and aggregate outputs.
- No functional desks, officer appointments or district permissions were seeded.
- No frontend data exchange screens or export/download workflow were added.
- Phase 3 does not automatically assign schools to districts; snapshot generation uses the existing active assignment when one exists and records a quality finding when it does not.
- Local verification generated and then removed snapshots; no production snapshots were created.
- Production received the additive migration and data exchange catalogue only; no production school snapshots were generated.

## Database Migration

- `backend/prisma/migrations/20261213120000_district_data_exchange/migration.sql`
- The migration is additive and creates four enums and five tables:
  - `DataCatalogueEntry`
  - `DataMapping`
  - `DataSnapshot`
  - `DataFreshnessRecord`
  - `DataQualityFinding`
- Applied locally with `npx prisma migrate deploy`; local database now has 92 migrations.
- `prisma migrate diff` against the local database included unrelated schema drift, so the Phase 3 migration was written explicitly and limited to Phase 3 objects.
- Applied to production through the Supabase session pooler. Prisma CLI again returned `P1001` over SSL, so the reviewed SQL and its `_prisma_migrations` record were applied transactionally with `pg` using SSL.
- Production migration checksum matches the repository migration file; all five tables and four enums were verified.
- Production data exchange catalogue seeded: 5 active entries, 19 active mappings, 0 snapshots and 0 orphan snapshots.

## Verification

- `npx prisma format`: passed.
- `npx prisma validate`: passed.
- `npx prisma generate`: passed.
- Backend `npm run build`: passed; 692 files compiled.
- Targeted `tsc --noEmit` for the new service, controller, DTOs, catalogue, seed and service spec: passed.
- Local catalogue seed: passed and idempotent on repeat: 5 entries, 19 mappings.
- Production database verification: migration finished with matching checksum, 5 tables, 4 enums, 5 active catalogue entries, 19 active mappings, 0 snapshots and 0 orphan snapshots.
- Local adapter smoke check against the development database:
  - `SCHOOL_PROFILE` generated with quality findings.
  - `ENROLLMENT` generated.
  - `ATTENDANCE` generated with quality findings.
  - `STAFF_AGGREGATE` generated.
  - `ACADEMIC_AGGREGATE` generated with quality findings.
  - Snapshot listing worked.
  - Generated local snapshots and their snapshot audit events were cleaned up afterward.
- Service specification added in `backend/src/district-platform/data-exchange.service.spec.ts`.
- Focused Jest execution could not complete in this environment: the default run timed out and an increased-heap run exhausted memory. The service and controller compile successfully, and the local adapter smoke check exercised the real Prisma schema.

## Not Implemented

- Production application rollout verification and live endpoint smoke testing.
- Data exchange administration UI.
- Snapshot export/download and signed handoff packages.
- Scheduled snapshot generation and freshness recomputation.
- Quality finding resolution workflow.
- District/province aggregate rollups across assigned schools.
- Real district officer permission fixtures and operational dashboards.
