# District Platform Phase 4 Report

## Phase

Generic, versioned institutional report-template, reporting-schedule and workflow-definition registry. No official template, schedule or workflow content is seeded.

## Implemented

- `InstitutionalReportDefinition` and immutable `InstitutionalReportVersion` records.
- `ReportingSchedule` records attached to a published report version.
- `WorkflowDefinition` and immutable `WorkflowVersion` records.
- Report versions may reference a published workflow version.
- `DefinitionVersionStatus` (`DRAFT`, `PUBLISHED`, `RETIRED`) and `ReportingFrequency` (`ANNUAL`, `TERM`, `MONTHLY`, `ADHOC`) enums.
- Monotonic version numbers per report definition and per workflow definition.
- Publishing retires the previously published version and records the publisher and timestamp.
- A report version can only be published when its linked workflow version is already published.
- Schedules can only be attached to a published report version.
- SuperAdmin-only changes; all registry read endpoints require authentication.
- Administrative audit events for definition creation, version creation, publishing and schedule creation.
- Definition codes are normalized to uppercase underscore identifiers.
- Optional source catalogue and department references link templates to Phase 3 catalogue metadata without enforcing official content.

## API

Base path: `/api/v1/administration/templates`

- `GET /reports`
- `GET /reports/:code`
- `POST /reports` (SuperAdmin)
- `POST /reports/:code/versions` (SuperAdmin)
- `PATCH /report-versions/:versionId/publish` (SuperAdmin)
- `GET /reports/:code/schedules`
- `POST /report-versions/:versionId/schedules` (SuperAdmin)
- `GET /workflows`
- `GET /workflows/:code`
- `POST /workflows` (SuperAdmin)
- `POST /workflows/:code/versions` (SuperAdmin)
- `PATCH /workflow-versions/:versionId/publish` (SuperAdmin)

## Safety Boundaries

- Existing `ApprovalWorkflow` and `ApprovalWorkflowConfig` models are not modified or reused.
- Existing report-card templates are separate from institutional report definitions.
- No official district, provincial or national reporting template, reporting calendar or approval authority was invented.
- No report definitions, schedules or workflow definitions were seeded.
- Registry content is metadata only; no school data is copied, mutated or overwritten.
- Publishing is additive version state, not an in-place content edit.

## Database Migration

- `backend/prisma/migrations/20261213160000_district_template_registry/migration.sql`
- The migration is additive and creates:
  - Enums: `DefinitionVersionStatus`, `ReportingFrequency`.
  - Tables: `InstitutionalReportDefinition`, `InstitutionalReportVersion`, `ReportingSchedule`, `WorkflowDefinition`, `WorkflowVersion`.
- Applied locally with `npx prisma migrate deploy`; the local database now has 93 migrations.
- The migration was written explicitly because `prisma migrate diff` against the local database includes unrelated historical schema drift.
- Applied to the configured production Supabase database through the session pooler on 2026-12-13. Production reports 96 applied migrations after Phases 4 and 5, and the recorded checksum matches the repository file (`f60cfe47dce9bfcf8bfe53ab74d7c3b9a6228308dd79011a43519b234ac8ab22`).

## Verification

- `npx prisma validate`: passed.
- `npx prisma generate`: passed.
- Backend `npm run build`: passed; 696 files compiled.
- Targeted `tsc --noEmit` for the service, controller, DTOs and service spec: passed.
- Local migration status: database schema up to date, 93 migrations.
- Local real-database smoke check against the development database:
  - Created a workflow definition and version.
  - Published the workflow version.
  - Created a report definition and version linked to the published workflow.
  - Published the report version.
  - Created a term schedule on the published report version.
  - Verified report/workflow versions, statuses, schedule counts and read/list endpoints.
  - Removed all smoke definitions, versions, schedules and audit events afterward; verified zero smoke records remain.
- Service specification added in `backend/src/district-platform/template-registry.service.spec.ts`.
- Focused Jest execution still cannot complete in this environment: the run exceeded the timeout with a 4 GB heap.

## Not Implemented

- Official reporting templates, schedules, calendars or approval-workflow content.
- District/province report submission, review, approval and return-for-correction workflows.
- Registry administration UI.
- Template preview, export or document rendering.
- Seeding of department reporting responsibilities or approval authorities.
