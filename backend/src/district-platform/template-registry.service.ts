import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateInstitutionalReportDefinitionDto,
  CreateInstitutionalReportVersionDto,
  CreateReportingScheduleDto,
  CreateWorkflowDefinitionDto,
  CreateWorkflowVersionDto,
} from './dto/template-registry.dto';

type RegistryActor = {
  id: string;
  isSuperAdmin?: boolean;
  ip?: string;
  userAgent?: string;
};

@Injectable()
export class TemplateRegistryService {
  constructor(private readonly prisma: PrismaService) {}

  async listReportDefinitions() {
    return this.prisma.institutionalReportDefinition.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: {
        versions: {
          orderBy: { version: 'desc' },
          select: {
            id: true,
            version: true,
            status: true,
            publishedAt: true,
            createdAt: true,
            _count: { select: { schedules: true } },
          },
        },
      },
    });
  }

  async getReportDefinition(code: string) {
    const definition = await this.prisma.institutionalReportDefinition.findUnique({
      where: { code: this.normalizeCode(code) },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          include: {
            schedules: { orderBy: { code: 'asc' } },
            workflowVersion: {
              select: {
                id: true,
                version: true,
                status: true,
                workflowDefinition: { select: { code: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!definition) throw new NotFoundException(`Institutional report definition ${code} was not found`);
    return definition;
  }

  async createReportDefinition(dto: CreateInstitutionalReportDefinitionDto, actor: RegistryActor) {
    this.assertSuperAdmin(actor);
    const code = this.normalizeCode(dto.code);
    const existing = await this.prisma.institutionalReportDefinition.findUnique({ where: { code } });
    if (existing) throw new BadRequestException(`Institutional report definition ${code} already exists`);

    const definition = await this.prisma.institutionalReportDefinition.create({
      data: {
        code,
        name: dto.name.trim(),
        description: dto.description?.trim(),
        ownerScopeType: (dto.ownerScopeType || 'DISTRICT').toUpperCase(),
        sourceCatalogueCode: dto.sourceCatalogueCode?.trim().toUpperCase(),
        departmentCode: dto.departmentCode?.trim().toUpperCase(),
        sensitivity: (dto.sensitivity || 'INTERNAL').toUpperCase(),
      },
    });
    await this.audit(actor, 'REPORT_DEFINITION_CREATED', 'INSTITUTIONAL_REPORT_DEFINITION', definition.id, {
      code: definition.code,
      ownerScopeType: definition.ownerScopeType,
    });
    return definition;
  }

  async createReportVersion(
    code: string,
    dto: CreateInstitutionalReportVersionDto,
    actor: RegistryActor,
  ) {
    this.assertSuperAdmin(actor);
    const definition = await this.prisma.institutionalReportDefinition.findUnique({
      where: { code: this.normalizeCode(code) },
    });
    if (!definition) throw new NotFoundException(`Institutional report definition ${code} was not found`);

    if (dto.workflowVersionId) {
      const workflowVersion = await this.prisma.workflowVersion.findUnique({
        where: { id: dto.workflowVersionId },
      });
      if (!workflowVersion) throw new NotFoundException('Workflow version was not found');
    }

    const maxVersion = await this.prisma.institutionalReportVersion.aggregate({
      where: { reportDefinitionId: definition.id },
      _max: { version: true },
    });
    const version = (maxVersion._max.version || 0) + 1;

    const created = await this.prisma.institutionalReportVersion.create({
      data: {
        reportDefinitionId: definition.id,
        version,
        schema: dto.schema as Prisma.InputJsonValue,
        fieldMappings: (dto.fieldMappings || {}) as Prisma.InputJsonValue,
        validationRules: (dto.validationRules || []) as Prisma.InputJsonValue,
        workflowVersionId: dto.workflowVersionId,
      },
      include: {
        reportDefinition: { select: { code: true, name: true } },
        workflowVersion: { select: { id: true, version: true, status: true } },
        schedules: true,
      },
    });
    await this.audit(actor, 'REPORT_VERSION_CREATED', 'INSTITUTIONAL_REPORT_VERSION', created.id, {
      code: definition.code,
      version: created.version,
      workflowVersionId: dto.workflowVersionId || null,
    });
    return created;
  }

  async publishReportVersion(versionId: string, actor: RegistryActor) {
    this.assertSuperAdmin(actor);
    const version = await this.prisma.institutionalReportVersion.findUnique({
      where: { id: versionId },
      include: {
        reportDefinition: { select: { id: true, code: true } },
        workflowVersion: { select: { id: true, status: true, version: true } },
      },
    });
    if (!version) throw new NotFoundException('Institutional report version was not found');
    if (version.status !== 'DRAFT') {
      throw new BadRequestException('Only draft report versions can be published');
    }
    if (version.workflowVersion && version.workflowVersion.status !== 'PUBLISHED') {
      throw new BadRequestException('The linked workflow version must be published first');
    }

    const published = await this.prisma.$transaction(async (tx) => {
      await tx.institutionalReportVersion.updateMany({
        where: {
          reportDefinitionId: version.reportDefinitionId,
          status: 'PUBLISHED',
        },
        data: { status: 'RETIRED' },
      });
      const updated = await tx.institutionalReportVersion.update({
        where: { id: versionId },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(),
          publishedById: actor.id,
        },
        include: {
          reportDefinition: true,
          workflowVersion: true,
          schedules: true,
        },
      });
      await tx.administrativeAuditEvent.create({
        data: {
          actorUserId: actor.id,
          action: 'REPORT_VERSION_PUBLISHED',
          entityType: 'INSTITUTIONAL_REPORT_VERSION',
          entityId: versionId,
          scopeType: 'TEMPLATE',
          scopeId: version.reportDefinitionId,
          metadata: {
            code: version.reportDefinition.code,
            version: version.version,
            workflowVersionId: version.workflowVersionId,
          } as Prisma.InputJsonValue,
          ipAddress: actor.ip,
          userAgent: actor.userAgent,
        },
      });
      return updated;
    });

    return published;
  }

  async listReportSchedules(code: string) {
    const definition = await this.prisma.institutionalReportDefinition.findUnique({
      where: { code: this.normalizeCode(code) },
      select: { id: true, code: true },
    });
    if (!definition) throw new NotFoundException(`Institutional report definition ${code} was not found`);
    const versions = await this.prisma.institutionalReportVersion.findMany({
      where: { reportDefinitionId: definition.id },
      orderBy: { version: 'desc' },
      select: {
        id: true,
        version: true,
        status: true,
        schedules: { orderBy: { code: 'asc' } },
      },
    });
    return { definition, versions };
  }

  async createReportSchedule(
    reportVersionId: string,
    dto: CreateReportingScheduleDto,
    actor: RegistryActor,
  ) {
    this.assertSuperAdmin(actor);
    const version = await this.prisma.institutionalReportVersion.findUnique({
      where: { id: reportVersionId },
      include: { reportDefinition: { select: { code: true } } },
    });
    if (!version) throw new NotFoundException('Institutional report version was not found');
    if (version.status !== 'PUBLISHED') {
      throw new BadRequestException('Schedules can only be attached to published report versions');
    }

    const code = this.normalizeCode(dto.code);
    const existing = await this.prisma.reportingSchedule.findUnique({
      where: {
        reportDefinitionVersionId_code: {
          reportDefinitionVersionId: reportVersionId,
          code,
        },
      },
    });
    if (existing) throw new BadRequestException(`Schedule ${code} already exists for this report version`);

    const schedule = await this.prisma.reportingSchedule.create({
      data: {
        reportDefinitionVersionId: reportVersionId,
        code,
        name: dto.name.trim(),
        frequency: dto.frequency,
        targetLevel: (dto.targetLevel || 'SCHOOL').toUpperCase(),
        periodRule: dto.periodRule as Prisma.InputJsonValue,
        dueRule: dto.dueRule as Prisma.InputJsonValue,
        effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : undefined,
        effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : undefined,
      },
    });
    await this.audit(actor, 'REPORT_SCHEDULE_CREATED', 'REPORTING_SCHEDULE', schedule.id, {
      reportDefinitionCode: version.reportDefinition.code,
      reportVersion: version.version,
      scheduleCode: schedule.code,
      frequency: schedule.frequency,
    });
    return schedule;
  }

  async listWorkflowDefinitions() {
    return this.prisma.workflowDefinition.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: {
        versions: {
          orderBy: { version: 'desc' },
          select: {
            id: true,
            version: true,
            status: true,
            publishedAt: true,
            createdAt: true,
          },
        },
      },
    });
  }

  async getWorkflowDefinition(code: string) {
    const definition = await this.prisma.workflowDefinition.findUnique({
      where: { code: this.normalizeCode(code) },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          include: {
            reportVersions: {
              select: {
                id: true,
                version: true,
                status: true,
                reportDefinition: { select: { code: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!definition) throw new NotFoundException(`Workflow definition ${code} was not found`);
    return definition;
  }

  async createWorkflowDefinition(dto: CreateWorkflowDefinitionDto, actor: RegistryActor) {
    this.assertSuperAdmin(actor);
    const code = this.normalizeCode(dto.code);
    const existing = await this.prisma.workflowDefinition.findUnique({ where: { code } });
    if (existing) throw new BadRequestException(`Workflow definition ${code} already exists`);

    const definition = await this.prisma.workflowDefinition.create({
      data: {
        code,
        name: dto.name.trim(),
        description: dto.description?.trim(),
        scopeType: (dto.scopeType || 'DISTRICT').toUpperCase(),
      },
    });
    await this.audit(actor, 'WORKFLOW_DEFINITION_CREATED', 'WORKFLOW_DEFINITION', definition.id, {
      code: definition.code,
      scopeType: definition.scopeType,
    });
    return definition;
  }

  async createWorkflowVersion(
    code: string,
    dto: CreateWorkflowVersionDto,
    actor: RegistryActor,
  ) {
    this.assertSuperAdmin(actor);
    const definition = await this.prisma.workflowDefinition.findUnique({
      where: { code: this.normalizeCode(code) },
    });
    if (!definition) throw new NotFoundException(`Workflow definition ${code} was not found`);

    const maxVersion = await this.prisma.workflowVersion.aggregate({
      where: { workflowDefinitionId: definition.id },
      _max: { version: true },
    });
    const version = (maxVersion._max.version || 0) + 1;

    const created = await this.prisma.workflowVersion.create({
      data: {
        workflowDefinitionId: definition.id,
        version,
        stages: dto.stages as Prisma.InputJsonValue,
        transitions: (dto.transitions || []) as Prisma.InputJsonValue,
      },
      include: { workflowDefinition: { select: { code: true, name: true } } },
    });
    await this.audit(actor, 'WORKFLOW_VERSION_CREATED', 'WORKFLOW_VERSION', created.id, {
      code: definition.code,
      version: created.version,
      notes: dto.notes || null,
    });
    return created;
  }

  async publishWorkflowVersion(versionId: string, actor: RegistryActor) {
    this.assertSuperAdmin(actor);
    const version = await this.prisma.workflowVersion.findUnique({
      where: { id: versionId },
      include: { workflowDefinition: { select: { id: true, code: true } } },
    });
    if (!version) throw new NotFoundException('Workflow version was not found');
    if (version.status !== 'DRAFT') {
      throw new BadRequestException('Only draft workflow versions can be published');
    }

    const published = await this.prisma.$transaction(async (tx) => {
      await tx.workflowVersion.updateMany({
        where: {
          workflowDefinitionId: version.workflowDefinitionId,
          status: 'PUBLISHED',
        },
        data: { status: 'RETIRED' },
      });
      const updated = await tx.workflowVersion.update({
        where: { id: versionId },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(),
          publishedById: actor.id,
        },
        include: { workflowDefinition: true },
      });
      await tx.administrativeAuditEvent.create({
        data: {
          actorUserId: actor.id,
          action: 'WORKFLOW_VERSION_PUBLISHED',
          entityType: 'WORKFLOW_VERSION',
          entityId: versionId,
          scopeType: 'TEMPLATE',
          scopeId: version.workflowDefinitionId,
          metadata: {
            code: version.workflowDefinition.code,
            version: version.version,
          } as Prisma.InputJsonValue,
          ipAddress: actor.ip,
          userAgent: actor.userAgent,
        },
      });
      return updated;
    });

    return published;
  }

  private assertSuperAdmin(actor: RegistryActor) {
    if (!actor.isSuperAdmin) {
      throw new ForbiddenException('Only SuperAdmin can change the template registry');
    }
  }

  private normalizeCode(value: string) {
    return value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  }

  private async audit(
    actor: RegistryActor,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Record<string, unknown>,
  ) {
    await this.prisma.administrativeAuditEvent.create({
      data: {
        actorUserId: actor.id,
        action,
        entityType,
        entityId,
        scopeType: 'TEMPLATE',
        scopeId: entityId,
        metadata: metadata as Prisma.InputJsonValue,
        ipAddress: actor.ip,
        userAgent: actor.userAgent,
      },
    });
  }
}
