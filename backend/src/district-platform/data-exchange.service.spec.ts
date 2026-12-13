import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DataExchangeService } from './data-exchange.service';

describe('DataExchangeService', () => {
  const superAdmin = { id: 'user-1', isSuperAdmin: true, ip: '127.0.0.1', userAgent: 'test' };
  const districtOfficer = { id: 'user-2', isSuperAdmin: false, ip: '127.0.0.1', userAgent: 'test' };

  function makePrisma() {
    const tx = {
      dataSnapshot: { create: jest.fn() },
      administrativeAuditEvent: { create: jest.fn() },
    };
    const prisma = {
      school: { findUnique: jest.fn() },
      dataCatalogueEntry: { findUnique: jest.fn() },
      dataSnapshot: {
        aggregate: jest.fn().mockResolvedValue({ _max: { version: null } }),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
      administrativeAuditEvent: { create: jest.fn() },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    } as any;
    return { prisma, tx };
  }

  function schoolFixture(overrides: Record<string, unknown> = {}) {
    return {
      id: 'school-1',
      name: 'Test School',
      emisNumber: null,
      registrationNumber: null,
      isActive: true,
      district: null,
      province: null,
      constituency: null,
      ward: null,
      zone: null,
      locationType: 'URBAN',
      schoolType: 'PUBLIC',
      runningAgency: 'GOVERNMENT',
      capacity: 500,
      institutionType: { name: 'Primary' },
      administrativeAssignments: [],
      ...overrides,
    };
  }

  it('rejects a reporting period whose start is after its end', async () => {
    const { prisma } = makePrisma();
    const service = new DataExchangeService(prisma, { assertCanAccessScope: jest.fn() } as any);

    await expect(service.generateSchoolSnapshot(
      'school-1',
      { category: 'SCHOOL_PROFILE', periodStart: '2026-12-31', periodEnd: '2026-12-01' },
      superAdmin,
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.school.findUnique).not.toHaveBeenCalled();
  });

  it('rejects an unsupported data category', async () => {
    const { prisma } = makePrisma();
    const service = new DataExchangeService(prisma, { assertCanAccessScope: jest.fn() } as any);

    await expect(service.generateSchoolSnapshot(
      'school-1',
      { category: 'LEARNER_NAMES' as any, periodStart: '2026-01-01', periodEnd: '2026-12-31' },
      superAdmin,
    )).rejects.toBeInstanceOf(BadRequestException);
  });

  it('requires an active administrative assignment for non-super-admin access', async () => {
    const { prisma } = makePrisma();
    const districtPlatform = { assertCanAccessScope: jest.fn() };
    const service = new DataExchangeService(prisma, districtPlatform as any);
    prisma.school.findUnique.mockResolvedValue(schoolFixture());

    await expect(service.generateSchoolSnapshot(
      'school-1',
      { category: 'SCHOOL_PROFILE', periodStart: '2026-01-01', periodEnd: '2026-12-31' },
      districtOfficer,
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(districtPlatform.assertCanAccessScope).not.toHaveBeenCalled();
  });

  it('checks DATA_EXCHANGE_READ scope for assigned district users', async () => {
    const { prisma } = makePrisma();
    const districtPlatform = { assertCanAccessScope: jest.fn().mockResolvedValue({ id: 'assignment-1' }) };
    const service = new DataExchangeService(prisma, districtPlatform as any);
    prisma.school.findUnique.mockResolvedValue(schoolFixture({
      administrativeAssignments: [{
        id: 'assignment-1',
        districtId: 'district-1',
        zoneId: null,
        verificationStatus: 'VERIFIED',
        effectiveFrom: new Date('2026-01-01'),
        updatedAt: new Date('2026-06-01'),
        district: {
          id: 'district-1',
          name: 'District One',
          provinceId: 'province-1',
          province: { id: 'province-1', name: 'Province One' },
        },
      }],
    }));
    prisma.dataCatalogueEntry.findUnique.mockResolvedValue(null);

    await expect(service.generateSchoolSnapshot(
      'school-1',
      { category: 'SCHOOL_PROFILE', periodStart: '2026-01-01', periodEnd: '2026-12-31' },
      districtOfficer,
    )).rejects.toBeInstanceOf(NotFoundException);

    expect(districtPlatform.assertCanAccessScope).toHaveBeenCalledWith(
      'user-2',
      { provinceId: 'province-1', districtId: 'district-1' },
      'DATA_EXCHANGE_READ',
    );
  });

  it('creates an immutable school profile snapshot with provenance and quality findings', async () => {
    const { prisma, tx } = makePrisma();
    const service = new DataExchangeService(prisma, { assertCanAccessScope: jest.fn() } as any);
    prisma.school.findUnique.mockResolvedValue(schoolFixture({
      administrativeAssignments: [{
        id: 'assignment-1',
        districtId: 'district-1',
        zoneId: null,
        verificationStatus: 'VERIFIED',
        effectiveFrom: new Date('2026-01-01'),
        updatedAt: new Date('2026-06-01'),
        district: {
          id: 'district-1',
          name: 'District One',
          provinceId: 'province-1',
          province: { id: 'province-1', name: 'Province One' },
        },
      }],
    }));
    prisma.dataCatalogueEntry.findUnique.mockResolvedValue({
      id: 'catalogue-1',
      code: 'SCHOOL_PROFILE',
      sourceModule: 'school',
      version: '1.0',
      isActive: true,
    });
    tx.dataSnapshot.create.mockImplementation(async ({ data }: any) => ({
      id: 'snapshot-1',
      ...data,
      freshnessRecords: [{ status: 'STALE' }],
      qualityFindings: [{ code: 'MISSING_EMIS_NUMBER' }],
    }));

    const result = await service.generateSchoolSnapshot(
      'school-1',
      { category: 'SCHOOL_PROFILE', periodStart: '2026-01-01', periodEnd: '2026-12-31' },
      superAdmin,
    );

    expect(result.id).toBe('snapshot-1');
    expect(tx.dataSnapshot.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        schoolId: 'school-1',
        category: 'SCHOOL_PROFILE',
        version: 1,
        checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
        provenance: expect.objectContaining({ adapterVersion: '1.0' }),
        qualityFindings: {
          create: [expect.objectContaining({ code: 'MISSING_EMIS_NUMBER' })],
        },
      }),
    }));
    expect(tx.administrativeAuditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DATA_SNAPSHOT_GENERATED',
        entityType: 'DATA_SNAPSHOT',
        entityId: 'snapshot-1',
      }),
    });
  });

  it('requires a term for academic aggregates', async () => {
    const { prisma } = makePrisma();
    const service = new DataExchangeService(prisma, { assertCanAccessScope: jest.fn() } as any);
    prisma.school.findUnique.mockResolvedValue(schoolFixture());

    await expect(service.generateSchoolSnapshot(
      'school-1',
      { category: 'ACADEMIC_AGGREGATE', periodStart: '2026-01-01', periodEnd: '2026-12-31' },
      superAdmin,
    )).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a catalogue code that does not match its category', async () => {
    const { prisma } = makePrisma();
    const service = new DataExchangeService(prisma, { assertCanAccessScope: jest.fn() } as any);

    await expect(service.createCatalogueEntry({
      code: 'ENROLLMENT',
      name: 'Enrollment',
      category: 'ATTENDANCE',
      sourceModule: 'enrollment',
    }, superAdmin)).rejects.toBeInstanceOf(BadRequestException);
  });
});
