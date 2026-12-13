import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { ReportWorkflowService } from './report-workflow.service';

describe('ReportWorkflowService', () => {
  const actor = { id: 'user-1', isSuperAdmin: true, ip: '127.0.0.1', userAgent: 'test' };

  function makePrisma() {
    const tx = {
      reportSubmission: { create: jest.fn(), update: jest.fn() },
      reportSubmissionVersion: {
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        create: jest.fn(),
        findUnique: jest.fn(),
      },
      reportRequestTarget: { update: jest.fn() },
      reportReviewAction: { create: jest.fn() },
      reportApprovalSnapshot: { create: jest.fn() },
      administrativeAuditEvent: { create: jest.fn() },
    };
    const prisma = {
      institutionalReportVersion: { findUnique: jest.fn() },
      institutionalReportRequest: {
        findUnique: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn(),
      },
      district: { findUnique: jest.fn() },
      reportingSchedule: { findUnique: jest.fn() },
      schoolAdministrativeAssignment: { findMany: jest.fn() },
      reportRequestTarget: {
        createMany: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      user: { findFirst: jest.fn() },
      reportSubmissionVersion: { findFirst: jest.fn(), findUnique: jest.fn() },
      reportSubmission: { findFirst: jest.fn() },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    } as any;
    return { prisma, tx };
  }

  function makeDistrictPlatform() {
    return {
      assertCanAccessScope: jest.fn().mockResolvedValue({ id: 'assignment-1' }),
      resolveAdministrativeScope: jest.fn().mockResolvedValue({ assignments: [], delegations: [] }),
    };
  }

  function targetFixture(overrides: Record<string, unknown> = {}) {
    const version = {
      id: 'version-2',
      version: 2,
      status: 'SUBMITTED',
      reference: 'SUB-REQ-1-SCHOOL01-V2',
      payload: { enrollment: 124 } as Record<string, unknown>,
      payloadChecksum: 'a'.repeat(64) as string | null,
      submittedAt: new Date('2026-12-13T08:00:00.000Z'),
      submittedById: 'user-1',
    };
    return {
      id: 'target-1',
      requestId: 'request-1',
      schoolId: 'school-1',
      status: 'SUBMITTED',
      openedAt: new Date('2026-12-13T07:00:00.000Z'),
      submittedAt: new Date('2026-12-13T08:00:00.000Z'),
      returnedAt: null,
      acceptedAt: null,
      school: { id: 'school-1', name: 'Test School', emisNumber: '123456' },
      request: {
        id: 'request-1',
        reference: 'REQ-DIST-20261213-ABC123',
        title: 'Term Return',
        periodLabel: 'Term 1',
        periodStart: new Date('2026-01-01T00:00:00.000Z'),
        periodEnd: new Date('2026-03-31T00:00:00.000Z'),
        dueAt: new Date('2026-04-15T00:00:00.000Z'),
        status: 'OPEN',
        districtId: 'district-1',
        district: {
          id: 'district-1',
          provinceId: 'province-1',
          province: { id: 'province-1', name: 'Province One' },
        },
        reportDefinitionVersion: {
          id: 'report-version-1',
          version: 1,
          schema: { fields: [{ key: 'enrollment', required: true }] },
          reportDefinition: { code: 'TERM_RETURN', name: 'Term Return' },
        },
      },
      submissions: [
        {
          id: 'submission-1',
          status: 'SUBMITTED',
          versions: [version],
        },
      ],
      ...overrides,
    };
  }

  it('rejects a request for an unpublished report version', async () => {
    const { prisma } = makePrisma();
    const districtPlatform = makeDistrictPlatform();
    const service = new ReportWorkflowService(prisma, districtPlatform as any);
    prisma.institutionalReportVersion.findUnique.mockResolvedValue({
      id: 'report-version-1',
      version: 1,
      status: 'DRAFT',
      reportDefinition: { id: 'definition-1', code: 'TERM_RETURN', name: 'Term Return', isActive: true },
    });
    prisma.district.findUnique.mockResolvedValue({
      id: 'district-1',
      code: 'DIST',
      name: 'District One',
      provinceId: 'province-1',
      isActive: true,
    });

    await expect(service.createReportRequest({
      reportDefinitionVersionId: 'report-version-1',
      districtId: 'district-1',
      title: 'Term Return',
      periodLabel: 'Term 1',
      periodStart: '2026-01-01T00:00:00.000Z',
      periodEnd: '2026-03-31T00:00:00.000Z',
      dueAt: '2026-04-15T00:00:00.000Z',
    }, actor)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects target generation for a closed request', async () => {
    const { prisma } = makePrisma();
    const service = new ReportWorkflowService(prisma, makeDistrictPlatform() as any);
    prisma.institutionalReportRequest.findUnique.mockResolvedValue({
      id: 'request-1',
      reference: 'REQ-1',
      districtId: 'district-1',
      status: 'CLOSED',
    });

    await expect(service.generateTargets('request-1', {}, actor))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('requires school membership before saving a draft', async () => {
    const { prisma } = makePrisma();
    const service = new ReportWorkflowService(prisma, makeDistrictPlatform() as any);
    prisma.reportRequestTarget.findFirst.mockResolvedValue(targetFixture({ status: 'PENDING', submissions: [] }));
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(service.saveDraft('school-1', 'target-1', { payload: { enrollment: 1 } }, actor))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('requires a saved draft before submission', async () => {
    const { prisma } = makePrisma();
    const service = new ReportWorkflowService(prisma, makeDistrictPlatform() as any);
    prisma.reportRequestTarget.findFirst.mockResolvedValue(targetFixture({ status: 'PENDING', submissions: [] }));
    prisma.user.findFirst.mockResolvedValue({ id: 'user-1' });

    await expect(service.submitTarget('school-1', 'target-1', { confirm: true }, actor))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects submission when a required report field is missing', async () => {
    const { prisma } = makePrisma();
    const service = new ReportWorkflowService(prisma, makeDistrictPlatform() as any);
    const target = targetFixture({ status: 'DRAFT' });
    target.submissions[0].status = 'DRAFT';
    target.submissions[0].versions[0] = {
      ...target.submissions[0].versions[0],
      status: 'DRAFT',
      payload: {},
      payloadChecksum: null,
    };
    prisma.reportRequestTarget.findFirst.mockResolvedValue(target);
    prisma.user.findFirst.mockResolvedValue({ id: 'user-1' });

    await expect(service.submitTarget('school-1', 'target-1', { confirm: true }, actor))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires review notes when returning a submission', async () => {
    const { prisma } = makePrisma();
    const service = new ReportWorkflowService(prisma, makeDistrictPlatform() as any);
    prisma.reportRequestTarget.findFirst.mockResolvedValue(targetFixture());

    await expect(service.reviewTarget('request-1', 'target-1', { action: 'RETURN' }, actor))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects review when another reviewer already changed the version', async () => {
    const { prisma } = makePrisma();
    const service = new ReportWorkflowService(prisma, makeDistrictPlatform() as any);
    prisma.reportRequestTarget.findFirst.mockResolvedValue(targetFixture());
    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback({
        reportSubmissionVersion: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        reportSubmission: { update: jest.fn() },
        reportRequestTarget: { update: jest.fn() },
        reportReviewAction: { create: jest.fn() },
        reportApprovalSnapshot: { create: jest.fn() },
        administrativeAuditEvent: { create: jest.fn() },
      }),
    );

    await expect(service.reviewTarget('request-1', 'target-1', { action: 'ACCEPT' }, actor))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('creates an immutable approval snapshot when accepting a submission', async () => {
    const { prisma, tx } = makePrisma();
    const districtPlatform = makeDistrictPlatform();
    const service = new ReportWorkflowService(prisma, districtPlatform as any);
    prisma.reportRequestTarget.findFirst.mockResolvedValue(targetFixture());
    tx.reportSubmissionVersion.updateMany.mockResolvedValue({ count: 1 });
    tx.reportReviewAction.create.mockResolvedValue({ id: 'review-1', action: 'ACCEPTED' });
    tx.reportApprovalSnapshot.create.mockImplementation(async ({ data }: any) => ({
      id: 'approval-1',
      ...data,
    }));

    const result = await service.reviewTarget(
      'request-1',
      'target-1',
      { action: 'ACCEPT', notes: 'Verified.' },
      actor,
    );

    expect(result.targetStatus).toBe('ACCEPTED');
    expect(tx.reportApprovalSnapshot.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        submissionVersionId: 'version-2',
        requestTargetId: 'target-1',
        schoolId: 'school-1',
        reviewerId: 'user-1',
        checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    });
    expect(tx.administrativeAuditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'REPORT_TARGET_ACCEPTED',
        entityId: 'version-2',
        scopeId: 'district-1',
      }),
    });
  });
});
