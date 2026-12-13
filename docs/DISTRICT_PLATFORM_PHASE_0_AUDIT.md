# District and Provincial Education Administration Platform

## Phase 0 System Audit

**Audit date:** 2026-12-12
**Repository:** `C:\Smart_Tech SaaS System`
**Scope:** Existing Smart Tech SaaS web backend, web portal, mobile client, PostgreSQL/Prisma schema, migrations, integration infrastructure and tests.

## Executive Finding

The existing system is a school-management SaaS platform, not yet a district/provincial administration platform. It has useful building blocks for the extension, but its authorization and persistence model is primarily school-scoped. The District Platform must therefore be implemented as an additive domain with an explicit administrative-scope layer. It must not treat `School.province` and `School.district` strings, school role names, or frontend navigation as authoritative access control.

No District Platform application code or database migration is introduced by this audit.

## 1. Existing Architecture

| Area | Finding | Evidence | Reuse assessment |
|---|---|---|---|
| Backend | NestJS modular monolith, global `/api/v1` prefix, Prisma service | `backend/src/app.module.ts`, `backend/src/main.ts` | Reuse module boundaries; add a separated `district-platform` domain module |
| Database | PostgreSQL through Prisma; very large schema with timestamped SQL migrations | `backend/prisma/schema.prisma`, `backend/prisma/migrations` | Additive migrations only; no reset/push in production |
| Web frontend | Next.js workspace with `apps/app-portal` as the active portal and shared packages | `frontend/package.json`, `frontend/apps/app-portal` | Add role-aware administration routes without replacing school routes |
| Mobile | React Native client with school, director, staff and reporting screens | `SmartTechApp/src` | Reuse API conventions later; not a Phase 1 dependency |
| Auth | JWT bearer tokens; `User` and legacy `SystemUser`; payload carries school and role arrays | `backend/src/auth/guards/jwt-auth.guard.ts`, `backend/src/auth/auth.service.ts` | Reuse authentication initially, but extend claims/session resolution carefully |
| Role checks | `@Roles()` and `RolesGuard`; role names are normalized and super-admin bypasses role checks | `backend/src/auth/guards/roles.guard.ts` | Reuse only for coarse route access; add service-level scope and permission checks |
| Permissions | School membership overrides and role-derived defaults | `backend/src/common/access/class-access.service.ts`, `permission-registry.ts` | Existing school permissions remain; new administrative permissions need scope-aware enforcement |
| Queues | BullMQ/Redis plus PostgreSQL queue tables and report queue services | `backend/src/app.module.ts`, `backend/src/queues`, `report-queue` | Reuse for sync, notifications, consolidation and exports |
| Files | Cloudinary with local fallback, MIME/extension/size validation | `backend/src/cloudinary/cloudinary.service.ts` | Reuse storage adapter, add records and authorization around downloads |
| Reports | Report cards, analytics reports, dynamic report templates and generated reports | `report-engine`, `report-template-builder`, `GeneratedReport` | Reuse renderer/export primitives; do not reuse report-card models as institutional submissions |
| Notifications | In-app, email, SMS/WhatsApp providers and delivery logs | `notification`, `system-communications`, queue models | Reuse asynchronously with idempotency keys |
| Audit | School `AuditLog`, staff `StaffAuditLog`, document/stamp audit models | `schema.prisma`, `stamp-engine` | Reuse patterns; add platform-wide administrative audit events with actor/scope/object metadata |
| Tests | Unit tests are widespread; one e2e entry point; no District Platform test suite | `backend/src/**/*.spec.ts`, `backend/test` | Add domain and authorization tests before pilot |

## 2. Reusable Data and Services

### Existing school records

`School` is the canonical existing institution identity and already includes registration number, EMIS number, school type, province, district, zone, status, headteacher contact and profile fields. It relates to academic years, terms, students, teachers, attendance, enrollment, results, exams, timetables, infrastructure-adjacent fields, staff HR records and communications.

The District Platform should reference `School.id`; it should not create a second school identity. A registry/assignment domain may add administrative metadata and history around the existing identity.

### Existing operational data available for exchange

| Reporting category | Existing source | Initial exchange policy |
|---|---|---|
| School profile and registration | `School`, `InstitutionType`, settings | Automatic read plus school confirmation for disputed fields |
| Learner population | `Student`, `Enrollment`, `Class`, `LevelType` | Aggregate-only by default; period snapshot |
| Attendance | `Attendance` and related services | Aggregate-only; freshness and coverage checks required |
| Teachers and assignments | `Teacher`, `User`, `TeachingAssignment`, `StaffHrProfile` | HR-sensitive; only mapped fields and authorized roles |
| Academic performance | `Result`, computed results, exams, analytics services | Approved/verified aggregates only for official returns |
| Academic calendar | `AcademicYear`, `Term`, business calendar | Reuse as reporting-period source where appropriate |
| Staff returns | `StaffReturnTemplate`, columns, submissions, HR registry | Reuse as a migration source, not as the final district workflow model |
| Reports | `ReportTemplate`, `GeneratedReport`, renderer and Cloudinary | Reuse rendering/storage primitives; add report snapshots and provenance |
| Communication | `Notification`, `NotificationLog`, provider services | Reuse delivery services; reporting actions must not block on providers |
| Documents | Cloudinary, media, stamps/signatures | Reuse storage and authenticity services; add administrative document ACLs |

### Existing configurable return capability

The staff returns subsystem already has dynamic columns, template versions/status, snapshots, institutional lookup values and Zambia geography seed data. It is useful prior art for field mappings and spreadsheet export. It is not sufficient for the requested platform because it is school-oriented, lacks province/district office ownership, and does not provide the required immutable school/district/provincial submission version chain.

## 3. Required New Capabilities

The following are not present as a complete domain and must be introduced incrementally:

1. Authoritative Country/Province/District/Zone registry with effective-dated history.
2. School administrative assignments referencing existing `School` records.
3. Province, district, office, department and functional-desk entities.
4. Officer assignments, acting appointments and delegations with history.
5. Scope-aware permissions and sensitivity policies enforced in backend services.
6. Data catalogue, source mappings, freshness records, quality findings and immutable snapshots.
7. Versioned report definitions/templates, reporting schedules and configurable workflows.
8. Request/target/submission/review/approval/consolidation entities for school-to-district-to-province flows.
9. Inspection visits, findings, corrective actions and follow-ups.
10. Administrative document/correspondence registry and retention controls.
11. Provenance-aware dashboards and asynchronous exports.

The conceptual model names in the directive are a useful starting vocabulary, not a reason to add every model at once. Each new model must be justified against the existing schema and introduced only when its phase requires it.

## 4. Security Assessment

### Existing strengths

- JWT authentication, rate/security middleware, validation pipe, CORS and Helmet-related setup exist.
- School-scoped services commonly include `schoolId` in queries and validate related objects.
- School membership, role assignments and permission overrides exist.
- Document authenticity has stronger hash, serial, verification and audit patterns.
- Security-sensitive services have dedicated audit models.

### Material risks and blockers

- JWT context has only one `schoolId`; it has no province, district, desk, data-sensitivity or purpose scope.
- `RolesGuard` is a role-name guard and allows `isSuperAdmin` to bypass all role requirements. It is not sufficient for provincial/district object authorization.
- Some existing controllers accept query/body IDs and delegate scope validation to services inconsistently. This pattern is unsafe for new administrative APIs.
- The static Express auth middleware duplicates JWT parsing from `JwtAuthGuard`, increasing drift risk.
- Existing school geography is stored as free-text fields. It cannot prove a valid hierarchy or preserve historical assignments.
- Some existing HR routes use broad roles and path IDs; their scope behavior must be reviewed before exposing HR data through the new platform.
- Static `/uploads/` assets and storage fallbacks require explicit administrative document access controls; signed/controlled downloads are required for sensitive records.
- Frontend `localStorage` JWT handling and identity switching are existing behavior. New authorization must never rely on client state or hidden navigation.

### Required security design

All new service methods must resolve the actor's effective scope from database assignments, then constrain every query by that scope and sensitivity policy. IDs supplied by clients are selectors, not authority. Exports, attachments, report snapshots, approvals and sensitive reads must use the same authorization service and emit audit events.

## 5. Performance and Operational Assessment

Reusable infrastructure is present for BullMQ/Redis, PostgreSQL queue tables, scheduled work, Cloudinary and report rendering. The main risks are large cross-school aggregations, synchronous PDF/XLSX generation, N+1 school-source reads and repeated full scans.

Required controls:

- Use paginated, indexed queries and effective-dated assignment indexes.
- Build approved reporting snapshots and incremental data extraction instead of querying live learner rows for every dashboard.
- Queue bulk synchronization, consolidation, exports, reminders and notifications.
- Make jobs idempotent with retry state, failure records and operator retry controls.
- Keep school operations independent from district jobs and cap concurrency against the existing database pool.
- Measure pilot workloads across multiple districts before national rollout.

## 6. Safe Database Strategy

1. Do not run `prisma db push`, reset, truncate or destructive migration commands against shared/production databases.
2. Before each migration, inspect the deployed migration history and database backup status.
3. Add new nullable/reference tables first; do not alter existing school meaning in place.
4. Backfill geography through an explicit reviewable mapping process. Do not silently convert free-text province/district values.
5. Add foreign keys and uniqueness constraints after duplicate and orphan checks are complete.
6. Preserve old report and staff-return records; link them to new snapshots only where identity and period can be proven.
7. Use expand/migrate/contract only for later cleanup, and defer removing legacy fields until production evidence supports it.
8. Generate Prisma client and run schema/migration validation in CI; deploy migrations separately from application rollout.

## 7. Phased Implementation Plan

### Phase 0: Audit and contracts

This document. Also freeze the API/security contracts, agree source ownership, identify pilot data owners and obtain official geography/template inputs.

### Phase 1: Geography and registry

Add country/province/district/zone reference entities, effective-dated school assignments, verification status and migration tooling. Build read-only registry views first. No district reporting yet.

### Phase 2: Office structure and scope authorization

Add organizations/offices/departments/desks, assignments and delegations. Implement a reusable `AdministrativeScopeService` and policy checks. Add cross-district/province denial tests before operational data access.

### Phase 3: School Data Exchange

Add a source catalogue and mapping registry. Implement read-only adapters for school profile, enrollment, attendance, staff aggregates and approved academic aggregates. Persist snapshots, freshness and provenance.

### Phase 4: Template registry and workflow definitions

Add versioned institutional report definitions, field mappings, schedules, validation rules and configurable workflow versions. Keep report-card templates separate from institutional templates.

### Phase 5: Requests and submissions

Implement target generation, school drafts, confirmation, submission references, district review/return/acceptance, immutable versions and approval snapshots. Attachments must use controlled access.

### Phase 6: DEBS workspaces

Deliver standards, planning, HR, infrastructure, resources, education desks, finance, procurement and registry as data-driven desks. A desk is configurable; it is not an employment position.

### Phase 7: Provincial administration

Receive district-approved submissions, review/return/approve, consolidate by province, show missing/outlier status and forward only authorized reports.

### Phase 8: Inspection and corrective action

Add configurable inspection types/checklists, visits, evidence, findings and follow-up closure.

### Phase 9: Documents and correspondence

Add reference numbers, routing, retention, correspondence, controlled downloads and links between source submission, evidence, snapshot, approval and final report.

### Phase 10: Analytics and automation

Add provenance/verification-aware dashboards, scheduled reminders, cached aggregates, asynchronous exports and compliance analytics.

### Phase 11: Production readiness and pilot

Run security, load, regression, backup/recovery, data-integrity and user-acceptance testing with one province and two or three districts before wider rollout.

## 8. Initial API Boundary

New endpoints should be grouped under a distinct namespace such as `/api/v1/administration`, with subdomains for `geography`, `registry`, `offices`, `data-exchange`, `report-definitions`, `requests`, `submissions`, `consolidations`, `inspections`, `documents` and `audit`.

Controllers should remain thin. Services must derive actor scope from the authenticated user and database assignments. No frontend endpoint may expose Prisma-shaped unrestricted queries.

## 9. Required Acceptance Gates Before Coding Each Phase

- Approved data owner and source mapping.
- Migration reviewed as additive and reversible.
- Backend authorization tests for same-scope, cross-scope and sensitive cases.
- Audit event specification.
- Pagination/index plan.
- Error and validation contract.
- Regression test selection for existing school modules.
- Rollback and operational monitoring plan.

## 10. Open Decisions Requiring Official Input

1. Authoritative province/district/zone list and boundary-change process.
2. Official school registry/EMIS identity matching and duplicate resolution rules.
3. Which fields are automatically authoritative versus school-confirmed.
4. Department and desk responsibilities by province/district.
5. Official reporting templates, schedules, retention periods and approval authorities.
6. National-level recipients and permitted aggregate/sensitive data access.
7. Pilot province, districts, schools and designated users.

## Conclusion

The safest implementation is a separated, additive administrative domain that references existing school data through controlled adapters and produces immutable, provenance-linked reporting snapshots. The current system provides meaningful reusable infrastructure, but its school-scoped RBAC and free-text geography are not sufficient for the requested national platform. Phase 1 should begin only after the official geography and identity reconciliation inputs are available.

## 11. Detailed Model Inventory

The following inventory is based on the current `backend/prisma/schema.prisma`, not on the conceptual model list in the requirements.

| Existing model/group | Current role | District Platform decision |
|---|---|---|
| `School`, `InstitutionType`, `InstitutionSetting` | Existing institution identity, school profile and configurable institution behavior | Reuse `School.id`; add registry/assignment references rather than a duplicate school table |
| `User`, `SystemUser` | School users and separate system/super-admin identity | Reuse `User` for officers where feasible; retain `SystemUser` behavior until an explicit identity consolidation project |
| `Role`, `UserRole`, `PlatformRoleAssignment` | Existing coarse role assignments | Retain for compatibility; do not encode province/district scope in role names |
| `SchoolUser`, `SchoolRoleAssignment`, `UserPermissionOverride` | School membership, role assignments and overrides | Retain for school-side access; new administrative scope assignments must be separate and explicit |
| `Student`, `Enrollment`, `Class`, `LevelType` | Learner and class structure | Reuse through read-only data adapters and aggregate snapshots |
| `Teacher`, `TeachingAssignment`, `Department`, `DepartmentAssignment`, `StaffPosition` | School teaching/staff organization | Reuse for school-source data; do not use school `Department` for DEBS/PEO desks |
| `StaffHrProfile`, `StaffEmploymentRecord`, `StaffTransfer`, `StaffQualification`, `StaffReturn*` | Existing sensitive HR data and dynamic staff returns | Reuse only through purpose-specific HR adapters; add province/district reporting workflow around them |
| `AcademicYear`, `Term`, `Attendance` | School academic periods and attendance | Reuse as source and period references where valid; snapshot for official reporting |
| `Result`, `ComputedResult`, `ResultSheet`, `ResultPublication`, exam models | Academic results, verification, publication and audit trails | Reuse verified/approved aggregates; never expose raw learner records by default |
| `Timetable`, `TimetableSlot`, `TimetableVersion` | School timetable | Reuse as optional source; no district timetable model unless an official return requires one |
| `Library`, `TemplateAsset`, `Media`, homework attachments | Existing resource/media-adjacent records | Partial source only; not a complete textbook/resource inventory |
| `FeePayment`, `Payment`, subscription/financial models, `FinancialDocument*` | School fees, SaaS subscriptions and financial documents | School finance is partial and SaaS finance is not school grant accounting; provide secure new returns rather than treating them as equivalent |
| `Communication*`, `Notification*`, queue tables | Messaging, delivery and in-app notification infrastructure | Reuse providers and delivery tracking; add platform notification intent/deduplication metadata if needed |
| `ReportTemplate`, `TemplateComponent`, `GeneratedReport`, report engine | School report-card/template generation | Reuse rendering/export pipeline; institutional report definitions and submissions remain separate |
| `ApprovalWorkflow`, `ApprovalStep`, `ApprovalRequest`, `ApprovalWorkflowConfig` | School document approvals and stamp/signature workflows | Reuse primitives only if scope and immutable version semantics are extended safely; do not overload document workflow for submissions without a design review |
| `AuditLog`, `StaffAuditLog`, `DocumentAuditLog`, `ApprovalAuditLog` | Existing narrower audit trails | Reuse conventions; add an administrative audit event model with actor, scope, action, object, sensitivity and request metadata |

### Models not found as required authoritative sources

No authoritative province/district/zone relational hierarchy, effective-dated school administrative assignment, DEBS/PEO office, functional desk, district officer assignment, institutional report request, report consolidation, inspection visit, corrective action or official correspondence registry was found in the main Prisma schema. Existing string fields and school-local models do not satisfy those requirements.

## 12. School Data-Source Classification

| Category | Actual source(s) inspected | Classification | Confirmation/restriction |
|---|---|---|---|
| School profile/identity | `School`, `InstitutionType`, `SchoolSetting` | Available and reusable, but geography is currently free text | Registry verification and school confirmation required for ambiguous legacy values |
| EMIS/official code | `School.emisNumber`, `registrationNumber` | Partially available | Official identity matching and duplicate resolution required |
| Enrolment/population | `Student`, `Enrollment`, `Class`, `LevelType` | Available for Smart Tech schools | Use period-bound aggregates; no default individual learner export |
| Gender/demographics | `Student` fields and enrollment relationships | Partially available | Confirm field completeness and minimize sensitive detail |
| Attendance | `Attendance`, `attendance` module | Available for captured attendance only | Mark missing/stale coverage; do not present incomplete capture as official total |
| Teacher population/distribution | `Teacher`, `User`, `TeachingAssignment`, `StaffHrProfile` | Partially available | HR fields are restricted; reconcile staff identity and assignment dates |
| Qualifications/HR movements | `StaffHrProfile`, `StaffQualification`, `StaffTransfer`, employment records | Available for profiles captured in the premium HR module | Special HR permission, provenance and field-level minimization required |
| Academic performance | `Result`, `ComputedResult`, `ResultSheet`, `ResultPublication`, exam services | Available but status-dependent | Only verified/published/approved aggregates enter official snapshots |
| Academic year/term | `AcademicYear`, `Term`, business calendar | Available for Smart Tech schools | Institutional reporting calendars may differ and need explicit schedule records |
| Timetable | `Timetable`, `TimetableSlot`, timetable services | Partially available | Optional source; freshness and school configuration vary |
| Teaching/learning resources | `Library`, `TemplateAsset`, media/attachments | Partially available | No complete textbook/material stock ledger found |
| Infrastructure/buildings | No authoritative infrastructure inventory model found | Not currently available | Secure school forms and evidence attachments are required |
| School health/nutrition/safety | No complete authoritative domain model found | Not currently available or highly restricted | Build purpose-specific forms; never infer sensitive records from generic dashboards |
| Finance/grants/accountability | School fee/payment models and separate SaaS financial-document models | Partially available but not equivalent | Do not map SaaS billing or school fees to DEBS grant expenditure; use dedicated returns |
| Correspondence/registry | No complete official correspondence registry found | Not currently available | New records/document domain required |
| Notifications | `Notification`, `NotificationLog`, communication and queue modules | Available as delivery infrastructure | New report events, dedupe keys and scope checks required |
| Attachments/documents | `Media`, Cloudinary service, document stamp/signature models | Available as storage/authenticity primitives | New document record, retention and authorization layer required |

## 13. Tenancy and Scope Architecture

The current tenant boundary is `User.schoolId` plus `SchoolUser.schoolId`, and most school-owned records carry a `schoolId` foreign key. `User` can also have a nullable school association, while `SystemUser` represents the separate super-admin path. There is no general organization tree that can safely represent a district office and its schools.

The recommended additive boundary is:

```text
Country
  -> Province
    -> District
      -> Zone (optional)
        -> SchoolAdministrativeAssignment -> existing School

AdministrativeOrganisation
  -> Office (PEO or DEBS)
    -> FunctionalDesk
      -> OfficerAssignment / Delegation
```

An officer may have multiple time-bounded assignments, but each action resolves one effective scope. A request should carry its owning organization and target school/district identifiers; services must verify that the actor's active assignment authorizes those identifiers. Historical reports retain the assignment/scope snapshot used at approval time.

This preserves existing school tenancy while allowing a user to be a school user, district officer or provincial officer through separate assignments. It avoids putting mutable province/district claims into JWTs as the sole source of truth.

## 14. Proposed New Database Models

Only the following model groups are justified after the current-schema review. Exact names and fields should be finalized during each phase's migration design.

| New model group | Why existing models cannot serve it | Minimum relationship/index requirements |
|---|---|---|
| `Country`, `Province`, `District`, `Zone` | Existing geography is strings and lookup seed JSON; it has no foreign-key hierarchy or effective dates | Unique stable codes; parent foreign keys; active/status indexes; no duplicate names under same parent |
| `SchoolAdministrativeAssignment` | `School.province/district/zone` cannot preserve history or enforce one active assignment | FK to `School` and geography; effective date range; index `[schoolId, effectiveFrom, effectiveTo]`; one active assignment policy enforced transactionally |
| `AdministrativeOrganisation`, `Office`, `FunctionalDesk` | School-local `Department` cannot model PEO/DEBS offices or configurable desks | FKs to scope/office; unique code per parent; active indexes |
| `OfficerAssignment`, `DelegationRecord`, reporting relationship | `SchoolRoleAssignment` is school-only and cannot represent acting/delegated office authority | FK to `User`, desk/office, optional scope; effective dates; indexes by user, scope, active status |
| `AdministrativePermission`, `ScopeAssignment`, `DataAccessPolicy` | Existing permission overrides are tied to `SchoolUser` and have no sensitivity/purpose scope | Unique actor/role + permission + scope; indexes for actor/scope/permission; deny-by-default for sensitive categories |
| `DataCatalogueEntry`, `DataMapping`, `DataFreshnessRecord`, `DataQualityFinding`, `DataSnapshot` | Existing source modules contain operational data but not reusable source provenance or reporting snapshots | Source reference, school, period, extraction time, status, version/hash; indexes by school/period/category/status |
| `InstitutionalReportDefinition`, `ReportTemplateVersion`, `ReportingSchedule` | `ReportTemplate` is designed for school documents/report cards and is school-scoped/visual | Definition/version uniqueness; target level, department, schedule, published status; immutable published versions |
| `ReportRequest`, `ReportRequestTarget`, `ReportSubmission`, `ReportSubmissionVersion` | `StaffReturnSubmission` is a school HR-return implementation without generalized targets/reviews/version chain | Unique request/template/period; target school uniqueness; version number; indexes by scope/status/deadline/period |
| `ReportReview`, `ReportApproval`, `ReportConsolidation`, `ReportExport` | Existing approval models are document/school-oriented and lack multi-level consolidation and approved source snapshots | FKs to submission/version and actor; immutable approved snapshot references; indexes by status, owner scope, period |
| `WorkflowDefinition`, `WorkflowVersion`, `WorkflowInstance`, stage/action records | Existing approval workflow is tied to school document IDs and role-based steps | Published-version uniqueness; instance state indexes; transition audit and idempotency key |
| `InspectionType`, `InspectionSchedule`, `InspectionVisit`, `InspectionFinding`, `CorrectiveAction` | No inspection/monitoring domain was found | School/officer/period FKs; due/status indexes; evidence references without embedding files |
| `OfficialDocument`, `DocumentVersion`, `CorrespondenceRecord`, access/retention records | `Media` stores upload metadata and stamp models prove authenticity, but neither provides records routing/retention ACLs | Owning scope, classification, retention, version, reference number, access audit; controlled download references |
| `AdministrativeAuditEvent` | Existing audit tables are tied to school, staff submissions or document authenticity | Actor, scope snapshot, action, entity, sensitivity, before/after metadata, request ID, IP/user agent; indexes by actor/scope/entity/time |

Do not add duplicate `School`, `User`, `Student`, `Teacher`, `AcademicYear` or `Term` models.

## 15. Proposed API Boundaries

Existing school endpoints remain under their current route groups (`/school`, `/student`, `/teacher`, `/attendance`, `/results`, `/analytics`, `/report-engine`, `/communications`, `/premium/staff-records`). New functionality should be isolated under `/api/v1/administration` and implemented by a dedicated Nest module.

| Boundary | Initial endpoints |
|---|---|
| Geography/registry | `GET/POST/PATCH /administration/geography/*`, `GET/PATCH /administration/registry/schools/*`, assignment history |
| Office structure | `GET/POST/PATCH /administration/offices`, desks, officer assignments and delegations |
| Data exchange | `GET /administration/data-catalogue`, mappings, freshness, quality findings, authorized school snapshots |
| Templates/calendars | report definitions, immutable template versions, schedules and publication |
| Requests/submissions | create request, list targets, school draft/confirm/submit, review/return/accept/approve |
| Consolidation | district/province consolidation jobs, missing targets, outliers, approved output snapshots |
| Monitoring | inspections, visits, findings, corrective actions and follow-ups |
| Records | official documents, correspondence, versions, access-controlled download and retention |
| Security/audit | authorized audit search, access review and export audit |

Every endpoint must authenticate, derive scope, validate DTOs through the global Nest `ValidationPipe`, paginate collection results, use consistent errors, and audit state changes. No endpoint should accept a caller-supplied province/district scope as authority.

## 16. Frontend Integration Plan

The active portal has a large role-driven dashboard in `frontend/apps/app-portal/app/dashboard/layout.tsx`, API access in `frontend/apps/app-portal/lib/api.ts`, client role guards in `lib/role-guard.tsx`, and client permission state in `lib/permission-context.tsx`. Shared UI primitives include `components/ui/{button,card,dialog,input,select,tabs,DataTable-like components}` and shared table/card helpers under `lib/components`.

Important existing behavior: the portal stores JWT/user state in browser storage, computes navigation from role and institution type, and stores permission overrides locally for the UI. These mechanisms can hide or show links, but cannot authorize District Platform operations. New pages should consume server-returned capabilities and scope summaries, while backend APIs remain authoritative.

Recommended integration:

1. Add a separate administration workspace/layout, not district links into every school navigation item.
2. Keep school reporting under the existing school dashboard, adding a Reporting Centre route that calls the administration request/submission API.
3. Use existing `DataTable`, cards, dialogs, tabs, loading/error states and chart conventions for administration pages.
4. Add a server-backed scope/capability bootstrap response; do not extend `ROLE_MAP` with district roles as the complete solution.
5. Reuse existing report/export download patterns only after API authorization returns a controlled URL or blob.
6. Use React Query and existing Axios API conventions for list/detail/mutation queries; preserve pagination and retries.
7. Add responsive DEBS/PEO pages without replacing the current school portal or mobile school workflows.

## 17. Performance Evidence and Recommendations

The schema has many `schoolId` indexes and domain-specific indexes, and the codebase already uses Prisma `Promise.all`, bounded concurrency (`ClassAccessService.runExclusive`), BullMQ queues, PostgreSQL queue workers, scheduled monitors and asynchronous report generation. Existing report generation also uses Cloudinary/Puppeteer/template rendering and should not be called synchronously for bulk district work.

The current audit did not have a production tracing dataset or representative multi-province load test, so response-time claims cannot be made from source inspection alone. Before Phase 5, capture query timings and pool usage in staging.

Asynchronous candidates:

- Bulk school data extraction and snapshot creation.
- Request target fan-out and reminder delivery.
- District/provincial consolidation and anomaly calculations.
- PDF/DOCX/XLSX/CSV generation and packaging.
- Notification delivery and retries.
- Scheduled freshness checks and overdue escalation.

Synchronous candidates should remain limited to validation, draft save, submission state transition and small paginated reads. New jobs require an idempotency key, status transitions, retry count, failure detail, safe retry endpoint and metrics. Existing `report-queue`, `QueuesService`, BullMQ workers and PostgreSQL queue fallback should be preferred over adding a new broker.

## 18. Testing and Regression Plan

### Unit/service tests

- Geography parent/child validation, duplicate codes and active assignment date overlap.
- School assignment transfer preserving historical report scope.
- Effective officer assignment, acting appointment and delegation resolution.
- Data mapping transformation, freshness and provenance status.
- Template publication/version immutability and validation rules.
- Request target generation, idempotency and deadline state.
- Submission versioning, return/correction and approval snapshot immutability.
- Consolidation missing-target/outlier/total validation.
- Sensitive field masking and document download authorization.

### API/integration tests

- Same-school school user access.
- District officer access to assigned district only.
- District-to-district denial.
- Province-to-province denial.
- Department and desk restriction.
- National aggregate access without unauthorized individual detail.
- Manipulated IDs, query scopes, export URLs and bulk download attempts.
- Workflow transition authorization and duplicate transition retries.

### Performance tests

- Multiple provinces, districts and schools with large request fan-out.
- Concurrent school drafts/submissions.
- Snapshot extraction and consolidation queue throughput.
- Dashboard pagination and aggregate cache behavior.
- Large document/export jobs and retry/dead-letter behavior.

### Existing regression suites

Run the existing backend Jest suite and e2e suite, plus portal builds/lints. Specifically protect `auth`, `school`, `student`, `teacher`, `attendance`, `results-management`, `exam`, `report-engine`, `communication`, `premium/staff-records`, `identity-service`, `stamp-engine`, subscription/payment and queue tests. No migration is considered safe until Prisma generation, migration validation and these regression suites pass in a disposable staging database.

## 19. Risk Register

| Risk | Impact | Mitigation |
|---|---|---|
| Free-text geography contains inconsistent names/codes | Wrong school routing or cross-scope leakage | Explicit reconciliation/import review; FK assignments; preserve original values |
| School-local role assumptions leak into administration | Unauthorized district/province access | Dedicated scope resolver and policy service; deny-by-default tests |
| Super-admin bypass becomes a universal production shortcut | Excessive sensitive-data exposure | Purpose-specific national permissions and audited elevated access |
| Live school queries power every dashboard | Slow school operations | Approved snapshots, indexes, bounded jobs and cached aggregates |
| Existing HR endpoints expose broad path-ID data | Sensitive staff leakage | Review/lock existing routes before linking them to administration; enforce ownership in service methods |
| Report template changes invalidate historical reports | Untraceable official outputs | Immutable template versions and source snapshots |
| Cloudinary/local files are directly addressable | Unauthorized document access | Database record ACLs, signed/controlled downloads and access audit |
| Provider outage blocks workflow | Failed submissions or poor UX | Queue notifications; state transitions independent of external providers |
| Duplicate identities across school/official registry | Wrong attribution | EMIS/registration matching workflow with review status and no silent merges |
| Official organisational structures differ by district | Inflexible or inaccurate software | Configurable desks/assignments, separate from employment positions |

## 20. Audit Status and Implementation Gate

This expanded audit is complete for source inspection. No Prisma schema, migration, backend business logic, frontend application code or production data was changed as part of the audit. The next authorized activity should be a reviewed Phase 1 design package containing the exact migration draft, geography import format, identity matching rules, scope policy contract and pilot data acceptance criteria.

## 21. Binding Architecture Decisions

The following decisions are now mandatory constraints for implementation:

### A. Independent administrative domain

The District Platform is an administrative/reporting domain within the existing modular monolith, not a second school management system. Existing school modules remain the system of record for schools, learners, teachers, attendance, results and academic records. The District Platform accesses those records through approved service/adaptor boundaries and persists only administrative metadata, provenance, snapshots, submissions, reviews, approvals and consolidations that it owns.

```text
Existing Smart Tech school modules
  Schools | Learners | Teachers | Attendance | Results | Academic records
                         |
             controlled APIs / data exchange
                         v
District and Provincial Administration
  DEBS | desks | PEO | requests | inspections | consolidation
                         v
National Education Administration
  authorised oversight | aggregate statistics | national reporting
```

No District Platform model may duplicate `School`, `User`, `Student`, `Teacher`, attendance, examination or academic source records. A source value must retain its source module, source reference, extraction time, reporting period and verification status.

### B. Configurable organisation model

The implementation must keep these concepts separate:

1. Official position: an approved position definition, if the authority supplies one.
2. Officer: the existing `User` identity occupying or acting in a position.
3. Department/functional desk: a configurable organisational responsibility container.
4. Desk responsibility: a configurable duty or capability assigned to that desk.
5. Report handled by a desk: a template/request/workflow assignment, not a role name.

The system must support acting appointments, temporary delegations, combined responsibilities and different structures by district or province without source-code changes. A functional desk must not imply that every district has that desk or that the desk is an employment position.

### C. Official template and workflow provenance

The platform must not label invented fields, forms, routes or calendars as government-approved. Before publishing a production institutional template, the implementation team must record the supplying authority, document/circular reference, effective date, reporting calendar, responsible department, approval authority and source file/version.

Templates and workflows may be configured for development and pilot testing, but pilot fixtures must be clearly marked as `DRAFT`, `PILOT` or `UNVERIFIED`. Only an authorized administrator may publish an official version, and published versions must be immutable for historical reports.

Required inputs before national template configuration:

- Actual reporting forms and circulars.
- Official reporting calendars and deadlines.
- Verified organisational structures and responsibilities.
- Approved submission and approval routes.
- Data classification and disclosure rules.
- Official recipient authorities.

### D. Controlled pilot gate

National rollout is prohibited until a controlled pilot demonstrates the complete chain using one province, two or three districts and representative primary, secondary and other relevant school categories:

```text
School submission
  -> DEBS functional desk review
  -> DEBS approval
  -> PEO receipt and review
  -> PEO consolidation
```

The pilot must prove, with real or authority-approved test data:

- Correct school-to-district-to-province assignment and historical behavior.
- Authorized pre-population from existing Smart Tech school modules.
- School draft, confirmation, evidence upload and submission receipt.
- Department review, clarification, return-for-correction and acceptance.
- DEBS approval and immutable approved snapshot creation.
- PEO access limited to its province and consolidation of district-approved data.
- Missing, stale, duplicate and inconsistent data detection.
- Traceable template version, source provenance, approvals and documents.
- Cross-district, cross-province and sensitive-record denial tests.
- Acceptable queue throughput and no material regression in school operations.

Pilot completion requires signed acceptance from the participating education offices and a recorded list of unresolved issues. Passing the pilot does not authorize national rollout by itself; production readiness, security, backup/recovery and operational support gates remain mandatory.
