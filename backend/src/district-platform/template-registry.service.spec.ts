import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TemplateRegistryService } from './template-registry.service';

describe('TemplateRegistryService', () => {
  const superAdmin = { id: 'user-1', isSuperAdmin: true, ip: '127.0.0.1', userAgent: 'test' };
  const districtOfficer = { id: 'user-2', isSuperAdmin: false, ip: '127.0.0.1', userAgent: 'test' };

  function makePrisma() {
    const tx = {
      institutionalReportVersion: { updateMany: jest.fn(), update: jest.fn() },
      workflowVersion: { updateMany: jest.fn(), update: jest.fn() },
      administrativeAuditEvent: { create: jest.fn() },
    };
    const prisma = {
      institutionalReportDefinition: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
      },
      institutionalReportVersion: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        aggregate: jest.fn().mockResolvedValue({ _max: { version: null } }),
        create: jest.fn(),
      },
      reportingSchedule: { findUnique: jest.fn(), create: jest.fn() },
      workflowDefinition: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn() },
      workflowVersion: {
        findUnique: jest.fn(),
        aggregate: jest.fn().mockResolvedValue({ _max: { version: null } }),
        create: jest.fn(),
      },
      administrativeAuditEvent: { create: jest.fn() },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    } as any;
    return { prisma, tx };
  }

  it('rejects registry changes from non-super-admin users', async () => {
    const { prisma } = makePrisma();
    const service = new TemplateRegistryService(prisma);

    await expect(service.createReportDefinition({
      code: 'TERM_RETURNS',
      name: 'Term Returns',
    }, districtOfficer)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.institutionalReportDefinition.create).not.toHaveBeenCalled();
  });

  it('creates the next report version number for a definition', async () => {
    const { prisma } = makePrisma();
    const service = new TemplateRegistryService(prisma);
    prisma.institutionalReportDefinition.findUnique.mockResolvedValue({
      id: 'definition-1',
      code: 'TERM_RETURNS',
    });
    prisma.institutionalReportVersion.aggregate.mockResolvedValue({ _max: { version: 2 } });
    prisma.institutionalReportVersion.create.mockImplementation(async ({ data }: any) => ({
      id: 'version-3',
      ...data,
      schedules: [],
    }));

    const result = await service.createReportVersion(
      'term_returns',
      { schema: { fields: [] } },
      superAdmin,
    );

    expect(result.version).toBe(3);
    expect(prisma.institutionalReportVersion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          reportDefinitionId: 'definition-1',
          version: 3,
          fieldMappings: {},
          validationRules: [],
        }),
      }),
    );
  });

  it('refuses to publish a report linked to an unpublished workflow', async () => {
    const { prisma } = makePrisma();
    const service = new TemplateRegistryService(prisma);
    prisma.institutionalReportVersion.findUnique.mockResolvedValue({
      id: 'version-1',
      version: 1,
      status: 'DRAFT',
      reportDefinitionId: 'definition-1',
      workflowVersionId: 'workflow-version-1',
      reportDefinition: { id: 'definition-1', code: 'TERM_RETURNS' },
      workflowVersion: { id: 'workflow-version-1', status: 'DRAFT', version: 1 },
    });

    await expect(service.publishReportVersion('version-1', superAdmin))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('publishes a report version and retires the previously published version', async () => {
    const { prisma, tx } = makePrisma();
    const service = new TemplateRegistryService(prisma);
    prisma.institutionalReportVersion.findUnique.mockResolvedValue({
      id: 'version-2',
      version: 2,
      status: 'DRAFT',
      reportDefinitionId: 'definition-1',
      workflowVersionId: null,
      reportDefinition: { id: 'definition-1', code: 'TERM_RETURNS' },
      workflowVersion: null,
    });
    tx.institutionalReportVersion.update.mockResolvedValue({
      id: 'version-2',
      version: 2,
      status: 'PUBLISHED',
    });

    const result = await service.publishReportVersion('version-2', superAdmin);

    expect(result.status).toBe('PUBLISHED');
    expect(tx.institutionalReportVersion.updateMany).toHaveBeenCalledWith({
      where: { reportDefinitionId: 'definition-1', status: 'PUBLISHED' },
      data: { status: 'RETIRED' },
    });
    expect(tx.institutionalReportVersion.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'version-2' },
        data: expect.objectContaining({ status: 'PUBLISHED', publishedById: 'user-1' }),
      }),
    );
    expect(tx.administrativeAuditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'REPORT_VERSION_PUBLISHED',
        entityType: 'INSTITUTIONAL_REPORT_VERSION',
        entityId: 'version-2',
      }),
    });
  });

  it('requires a published report version before adding a schedule', async () => {
    const { prisma } = makePrisma();
    const service = new TemplateRegistryService(prisma);
    prisma.institutionalReportVersion.findUnique.mockResolvedValue({
      id: 'version-1',
      version: 1,
      status: 'DRAFT',
      reportDefinition: { code: 'TERM_RETURNS' },
    });

    await expect(service.createReportSchedule(
      'version-1',
      {
        code: 'TERM_ONE',
        name: 'Term One',
        frequency: 'TERM',
        periodRule: {},
        dueRule: {},
      },
      superAdmin,
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.reportingSchedule.create).not.toHaveBeenCalled();
  });

  it('returns not found when a workflow definition does not exist', async () => {
    const { prisma } = makePrisma();
    const service = new TemplateRegistryService(prisma);
    prisma.workflowDefinition.findUnique.mockResolvedValue(null);

    await expect(service.getWorkflowDefinition('MISSING')).rejects.toBeInstanceOf(NotFoundException);
  });
});
