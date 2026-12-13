# District Platform Phase 5 Report

## Phase

District-issued institutional report requests, school target generation, confirmed school submission versions, district return/acceptance review and immutable approval snapshots. No official reporting content is seeded.

## Implemented

- `InstitutionalReportRequest` for a published report version, optional reporting schedule, district, reporting period, deadline and instructions.
- Human-readable request references generated from district code, date and random suffix.
- `ReportRequestTarget` generation from active, verified `SchoolAdministrativeAssignment` records only.
- Optional explicit school targeting and idempotent duplicate-safe target generation.
- `ReportSubmission` and versioned `ReportSubmissionVersion` records.
- Draft save creates the first version, updates an existing draft, or creates a new version after a district return.
- Submission requires an explicit `confirm: true`, validates required schema fields, computes a SHA-256 payload checksum and locks the submitted version.
- Unique submission references include the request reference, school and version.
- District return requires notes; acceptance creates a `ReportReviewAction` and immutable `ReportApprovalSnapshot`.
- Approval snapshots include request, report definition/version, school, submission, reviewer, review timestamp and the submitted payload, with a SHA-256 snapshot checksum.
- District review and management use Phase 2 scope authorization:
  - `REPORT_REQUEST_MANAGE` for request creation and target generation.
  - `REPORT_REQUEST_READ` for district request and target reads.
  - `REPORT_REVIEW` for return and acceptance.
- School draft, read and submission endpoints require active school membership.
- SuperAdmin can manage and review requests; school submission still requires school membership.
- Audit events for request creation, target generation, draft saves, submissions, returns and acceptance.
- Closed/non-open requests reject draft edits, submissions and reviews.

## API

Base path: `/api/v1/administration`

- `POST /report-requests`
- `GET /report-requests`
- `GET /report-requests/:requestId`
- `POST /report-requests/:requestId/targets/generate`
- `GET /report-requests/:requestId/targets`
- `POST /report-requests/:requestId/targets/:targetId/review`
- `GET /schools/:schoolId/report-targets`
- `GET /schools/:schoolId/report-targets/:targetId`
- `PUT /schools/:schoolId/report-targets/:targetId/draft`
- `POST /schools/:schoolId/report-targets/:targetId/submit`

## Safety Boundaries

- Existing `ApprovalWorkflow`, report-card templates, school data, attendance, enrollment and results are not modified.
- Only published and active institutional report versions can be issued.
- Targets are generated only for active schools with active, verified district assignments.
- District officers can only read/manage/review requests in districts permitted by their Phase 2 assignments or delegations.
- School members can only access their own school targets.
- Submitted, returned and accepted versions are not editable; an edit after return creates a new version.
- Accepted submissions produce an immutable approval snapshot, separate from audit metadata.
- No official form, reporting calendar, department responsibility, approval authority or submission template was invented or seeded.
- Attachments and controlled file downloads are not implemented in this phase.

## Database Migration

- `backend/prisma/migrations/20261213180000_district_report_workflow/migration.sql`
- Additive migration creates five enums and six tables:
  - `InstitutionalReportRequest`
  - `ReportRequestTarget`
  - `ReportSubmission`
  - `ReportSubmissionVersion`
  - `ReportReviewAction`
  - `ReportApprovalSnapshot`
- Applied locally with `npx prisma migrate deploy`; local database now has 94 migrations.
- Applied to the configured production Supabase database through the session pooler on 2026-12-13. Production reports 96 applied migrations after Phases 4 and 5, and the recorded checksum matches the repository file (`1a2ffa0eb604681f413af6b32464ac682323dfb8de2bb1cb2a900b6785305056`).

## Production Deployment

- Backend code and migrations were committed as `c63dc00` (`feat: add district reporting templates and workflow`) and pushed to `main`.
- Railway completed the production rollout; `GET https://api.smarttechsaas.com/api/v1/health` returned `200` after the deployment with the database check up.
- The health response remains `degraded` only for existing ministry/blockchain configuration and the pre-existing class ID backfill notice; no new Phase 4/5 failure was reported.

## Verification

- `npx prisma validate`: passed.
- `npx prisma generate`: passed.
- `npx prisma migrate status`: schema up to date, 94 migrations.
- Targeted `tsc --noEmit` for the service, controller, DTOs and service spec: passed.
- Backend `npm run build`: passed; 700 files compiled.
- Local real-database smoke check against the development database:
  - Created a temporary country, province, district, school, user, membership, verified assignment and published report version.
  - Created a request and generated one eligible school target.
  - Saved draft version 1, submitted it and verified the payload checksum and submission reference.
  - Returned the submission with notes.
  - Saved draft version 2, resubmitted and accepted it.
  - Verified two review actions, accepted target/version status, lists and an approval snapshot with checksum.
  - Removed all temporary records and audit events; verified zero smoke records remain.
- Service specification added in `backend/src/district-platform/report-workflow.service.spec.ts`.
- Focused Jest execution remains blocked by the existing environment timeout/memory issue.

## Not Implemented

- Attachments and controlled file downloads.
- Request cancellation/closure administration endpoints.
- Deadline reminders, overdue recomputation and notifications.
- District consolidation across schools.
- Provincial receipt, review and approval.
- Reporting UI, exports and signed submission packages.
- Official reporting content and permission fixtures.
