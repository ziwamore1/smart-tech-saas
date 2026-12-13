import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ReportSubmissionStatus,
  ReportSubmissionVersionStatus,
  ReportTargetStatus,
} from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { DistrictPlatformService } from './district-platform.service';
import {
  CreateInstitutionalReportRequestDto,
  GenerateReportRequestTargetsDto,
  ReviewReportTargetDto,
  SaveReportDraftDto,
  SubmitReportTargetDto,
} from './dto/report-workflow.dto';

const MANAGE_REQUEST_PERMISSION = 'REPORT_REQUEST_MANAGE';
const READ_REQUEST_PERMISSION = 'REPORT_REQUEST_READ';
const REVIEW_REQUEST_PERMISSION = 'REPORT_REVIEW';

type WorkflowActor = {
  id: string;
  isSuperAdmin?: boolean;
  ip?: string;
  userAgent?: string;
};

function stableStringify(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  return `{${Object.keys(value as Record<string, unknown>)
    .sort()
    .map(
      (key) =>
        `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`,
    )
    .join(',')}}`;
}

function checksum(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

@Injectable()
export class ReportWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly districtPlatform: DistrictPlatformService,
  ) {}

  async createReportRequest(
    dto: CreateInstitutionalReportRequestDto,
    actor: WorkflowActor,
  ) {
    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    const dueAt = new Date(dto.dueAt);
    if (periodStart > periodEnd) {
      throw new BadRequestException('Reporting period start must not be after its end');
    }
    if (dueAt < periodStart) {
      throw new BadRequestException('Submission deadline must not be before the reporting period starts');
    }

    const [reportVersion, district, schedule] = await Promise.all([
      this.prisma.institutionalReportVersion.findUnique({
        where: { id: dto.reportDefinitionVersionId },
        include: {
          reportDefinition: {
            select: { id: true, code: true, name: true, isActive: true },
          },
        },
      }),
      this.prisma.district.findUnique({
        where: { id: dto.districtId },
        select: { id: true, code: true, name: true, provinceId: true, isActive: true },
      }),
      dto.scheduleId
        ? this.prisma.reportingSchedule.findUnique({
            where: { id: dto.scheduleId },
            select: {
              id: true,
              reportDefinitionVersionId: true,
              code: true,
              isActive: true,
            },
          })
        : null,
    ]);

    if (!reportVersion) throw new NotFoundException('Institutional report version was not found');
    if (reportVersion.status !== 'PUBLISHED' || !reportVersion.reportDefinition.isActive) {
      throw new BadRequestException('The report definition version must be published and active');
    }
    if (!district?.isActive) throw new NotFoundException('District was not found');
    if (dto.scheduleId) {
      if (!schedule?.isActive) throw new NotFoundException('Reporting schedule was not found');
      if (schedule.reportDefinitionVersionId !== reportVersion.id) {
        throw new BadRequestException('Reporting schedule does not belong to the selected report version');
      }
    }

    await this.assertDistrictPermission(actor, district.id, MANAGE_REQUEST_PERMISSION);
    const reference = this.requestReference(district.code);

    return this.prisma.$transaction(async (tx) => {
      const request = await tx.institutionalReportRequest.create({
        data: {
          reference,
          reportDefinitionVersionId: reportVersion.id,
          scheduleId: schedule?.id,
          districtId: district.id,
          title: dto.title.trim(),
          periodLabel: dto.periodLabel.trim(),
          periodStart,
          periodEnd,
          dueAt,
          instructions: dto.instructions?.trim(),
          issuedById: actor.id,
        },
        include: {
          reportDefinitionVersion: {
            include: { reportDefinition: true },
          },
          schedule: true,
          district: { include: { province: true } },
        },
      });
      await this.audit(tx, actor, {
        action: 'REPORT_REQUEST_CREATED',
        entityType: 'INSTITUTIONAL_REPORT_REQUEST',
        entityId: request.id,
        scopeType: 'DISTRICT',
        scopeId: district.id,
        metadata: {
          reference: request.reference,
          reportDefinitionCode: reportVersion.reportDefinition.code,
          reportVersion: reportVersion.version,
          periodLabel: request.periodLabel,
        },
      });
      return request;
    });
  }

  async generateTargets(
    requestId: string,
    dto: GenerateReportRequestTargetsDto,
    actor: WorkflowActor,
  ) {
    const request = await this.prisma.institutionalReportRequest.findUnique({
      where: { id: requestId },
      select: { id: true, reference: true, districtId: true, status: true },
    });
    if (!request) throw new NotFoundException('Report request was not found');
    if (request.status !== 'OPEN') {
      throw new BadRequestException('Targets can only be generated for an open request');
    }
    await this.assertDistrictPermission(actor, request.districtId, MANAGE_REQUEST_PERMISSION);

    const now = new Date();
    const requestedSchoolIds = dto.schoolIds?.length ? Array.from(new Set(dto.schoolIds)) : null;
    const assignments = await this.prisma.schoolAdministrativeAssignment.findMany({
      where: {
        districtId: request.districtId,
        status: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        ...(requestedSchoolIds ? { schoolId: { in: requestedSchoolIds } } : {}),
        school: { isActive: true },
      },
      select: { schoolId: true },
      distinct: ['schoolId'],
    });

    if (requestedSchoolIds) {
      const eligible = new Set(assignments.map((assignment) => assignment.schoolId));
      const invalid = requestedSchoolIds.filter((schoolId) => !eligible.has(schoolId));
      if (invalid.length > 0) {
        throw new BadRequestException(
          `Schools without an active verified district assignment: ${invalid.join(', ')}`,
        );
      }
    }

    const schoolIds = assignments.map((assignment) => assignment.schoolId);
    if (schoolIds.length === 0) {
      throw new BadRequestException('No eligible schools have an active verified district assignment');
    }

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.reportRequestTarget.createMany({
        data: schoolIds.map((schoolId) => ({ requestId: request.id, schoolId })),
        skipDuplicates: true,
      });
      await this.audit(tx, actor, {
        action: 'REPORT_REQUEST_TARGETS_GENERATED',
        entityType: 'INSTITUTIONAL_REPORT_REQUEST',
        entityId: request.id,
        scopeType: 'DISTRICT',
        scopeId: request.districtId,
        metadata: {
          reference: request.reference,
          eligibleSchools: schoolIds.length,
          createdTargets: created.count,
        },
      });
      const targets = await tx.reportRequestTarget.findMany({
        where: { requestId: request.id },
        include: { school: { select: { id: true, name: true } } },
        orderBy: { school: { name: 'asc' } },
      });
      return {
        requestId: request.id,
        requestedSchools: schoolIds.length,
        createdTargets: created.count,
        existingTargets: targets.length - created.count,
        targets,
      };
    });
  }

  async listReportRequests(actor: WorkflowActor) {
    const districtIds = await this.permittedDistrictIds(actor, READ_REQUEST_PERMISSION);
    if (districtIds !== null && districtIds.length === 0) return [];

    return this.prisma.institutionalReportRequest.findMany({
      where: districtIds === null ? {} : { districtId: { in: districtIds } },
      include: {
        district: { include: { province: true } },
        reportDefinitionVersion: {
          include: { reportDefinition: true },
        },
        schedule: true,
        _count: { select: { targets: true } },
      },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async getReportRequest(requestId: string, actor: WorkflowActor) {
    const request = await this.prisma.institutionalReportRequest.findUnique({
      where: { id: requestId },
      include: {
        district: { include: { province: true } },
        reportDefinitionVersion: {
          include: { reportDefinition: true, workflowVersion: true },
        },
        schedule: true,
        issuedBy: { select: { id: true, firstName: true, lastName: true, email: true } },
        targets: {
          include: {
            school: { select: { id: true, name: true, emisNumber: true } },
            submissions: {
              include: {
                versions: { orderBy: { version: 'desc' }, take: 1 },
              },
            },
          },
          orderBy: { school: { name: 'asc' } },
        },
      },
    });
    if (!request) throw new NotFoundException('Report request was not found');
    await this.assertDistrictPermission(actor, request.districtId, READ_REQUEST_PERMISSION);
    return request;
  }

  async listRequestTargets(requestId: string, actor: WorkflowActor) {
    const request = await this.prisma.institutionalReportRequest.findUnique({
      where: { id: requestId },
      select: { id: true, districtId: true },
    });
    if (!request) throw new NotFoundException('Report request was not found');
    await this.assertDistrictPermission(actor, request.districtId, READ_REQUEST_PERMISSION);

    return this.prisma.reportRequestTarget.findMany({
      where: { requestId },
      include: {
        school: { select: { id: true, name: true, emisNumber: true } },
        submissions: {
          include: {
            versions: { orderBy: { version: 'desc' }, take: 1 },
          },
        },
        reviewActions: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: {
            reviewer: { select: { id: true, firstName: true, lastName: true } },
          },
        },
      },
      orderBy: { school: { name: 'asc' } },
    });
  }

  async listSchoolReportTargets(schoolId: string, actor: WorkflowActor) {
    await this.assertSchoolMembership(actor, schoolId);
    return this.prisma.reportRequestTarget.findMany({
      where: { schoolId },
      include: {
        request: {
          include: {
            district: true,
            reportDefinitionVersion: { include: { reportDefinition: true } },
          },
        },
        submissions: {
          include: {
            versions: { orderBy: { version: 'desc' }, take: 1 },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getSchoolReportTarget(
    schoolId: string,
    targetId: string,
    actor: WorkflowActor,
  ) {
    await this.assertSchoolMembership(actor, schoolId);
    return this.findSchoolTarget(schoolId, targetId);
  }

  async saveDraft(
    schoolId: string,
    targetId: string,
    dto: SaveReportDraftDto,
    actor: WorkflowActor,
  ) {
    await this.assertSchoolMembership(actor, schoolId);
    const target = await this.findSchoolTarget(schoolId, targetId);
    if (target.request.status !== 'OPEN') {
      throw new BadRequestException('The report request is no longer open');
    }

    return this.prisma.$transaction(async (tx) => {
      const submission =
        target.submissions[0] ||
        (await tx.reportSubmission.create({
          data: {
            requestTargetId: target.id,
            schoolId,
            status: ReportSubmissionStatus.DRAFT,
          },
        }));

      const latestVersion = await tx.reportSubmissionVersion.findFirst({
        where: { submissionId: submission.id },
        orderBy: { version: 'desc' },
      });

      if (
        latestVersion &&
        (latestVersion.status === 'SUBMITTED' || latestVersion.status === 'ACCEPTED')
      ) {
        throw new ConflictException('The latest submission version can no longer be edited');
      }

      let version;
      if (latestVersion?.status === 'DRAFT') {
        version = await tx.reportSubmissionVersion.update({
          where: { id: latestVersion.id },
          data: { payload: dto.payload as Prisma.InputJsonValue },
        });
      } else {
        const nextVersion = (latestVersion?.version || 0) + 1;
        version = await tx.reportSubmissionVersion.create({
          data: {
            submissionId: submission.id,
            version: nextVersion,
            status: ReportSubmissionVersionStatus.DRAFT,
            reference: this.submissionReference(
              target.request.reference,
              schoolId,
              nextVersion,
            ),
            payload: dto.payload as Prisma.InputJsonValue,
          },
        });
      }

      await tx.reportSubmission.update({
        where: { id: submission.id },
        data: { status: ReportSubmissionStatus.DRAFT },
      });
      await tx.reportRequestTarget.update({
        where: { id: target.id },
        data: {
          status: ReportTargetStatus.DRAFT,
          openedAt: target.openedAt || new Date(),
        },
      });
      await this.audit(tx, actor, {
        action: 'REPORT_DRAFT_SAVED',
        entityType: 'REPORT_SUBMISSION_VERSION',
        entityId: version.id,
        scopeType: 'SCHOOL',
        scopeId: schoolId,
        metadata: {
          requestReference: target.request.reference,
          targetId: target.id,
          version: version.version,
        },
      });

      return {
        targetId: target.id,
        requestId: target.requestId,
        status: ReportTargetStatus.DRAFT,
        version,
      };
    });
  }

  async submitTarget(
    schoolId: string,
    targetId: string,
    dto: SubmitReportTargetDto,
    actor: WorkflowActor,
  ) {
    if (!dto.confirm) {
      throw new BadRequestException('Submission must be explicitly confirmed');
    }
    await this.assertSchoolMembership(actor, schoolId);
    const target = await this.findSchoolTarget(schoolId, targetId);
    if (target.request.status !== 'OPEN') {
      throw new BadRequestException('The report request is no longer open');
    }
    const submission = target.submissions[0];
    const version = submission?.versions[0];
    if (!submission || !version) {
      throw new BadRequestException('Save a draft before submitting');
    }
    if (version.status !== 'DRAFT' || submission.status !== 'DRAFT') {
      throw new ConflictException('Only a draft submission can be submitted');
    }
    this.validatePayload(target.request.reportDefinitionVersion.schema, version.payload);

    const submittedAt = new Date();
    const payloadChecksum = checksum(version.payload);

    return this.prisma.$transaction(async (tx) => {
      const updatedVersion = await tx.reportSubmissionVersion.updateMany({
        where: { id: version.id, status: ReportSubmissionVersionStatus.DRAFT },
        data: {
          status: ReportSubmissionVersionStatus.SUBMITTED,
          submittedAt,
          submittedById: actor.id,
          payloadChecksum,
        },
      });
      if (updatedVersion.count !== 1) {
        throw new ConflictException('The draft was changed or already submitted');
      }
      await tx.reportSubmission.update({
        where: { id: submission.id },
        data: { status: ReportSubmissionStatus.SUBMITTED },
      });
      await tx.reportRequestTarget.update({
        where: { id: target.id },
        data: {
          status: ReportTargetStatus.SUBMITTED,
          submittedAt,
          openedAt: target.openedAt || submittedAt,
        },
      });
      await this.audit(tx, actor, {
        action: 'REPORT_TARGET_SUBMITTED',
        entityType: 'REPORT_SUBMISSION_VERSION',
        entityId: version.id,
        scopeType: 'SCHOOL',
        scopeId: schoolId,
        metadata: {
          requestReference: target.request.reference,
          submissionReference: version.reference,
          version: version.version,
          checksum: payloadChecksum,
        },
      });

      return tx.reportSubmissionVersion.findUnique({
        where: { id: version.id },
        include: { submission: true },
      });
    });
  }

  async reviewTarget(
    requestId: string,
    targetId: string,
    dto: ReviewReportTargetDto,
    actor: WorkflowActor,
  ) {
    const target = await this.prisma.reportRequestTarget.findFirst({
      where: { id: targetId, requestId },
      include: {
        school: { select: { id: true, name: true, emisNumber: true } },
        request: {
          include: {
            district: { include: { province: true } },
            reportDefinitionVersion: { include: { reportDefinition: true } },
          },
        },
        submissions: {
          include: {
            versions: { orderBy: { version: 'desc' }, take: 1 },
          },
        },
      },
    });
    if (!target) throw new NotFoundException('Report target was not found');
    if (target.request.status !== 'OPEN') {
      throw new BadRequestException('The report request is no longer open');
    }
    await this.assertDistrictPermission(
      actor,
      target.request.districtId,
      REVIEW_REQUEST_PERMISSION,
    );

    const submission = target.submissions[0];
    const version = submission?.versions[0];
    if (target.status !== 'SUBMITTED' || submission?.status !== 'SUBMITTED' || version?.status !== 'SUBMITTED') {
      throw new BadRequestException('Only a submitted target can be reviewed');
    }

    const notes = dto.notes?.trim();
    if (dto.action === 'RETURN' && !notes) {
      throw new BadRequestException('Returning a submission requires review notes');
    }

    const reviewedAt = new Date();
    const action = dto.action === 'ACCEPT' ? 'ACCEPTED' : 'RETURNED';
    const nextVersionStatus =
      dto.action === 'ACCEPT'
        ? ReportSubmissionVersionStatus.ACCEPTED
        : ReportSubmissionVersionStatus.RETURNED;
    const nextSubmissionStatus =
      dto.action === 'ACCEPT'
        ? ReportSubmissionStatus.ACCEPTED
        : ReportSubmissionStatus.RETURNED;
    const nextTargetStatus =
      dto.action === 'ACCEPT'
        ? ReportTargetStatus.ACCEPTED
        : ReportTargetStatus.RETURNED;

    return this.prisma.$transaction(async (tx) => {
      const updatedVersion = await tx.reportSubmissionVersion.updateMany({
        where: { id: version.id, status: ReportSubmissionVersionStatus.SUBMITTED },
        data: { status: nextVersionStatus },
      });
      if (updatedVersion.count !== 1) {
        throw new ConflictException('The submission was already reviewed or changed');
      }
      await tx.reportSubmission.update({
        where: { id: submission.id },
        data: { status: nextSubmissionStatus },
      });
      await tx.reportRequestTarget.update({
        where: { id: target.id },
        data: {
          status: nextTargetStatus,
          ...(dto.action === 'ACCEPT'
            ? { acceptedAt: reviewedAt }
            : { returnedAt: reviewedAt }),
        },
      });
      const reviewAction = await tx.reportReviewAction.create({
        data: {
          requestTargetId: target.id,
          submissionVersionId: version.id,
          reviewerId: actor.id,
          action,
          notes,
        },
      });

      let approval = null;
      if (dto.action === 'ACCEPT') {
        const snapshot = {
          request: {
            id: target.request.id,
            reference: target.request.reference,
            title: target.request.title,
            periodLabel: target.request.periodLabel,
            periodStart: target.request.periodStart,
            periodEnd: target.request.periodEnd,
            dueAt: target.request.dueAt,
          },
          report: {
            code: target.request.reportDefinitionVersion.reportDefinition.code,
            name: target.request.reportDefinitionVersion.reportDefinition.name,
            versionId: target.request.reportDefinitionVersion.id,
            version: target.request.reportDefinitionVersion.version,
          },
          school: {
            id: target.school.id,
            name: target.school.name,
            emisNumber: target.school.emisNumber,
          },
          submission: {
            id: submission.id,
            version: version.version,
            reference: version.reference,
            payloadChecksum: version.payloadChecksum,
          },
          reviewer: { id: actor.id },
          reviewedAt,
          acceptedAt: reviewedAt,
          payload: version.payload,
        };
        const snapshotChecksum = checksum(snapshot);
        approval = await tx.reportApprovalSnapshot.create({
          data: {
            submissionVersionId: version.id,
            requestTargetId: target.id,
            schoolId: target.school.id,
            reviewerId: actor.id,
            snapshot: snapshot as Prisma.InputJsonValue,
            checksum: snapshotChecksum,
          },
        });
      }

      await this.audit(tx, actor, {
        action:
          dto.action === 'ACCEPT'
            ? 'REPORT_TARGET_ACCEPTED'
            : 'REPORT_TARGET_RETURNED',
        entityType: 'REPORT_SUBMISSION_VERSION',
        entityId: version.id,
        scopeType: 'DISTRICT',
        scopeId: target.request.districtId,
        metadata: {
          requestReference: target.request.reference,
          submissionReference: version.reference,
          version: version.version,
          notes: notes || null,
          approvalSnapshotId: approval?.id || null,
        },
      });

      return { targetStatus: nextTargetStatus, reviewAction, approvalSnapshot: approval };
    });
  }

  private async findSchoolTarget(schoolId: string, targetId: string) {
    const target = await this.prisma.reportRequestTarget.findFirst({
      where: { id: targetId, schoolId },
      include: {
        school: { select: { id: true, name: true, emisNumber: true } },
        request: {
          include: {
            district: true,
            reportDefinitionVersion: {
              include: { reportDefinition: true, workflowVersion: true },
            },
          },
        },
        submissions: {
          include: {
            versions: { orderBy: { version: 'desc' }, take: 1 },
          },
        },
      },
    });
    if (!target) throw new NotFoundException('Report target was not found');
    return target;
  }

  private validatePayload(schema: Prisma.JsonValue, payload: Prisma.JsonValue) {
    if (
      payload === null ||
      typeof payload !== 'object' ||
      Array.isArray(payload)
    ) {
      throw new BadRequestException('Submission payload must be a JSON object');
    }
    const document = schema as Record<string, unknown> | null;
    const fields = Array.isArray(document?.fields) ? document.fields : [];
    const requiredKeys = new Set<string>(
      Array.isArray(document?.required)
        ? document.required.filter((key): key is string => typeof key === 'string')
        : [],
    );
    for (const field of fields) {
      if (field && typeof field === 'object') {
        const definition = field as Record<string, unknown>;
        if (definition.required === true && typeof definition.key === 'string') {
          requiredKeys.add(definition.key);
        }
      }
    }
    const values = payload as Record<string, unknown>;
    const missing = Array.from(requiredKeys).filter(
      (key) => values[key] === undefined || values[key] === null || values[key] === '',
    );
    if (missing.length > 0) {
      throw new BadRequestException(`Missing required report fields: ${missing.join(', ')}`);
    }
  }

  private async assertDistrictPermission(
    actor: WorkflowActor,
    districtId: string,
    permission: string,
  ) {
    if (actor.isSuperAdmin) return;
    await this.districtPlatform.assertCanAccessScope(
      actor.id,
      { districtId },
      permission,
    );
  }

  private async permittedDistrictIds(
    actor: WorkflowActor,
    permission: string,
  ): Promise<string[] | null> {
    if (actor.isSuperAdmin) return null;
    const scope = await this.districtPlatform.resolveAdministrativeScope(actor.id);
    const districtIds = new Set<string>();
    for (const assignment of scope.assignments) {
      if (assignment.permissions.some((grant) => grant.permission === permission)) {
        const districtId = assignment.office.organisation.districtId;
        if (districtId) districtIds.add(districtId);
      }
    }
    for (const delegation of scope.delegations) {
      if (delegation.permission === permission) {
        const districtId = delegation.office.organisation.districtId;
        if (districtId) districtIds.add(districtId);
      }
    }
    return Array.from(districtIds);
  }

  private async assertSchoolMembership(actor: WorkflowActor, schoolId: string) {
    const user = await this.prisma.user.findFirst({
      where: {
        id: actor.id,
        OR: [{ schoolId }, { schoolUsers: { some: { schoolId } } }],
      },
      select: { id: true },
    });
    if (!user) throw new ForbiddenException('User is not a member of this school');
  }

  private requestReference(districtCode: string) {
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const random = randomBytes(3).toString('hex').toUpperCase();
    return `REQ-${districtCode.trim().toUpperCase()}-${date}-${random}`;
  }

  private submissionReference(requestReference: string, schoolId: string, version: number) {
    return `SUB-${requestReference}-${schoolId.slice(0, 8).toUpperCase()}-V${version}`;
  }

  private async audit(
    tx: Prisma.TransactionClient,
    actor: WorkflowActor,
    event: {
      action: string;
      entityType: string;
      entityId: string;
      scopeType: string;
      scopeId: string;
      metadata: Record<string, unknown>;
    },
  ) {
    await tx.administrativeAuditEvent.create({
      data: {
        actorUserId: actor.id,
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId,
        scopeType: event.scopeType,
        scopeId: event.scopeId,
        metadata: event.metadata as Prisma.InputJsonValue,
        ipAddress: actor.ip,
        userAgent: actor.userAgent,
      },
    });
  }
}
