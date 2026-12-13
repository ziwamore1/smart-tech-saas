import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DistrictPlatformService } from './district-platform.service';

describe('DistrictPlatformService', () => {
  const actor = { id: 'user-1', ip: '127.0.0.1', userAgent: 'test' };

  function makePrisma() {
    const tx = {
      schoolAdministrativeAssignment: {
        updateMany: jest.fn(),
        create: jest.fn(),
      },
    };
    return {
      country: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
      province: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
      district: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
      zone: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
      school: { findUnique: jest.fn(), count: jest.fn(), findMany: jest.fn() },
      schoolAdministrativeAssignment: { findMany: jest.fn() },
      administrativeAuditEvent: { create: jest.fn() },
      administrativeOfficerAssignment: { findMany: jest.fn() },
      administrativeDelegation: { findMany: jest.fn() },
      $transaction: jest.fn(async (callbackOrOperations: any) => {
        if (typeof callbackOrOperations === 'function') return callbackOrOperations(tx);
        return callbackOrOperations;
      }),
    } as any;
  }

  it('rejects a zone assigned to another district', async () => {
    const prisma = makePrisma();
    const service = new DistrictPlatformService(prisma);
    prisma.district.findUnique.mockResolvedValue({
      id: 'district-1',
      isActive: true,
      province: { isActive: true },
    });
    prisma.school.findUnique.mockResolvedValue({ id: 'school-1' });
    prisma.zone.findUnique.mockResolvedValue({ id: 'zone-1', districtId: 'district-2', isActive: true });

    await expect(service.assignSchool('school-1', { districtId: 'district-1', zoneId: 'zone-1' }, actor))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an unknown district before creating an assignment', async () => {
    const prisma = makePrisma();
    const service = new DistrictPlatformService(prisma);
    prisma.district.findUnique.mockResolvedValue(null);

    await expect(service.assignSchool('school-1', { districtId: 'district-1' }, actor))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.school.findUnique).not.toHaveBeenCalled();
  });

  it('creates a country with normalized code and audit event', async () => {
    const prisma = makePrisma();
    const service = new DistrictPlatformService(prisma);
    prisma.country.create.mockResolvedValue({ id: 'country-1', code: 'ZM', name: 'Zambia' });

    const result = await service.createCountry({ code: 'zm', name: ' Zambia ' }, actor);

    expect(result.id).toBe('country-1');
    expect(prisma.country.create).toHaveBeenCalledWith({ data: { code: 'ZM', name: 'Zambia' } });
    expect(prisma.administrativeAuditEvent.create).toHaveBeenCalled();
  });

  it('allows a permission within the officer province and district scope', async () => {
    const prisma = makePrisma();
    const service = new DistrictPlatformService(prisma);
    prisma.administrativeOfficerAssignment.findMany.mockResolvedValue([{
      id: 'assignment-1',
      office: { organisation: { provinceId: 'province-1', districtId: 'district-1' } },
      permissions: [{ permission: 'REPORT_REVIEW' }],
    }]);
    prisma.administrativeDelegation.findMany.mockResolvedValue([]);

    await expect(service.assertCanAccessScope('user-1', { provinceId: 'province-1', districtId: 'district-1' }, 'report_review'))
      .resolves.toMatchObject({ id: 'assignment-1' });
  });

  it('denies a permission outside the assigned district', async () => {
    const prisma = makePrisma();
    const service = new DistrictPlatformService(prisma);
    prisma.administrativeOfficerAssignment.findMany.mockResolvedValue([{
      id: 'assignment-1',
      office: { organisation: { provinceId: 'province-1', districtId: 'district-1' } },
      permissions: [{ permission: 'REPORT_REVIEW' }],
    }]);
    prisma.administrativeDelegation.findMany.mockResolvedValue([]);

    await expect(service.assertCanAccessScope('user-1', { provinceId: 'province-1', districtId: 'district-2' }, 'REPORT_REVIEW'))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});
