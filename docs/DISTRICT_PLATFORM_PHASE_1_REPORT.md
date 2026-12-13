# District Platform Phase 1 Report

## Phase

Geography and National School Registry foundation.

## Implemented

- Additive relational geography models: `Country`, `Province`, `District` and `Zone`.
- Effective-dated `SchoolAdministrativeAssignment` referencing the existing `School` model.
- `AdministrativeAuditEvent` for geography and assignment mutations.
- National-admin-protected geography and registry APIs under `/api/v1/administration`.
- Parent/child validation for geography creation.
- District/zone consistency validation for school assignments.
- Historical assignment closure and current-assignment uniqueness protection.
- Paginated registry listing with province/district filters.
- Existing legacy school geography fields are displayed for reconciliation and are not overwritten.
- Super-admin Geography Registry UI at `/super-admin/geography`.

## Backend Files

- `backend/src/district-platform/dto/geography.dto.ts`
- `backend/src/district-platform/district-platform.service.ts`
- `backend/src/district-platform/district-platform.controller.ts`
- `backend/src/district-platform/district-platform.module.ts`
- `backend/src/app.module.ts`
- `backend/prisma/schema.prisma`

## Frontend Files

- `frontend/apps/app-portal/lib/api.ts`
- `frontend/apps/app-portal/app/super-admin/geography/page.tsx`
- `frontend/apps/app-portal/app/super-admin/layout.tsx`

## Database Migration

- `backend/prisma/migrations/20261212000000_district_geography_registry/migration.sql`

The migration is additive and creates no country/province/district seed data because authoritative government geography inputs have not yet been supplied. It was reviewed and applied to the configured production Supabase database only after verifying the target and migration state.

### Deployment update

The migration was subsequently applied to the configured production Supabase database using its session pooler connection. The repository already had two migration records present in production that are not present locally; Prisma reported the local history as otherwise compatible and applied only the pending `20261212000000_district_geography_registry` migration.

The idempotent production seed was later reconciled to 10 active provinces and 116 active districts. The fixture now places Chirundu under Lusaka and includes Chama, Chasefu, Lusangazi, Rufunsa, Luwingu, Mpulungu and Senga Hill. Verification confirmed zero orphan districts, zero school assignments and zero administrative audit events. No existing school geography was changed and no schools were assigned automatically.

The current 116-district reconciliation was checked against Open Admin Data's Zambia administrative division dataset, which identifies its source as OCHA COD-AB, and the updated Statoids Zambia district list:

- https://openadmindata.org/zm/districts/
- https://www.statoids.org/en/zm/admin-levels/l2/list/zambia/districts

These are external reconciliation references, not a substitute for a signed Ministry of Education or Ministry of Local Government boundary circular. The seed remains additive and supports future district additions without deactivating absent records or changing school assignments automatically.

## Permissions and Audit

- All Phase 1 controller routes require `JwtAuthGuard`, `RolesGuard` and `SuperAdmin`.
- User-supplied geography IDs are validated against their parent entities.
- School assignments validate the school, district, province activity and optional zone ownership.
- Mutations write `AdministrativeAuditEvent` records with actor, action, entity and request metadata.
- Existing school-management authorization and records remain unchanged.

## Verification

- `npm run prisma:generate`: passed.
- `npx prisma validate`: passed.
- `npm run build` in `backend`: passed; 684 files compiled.
- Focused `district-platform.service.spec.ts`: passed, 3 tests.
- `git diff --check`: passed.
- Portal production build: did not complete within 15 minutes.
- Portal TypeScript check: reports pre-existing errors across unrelated files; no reported error references the new geography page or API additions.
- Portal lint script: repository script is currently invalid because it invokes `next lint` as though `lint` were a project directory.

## Not Implemented in This Phase

- DEBS/PEO office structures and officer assignments.
- District/province scoped permissions beyond the national-admin registry gate.
- Authority-signed geography verification beyond the external reconciliation references above.
- School data exchange snapshots.
- Reporting templates, requests, submissions or workflows.
- Inspection, correspondence, documents or analytics.

## Deployment Follow-ups

1. Completed: reviewed and applied the migration to the configured production Supabase database.
2. Completed: imported the reconciled geography through the idempotent seed and verified production counts.
3. Pending: reconcile legacy `School.province`, `School.district` and `School.zone` values without silent changes.
4. Pending: add staging API authorization and cross-tenant tests against real representative accounts.
5. Pending: resolve the existing portal build/type/lint baseline before treating the frontend as production-ready.
