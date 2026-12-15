import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { NotificationService } from '../notification/notification.service';
import {
  AssignSchoolDto,
  CreateCountryDto,
  CreateDistrictDto,
  CreateProvinceDto,
  CreateZoneDto,
} from './dto/geography.dto';
import { CreateDeskDto, CreateOfficeDto, CreateOfficerAccountDto, CreateOfficerAssignmentDto, CreateOrganisationDto, UpdateOrganisationBrandingDto } from './dto/office.dto';

type Actor = { id?: string; ip?: string; userAgent?: string };

@Injectable()
export class DistrictPlatformService {
  constructor(private readonly prisma: PrismaService, private readonly notificationService: NotificationService) {}

  private temporaryPassword() {
    return `ST-${randomBytes(4).toString('hex').toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
  }

  async createOrganisation(dto: CreateOrganisationDto, actor: Actor) {
    const organisation = await this.prisma.administrativeOrganisation.create({
      data: {
        code: dto.code.trim().toUpperCase(), name: dto.name.trim(), kind: dto.kind,
        countryId: dto.countryId, provinceId: dto.provinceId, districtId: dto.districtId,
      },
    });
    await this.audit('ADMIN_ORGANISATION_CREATED', 'AdministrativeOrganisation', organisation.id, actor, { kind: organisation.kind });
    return organisation;
  }

  listOrganisations() {
    return this.prisma.administrativeOrganisation.findMany({
      where: { isActive: true },
      include: { country: true, province: true, district: true, offices: { where: { isActive: true }, orderBy: { name: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }

  async updateOrganisationBranding(organisationId: string, dto: UpdateOrganisationBrandingDto, actor: Actor, requireAssignment = true) {
    const organisation = await this.prisma.administrativeOrganisation.findUnique({ where: { id: organisationId } });
    if (!organisation || !organisation.isActive) throw new NotFoundException('Administrative organisation not found');
    if (requireAssignment) {
      const assignment = await this.prisma.administrativeOfficerAssignment.findFirst({
        where: { userId: actor.id, isActive: true, office: { organisationId, isActive: true } },
        select: { id: true },
      });
      if (!assignment) throw new ForbiddenException('You are not assigned to this organisation');
    }
    const currentBranding = (organisation as typeof organisation & { branding?: unknown }).branding;
    const branding = { ...(currentBranding && typeof currentBranding === 'object' ? currentBranding as Record<string, unknown> : {}), ...dto };
    const updated = await this.prisma.administrativeOrganisation.update({ where: { id: organisationId }, data: { branding } as any });
    await this.audit('ADMIN_ORGANISATION_BRANDING_UPDATED', 'AdministrativeOrganisation', organisationId, actor, { themeId: dto.themeId });
    return updated;
  }

  async createOffice(dto: CreateOfficeDto, actor: Actor) {
    const organisation = await this.prisma.administrativeOrganisation.findUnique({ where: { id: dto.organisationId } });
    if (!organisation || !organisation.isActive) throw new NotFoundException('Administrative organisation not found');
    const office = await this.prisma.administrativeOffice.create({ data: { ...dto, code: dto.code.trim().toUpperCase(), name: dto.name.trim() } });
    await this.audit('ADMIN_OFFICE_CREATED', 'AdministrativeOffice', office.id, actor, { organisationId: organisation.id });
    return office;
  }

  listOffices(organisationId?: string) {
    return this.prisma.administrativeOffice.findMany({
      where: { isActive: true, ...(organisationId ? { organisationId } : {}) },
      include: { organisation: { include: { province: true, district: true } }, desks: { where: { isActive: true }, orderBy: { name: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }

  async createDesk(dto: CreateDeskDto, actor: Actor) {
    const office = await this.prisma.administrativeOffice.findUnique({ where: { id: dto.officeId } });
    if (!office || !office.isActive) throw new NotFoundException('Administrative office not found');
    const desk = await this.prisma.functionalDesk.create({ data: { ...dto, code: dto.code.trim().toUpperCase(), name: dto.name.trim(), responsibility: dto.responsibility?.trim() } });
    await this.audit('FUNCTIONAL_DESK_CREATED', 'FunctionalDesk', desk.id, actor, { officeId: office.id });
    return desk;
  }

  async assignOfficer(dto: CreateOfficerAssignmentDto, actor: Actor) {
    const [user, office, desk] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: dto.userId }, select: { id: true, isActive: true } }),
      this.prisma.administrativeOffice.findUnique({ where: { id: dto.officeId }, select: { id: true, isActive: true } }),
      dto.deskId ? this.prisma.functionalDesk.findUnique({ where: { id: dto.deskId }, select: { id: true, officeId: true, isActive: true } }) : null,
    ]);
    if (!user?.isActive) throw new NotFoundException('User not found or inactive');
    if (!office?.isActive) throw new NotFoundException('Administrative office not found');
    if (dto.deskId && (!desk?.isActive || desk.officeId !== office.id)) throw new BadRequestException('Desk does not belong to the selected office');
    const effectiveFrom = dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date();
    const assignment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.administrativeOfficerAssignment.create({
        data: {
          userId: dto.userId, officeId: dto.officeId, deskId: dto.deskId, assignmentType: dto.assignmentType || 'PRIMARY',
          title: dto.title?.trim(), effectiveFrom, effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : undefined, assignedById: actor.id,
          permissions: dto.permissions?.length ? { create: dto.permissions.map((permission) => ({ permission: permission.trim().toUpperCase() })) } : undefined,
        },
        include: { office: { include: { organisation: true } }, desk: true, permissions: true },
      });
      return created;
    });
    await this.audit('OFFICER_ASSIGNMENT_CREATED', 'AdministrativeOfficerAssignment', assignment.id, actor, { officeId: dto.officeId, userId: dto.userId });
    return assignment;
  }

  async listOfficerAssignments() {
    return this.prisma.administrativeOfficerAssignment.findMany({
      where: { isActive: true },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, username: true, isActive: true } },
        office: { include: { organisation: { include: { province: true, district: true } } } },
        desk: true,
        permissions: true,
      },
      orderBy: [{ office: { name: 'asc' } }, { user: { lastName: 'asc' } }],
    });
  }

  async createOfficerAccount(dto: CreateOfficerAccountDto, actor: Actor) {
    const email = dto.email.trim().toLowerCase();
    const username = (dto.username || email).trim().toLowerCase();
    const existing = await this.prisma.user.findFirst({ where: { OR: [{ email }, { username }] } });
    if (existing) throw new BadRequestException('Email or username is already in use');
    const office = await this.prisma.administrativeOffice.findUnique({
      where: { id: dto.officeId },
      include: { organisation: true },
    });
    if (!office?.isActive || !office.organisation.isActive) throw new NotFoundException('Administrative office not found');
    if (dto.deskId) {
      const desk = await this.prisma.functionalDesk.findUnique({ where: { id: dto.deskId } });
      if (!desk?.isActive || desk.officeId !== office.id) throw new BadRequestException('Desk does not belong to the selected office');
    }

    const temporaryPassword = this.temporaryPassword();
    const user = await this.prisma.user.create({
      data: {
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        email,
        phone: dto.phone?.trim(),
        username,
        password: await bcrypt.hash(temporaryPassword, 10),
        mustChangePassword: true,
        platformRoleAssignments: { create: { role: office.organisation.kind === 'PROVINCIAL' ? 'PROVINCIAL_OFFICER' : 'DISTRICT_OFFICER' } },
      },
    });
    const assignment = await this.assignOfficer({
      userId: user.id,
      officeId: dto.officeId,
      deskId: dto.deskId,
      assignmentType: dto.assignmentType,
      title: dto.title,
      permissions: dto.permissions,
    }, actor);

    const delivery = await this.notificationService.sendCredentials({
      schoolId: '',
      recipientName: `${user.firstName} ${user.lastName}`,
      email,
      phone: dto.phone,
      username,
      password: temporaryPassword,
      role: office.organisation.kind === 'PROVINCIAL' ? 'Provincial Officer' : 'District Officer',
      schoolName: office.organisation.name,
      schoolUrl: `${process.env.FRONTEND_URL || 'https://app.smarttechsaas.com'}/login?redirect=/administration`,
    });
    return {
      message: 'Officer account created and credentials sent',
      user: { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email, username: user.username },
      assignment,
      credentialsSent: delivery.emailAttempted || delivery.phoneAttempted,
      delivery,
    };
  }

  async resolveAdministrativeScope(userId: string, at = new Date()) {
    const [assignments, delegations] = await Promise.all([
      this.prisma.administrativeOfficerAssignment.findMany({
        where: { userId, isActive: true, effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }] },
        include: { office: { include: { organisation: { include: { province: true, district: true } } } }, desk: true, permissions: true },
      }),
      this.prisma.administrativeDelegation.findMany({
        where: { granteeUserId: userId, isActive: true, effectiveFrom: { lte: at }, effectiveTo: { gt: at } },
        include: { office: { include: { organisation: { include: { province: true, district: true } } } } },
      }),
    ]);
    return { assignments, delegations };
  }

  async assertCanAccessScope(userId: string, target: { provinceId?: string; districtId?: string }, permission: string, at = new Date()) {
    const scope = await this.resolveAdministrativeScope(userId, at);
    const normalizedPermission = permission.trim().toUpperCase();
    const matches = (office: { organisation: { provinceId: string | null; districtId: string | null } }, permissions: string[]) =>
      permissions.includes(normalizedPermission) &&
      (!target.provinceId || office.organisation.provinceId === target.provinceId) &&
      (!target.districtId || office.organisation.districtId === target.districtId);
    const assignmentMatch = scope.assignments.find((assignment) => matches(assignment.office, assignment.permissions.map((grant) => grant.permission)));
    const delegationMatch = scope.delegations.find((delegation) => matches(delegation.office, [delegation.permission]));
    if (!assignmentMatch && !delegationMatch) throw new ForbiddenException('Administrative scope does not permit this action');
    return assignmentMatch || delegationMatch;
  }

  async createCountry(dto: CreateCountryDto, actor: Actor) {
    const country = await this.prisma.country.create({
      data: { code: dto.code.trim().toUpperCase(), name: dto.name.trim() },
    });
    await this.audit('COUNTRY_CREATED', 'Country', country.id, actor, { code: country.code });
    return country;
  }

  listCountries() {
    return this.prisma.country.findMany({
      where: { isActive: true },
      include: { provinces: { where: { isActive: true }, orderBy: { name: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }

  async createProvince(dto: CreateProvinceDto, actor: Actor) {
    const country = await this.prisma.country.findUnique({ where: { id: dto.countryId } });
    if (!country || !country.isActive) throw new NotFoundException('Country not found');
    const province = await this.prisma.province.create({
      data: { countryId: dto.countryId, code: dto.code.trim().toUpperCase(), name: dto.name.trim() },
    });
    await this.audit('PROVINCE_CREATED', 'Province', province.id, actor, { countryId: country.id });
    return province;
  }

  listProvinces(countryId?: string) {
    return this.prisma.province.findMany({
      where: { isActive: true, ...(countryId ? { countryId } : {}) },
      include: { country: true },
      orderBy: { name: 'asc' },
    });
  }

  async createDistrict(dto: CreateDistrictDto, actor: Actor) {
    const province = await this.prisma.province.findUnique({ where: { id: dto.provinceId } });
    if (!province || !province.isActive) throw new NotFoundException('Province not found');
    const district = await this.prisma.district.create({
      data: { provinceId: dto.provinceId, code: dto.code.trim().toUpperCase(), name: dto.name.trim() },
    });
    await this.audit('DISTRICT_CREATED', 'District', district.id, actor, { provinceId: province.id });
    return district;
  }

  listDistricts(provinceId?: string) {
    return this.prisma.district.findMany({
      where: { isActive: true, ...(provinceId ? { provinceId } : {}) },
      include: { province: { include: { country: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async createZone(dto: CreateZoneDto, actor: Actor) {
    const district = await this.prisma.district.findUnique({ where: { id: dto.districtId } });
    if (!district || !district.isActive) throw new NotFoundException('District not found');
    const zone = await this.prisma.zone.create({
      data: { districtId: dto.districtId, code: dto.code.trim().toUpperCase(), name: dto.name.trim() },
    });
    await this.audit('ZONE_CREATED', 'Zone', zone.id, actor, { districtId: district.id });
    return zone;
  }

  listZones(districtId?: string) {
    return this.prisma.zone.findMany({
      where: { isActive: true, ...(districtId ? { districtId } : {}) },
      include: { district: { include: { province: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async assignSchool(schoolId: string, dto: AssignSchoolDto, actor: Actor) {
    const effectiveFrom = dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date();
    const district = await this.prisma.district.findUnique({
      where: { id: dto.districtId },
      include: { province: true },
    });
    if (!district || !district.isActive || !district.province.isActive) {
      throw new NotFoundException('District not found');
    }

    const school = await this.prisma.school.findUnique({ where: { id: schoolId }, select: { id: true } });
    if (!school) throw new NotFoundException('School not found');

    if (dto.zoneId) {
      const zone = await this.prisma.zone.findUnique({ where: { id: dto.zoneId } });
      if (!zone || !zone.isActive || zone.districtId !== dto.districtId) {
        throw new BadRequestException('Zone does not belong to the selected district');
      }
    }

    const existing = await this.prisma.schoolAdministrativeAssignment.findMany({
      where: { schoolId, status: { in: ['ACTIVE', 'SCHEDULED'] } },
      orderBy: { effectiveFrom: 'desc' },
    });
    const overlaps = existing.some((assignment) => {
      if (effectiveFrom <= new Date() && assignment.status === 'ACTIVE' && !assignment.effectiveTo) return false;
      const startsBeforeEnd = !assignment.effectiveTo || effectiveFrom < assignment.effectiveTo;
      const endsAfterStart = effectiveFrom >= assignment.effectiveFrom;
      return startsBeforeEnd && endsAfterStart;
    });
    if (overlaps) throw new BadRequestException('School already has an assignment covering this effective date');

    const assignment = await this.prisma.$transaction(async (tx) => {
      if (effectiveFrom <= new Date()) {
        await tx.schoolAdministrativeAssignment.updateMany({
          where: { schoolId, status: 'ACTIVE', effectiveTo: null },
          data: { effectiveTo: effectiveFrom, status: 'HISTORICAL' },
        });
      }
      return tx.schoolAdministrativeAssignment.create({
        data: {
          schoolId,
          districtId: dto.districtId,
          zoneId: dto.zoneId,
          effectiveFrom,
          status: effectiveFrom <= new Date() ? 'ACTIVE' : 'SCHEDULED',
          verificationStatus: 'VERIFIED',
          reason: dto.reason?.trim(),
          createdById: actor.id,
        },
        include: { school: { select: { id: true, name: true } }, district: { include: { province: true } }, zone: true },
      });
    });

    await this.audit('SCHOOL_ASSIGNMENT_CREATED', 'SchoolAdministrativeAssignment', assignment.id, actor, {
      schoolId,
      districtId: dto.districtId,
      zoneId: dto.zoneId,
      effectiveFrom: effectiveFrom.toISOString(),
    });
    return assignment;
  }

  async getSchoolRegistry(schoolId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        registrationNumber: true,
        emisNumber: true,
        province: true,
        district: true,
        zone: true,
        isActive: true,
        administrativeAssignments: {
          orderBy: { effectiveFrom: 'desc' },
          include: { district: { include: { province: { include: { country: true } } } }, zone: true },
        },
      },
    });
    if (!school) throw new NotFoundException('School not found');
    return school;
  }

  async listSchoolRegistry(filters: { districtId?: string; provinceId?: string; page: number; pageSize: number }, userId?: string, isSuperAdmin = false) {
    const where: any = { isActive: true };
    if (!isSuperAdmin && userId) {
      const scope = await this.resolveAdministrativeScope(userId);
      const provinceIds = [...new Set(scope.assignments.map((item: any) => item.office?.organisation?.provinceId).filter(Boolean).concat(scope.delegations.map((item: any) => item.office?.organisation?.provinceId).filter(Boolean)))];
      const districtIds = [...new Set(scope.assignments.map((item: any) => item.office?.organisation?.districtId).filter(Boolean).concat(scope.delegations.map((item: any) => item.office?.organisation?.districtId).filter(Boolean)))];
      const jurisdiction = [
        ...(districtIds.length ? [{ districtId: { in: districtIds } }] : []),
        ...(provinceIds.length ? [{ district: { provinceId: { in: provinceIds } } }] : []),
      ];
      where.administrativeAssignments = { some: { status: 'ACTIVE', effectiveTo: null, OR: jurisdiction.length ? jurisdiction : [{ districtId: '__NO_ASSIGNED_JURISDICTION__' }] } };
    } else if (filters.districtId || filters.provinceId) {
      where.administrativeAssignments = {
        some: {
          status: 'ACTIVE',
          effectiveTo: null,
          ...(filters.districtId ? { districtId: filters.districtId } : {}),
          ...(filters.provinceId ? { district: { provinceId: filters.provinceId } } : {}),
        },
      };
    }
    const [total, schools] = await this.prisma.$transaction([
      this.prisma.school.count({ where }),
      this.prisma.school.findMany({
        where,
        select: {
          id: true, name: true, registrationNumber: true, emisNumber: true, province: true, district: true, zone: true,
          administrativeAssignments: {
            where: { status: 'ACTIVE', effectiveTo: null },
            include: { district: { include: { province: true } }, zone: true },
            take: 1,
          },
        },
        orderBy: { name: 'asc' },
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
      }),
    ]);
    return { data: schools, pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) } };
  }

  private async audit(action: string, entityType: string, entityId: string, actor: Actor, metadata: any) {
    await this.prisma.administrativeAuditEvent.create({
      data: { actorUserId: actor.id, action, entityType, entityId, metadata, ipAddress: actor.ip, userAgent: actor.userAgent },
    });
  }
}
