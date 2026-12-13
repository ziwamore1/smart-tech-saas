import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { DistrictPlatformService } from './district-platform.service';
import {
  CreateDataCatalogueEntryDto,
  CreateDataMappingDto,
  DATA_SNAPSHOT_CATEGORIES,
  GenerateDataSnapshotDto,
  ReviewDataSnapshotDto,
} from './dto/data-exchange.dto';

type DataExchangeActor = {
  id: string;
  isSuperAdmin?: boolean;
  ip?: string;
  userAgent?: string;
};

type SnapshotFinding = {
  severity: 'INFO' | 'WARNING' | 'ERROR';
  code: string;
  message: string;
  details?: Record<string, unknown>;
};

type SnapshotBuild = {
  payload: Record<string, unknown>;
  freshness: Array<{
    sourceModule: string;
    sourceUpdatedAt: Date | null;
    details?: Record<string, unknown>;
  }>;
  findings: SnapshotFinding[];
};

const FRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const APPROVED_ACADEMIC_STATUSES = ['VERIFIED', 'PUBLISHED', 'LOCKED'] as const;

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  return `{${Object.keys(value as Record<string, unknown>)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`)
    .join(',')}}`;
}

function round(value: number | null | undefined): number | null {
  return value === null || value === undefined ? null : Math.round(value * 100) / 100;
}

@Injectable()
export class DataExchangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly districtPlatform: DistrictPlatformService,
  ) {}

  async listCatalogue() {
    return this.prisma.dataCatalogueEntry.findMany({
      orderBy: [{ category: 'asc' }, { code: 'asc' }],
      include: {
        mappings: {
          where: { isActive: true },
          orderBy: { sourceField: 'asc' },
        },
      },
    });
  }

  async getCatalogueEntry(code: string) {
    const entry = await this.prisma.dataCatalogueEntry.findUnique({
      where: { code: this.normalizeCode(code) },
      include: {
        mappings: {
          orderBy: { sourceField: 'asc' },
        },
      },
    });
    if (!entry) throw new NotFoundException(`Data catalogue entry ${code} was not found`);
    return entry;
  }

  async createCatalogueEntry(dto: CreateDataCatalogueEntryDto, actor: DataExchangeActor) {
    const code = this.normalizeCode(dto.code);
    const category = this.normalizeCode(dto.category);
    this.assertSupportedCategory(code);
    if (code !== category) {
      throw new BadRequestException('Catalogue code must match its category for the built-in adapter');
    }

    const existing = await this.prisma.dataCatalogueEntry.findUnique({ where: { code } });
    if (existing) throw new BadRequestException(`Data catalogue entry ${code} already exists`);

    const entry = await this.prisma.dataCatalogueEntry.create({
      data: {
        code,
        name: dto.name.trim(),
        category,
        description: dto.description?.trim(),
        sourceModule: dto.sourceModule.trim(),
        sourceModel: dto.sourceModel?.trim(),
        sensitivity: (dto.sensitivity || 'INTERNAL').toUpperCase(),
        version: dto.version?.trim() || '1.0',
      },
    });

    await this.audit(actor, 'DATA_CATALOGUE_ENTRY_CREATED', 'DATA_CATALOGUE_ENTRY', entry.id, 'CATALOGUE', entry.id, {
      code: entry.code,
      category: entry.category,
    });
    return entry;
  }

  async createMapping(code: string, dto: CreateDataMappingDto, actor: DataExchangeActor) {
    const entry = await this.getCatalogueEntry(code);
    const existing = await this.prisma.dataMapping.findUnique({
      where: {
        catalogueEntryId_sourceField: {
          catalogueEntryId: entry.id,
          sourceField: dto.sourceField.trim(),
        },
      },
    });
    if (existing) throw new BadRequestException(`Mapping for ${dto.sourceField} already exists`);

    const mapping = await this.prisma.dataMapping.create({
      data: {
        catalogueEntryId: entry.id,
        sourceField: dto.sourceField.trim(),
        targetField: dto.targetField.trim(),
        transformation: dto.transformation?.trim(),
      },
    });

    await this.audit(actor, 'DATA_MAPPING_CREATED', 'DATA_MAPPING', mapping.id, 'CATALOGUE', entry.id, {
      code: entry.code,
      sourceField: mapping.sourceField,
      targetField: mapping.targetField,
    });
    return mapping;
  }

  async generateSchoolSnapshot(
    schoolId: string,
    dto: GenerateDataSnapshotDto,
    actor: DataExchangeActor,
  ) {
    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    if (Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime())) {
      throw new BadRequestException('Reporting period dates are invalid');
    }
    if (periodStart.getTime() > periodEnd.getTime()) {
      throw new BadRequestException('Reporting period start cannot be after the end');
    }

    const category = this.assertSupportedCategory(dto.category);
    const { school, assignment } = await this.loadSchoolScope(schoolId, actor);

    if (category === 'ACADEMIC_AGGREGATE' && !dto.termId) {
      throw new BadRequestException('ACADEMIC_AGGREGATE snapshots require a termId');
    }

    const catalogueEntry = await this.prisma.dataCatalogueEntry.findUnique({
      where: { code: category },
    });
    if (!catalogueEntry || !catalogueEntry.isActive) {
      throw new NotFoundException(
        `Data catalogue entry ${category} is not configured; seed the catalogue before generating snapshots`,
      );
    }

    const term = dto.termId ? await this.loadTermForSchool(dto.termId, schoolId) : null;
    let academicYearId = dto.academicYearId || term?.academicYearId || null;
    if (term && dto.academicYearId && dto.academicYearId !== term.academicYearId) {
      throw new BadRequestException('The supplied academic year does not match the selected term');
    }
    if (academicYearId) {
      await this.assertAcademicYearBelongsToSchool(academicYearId, schoolId);
    }
    if (term) academicYearId = term.academicYearId;

    const build = await this.buildSnapshotPayload({
      school,
      assignment,
      category: category,
      periodStart,
      periodEnd,
      academicYearId,
      term,
    });

    const checksum = createHash('sha256').update(stableStringify(build.payload)).digest('hex');
    const maxVersion = await this.prisma.dataSnapshot.aggregate({
      where: {
        schoolId,
        category: category,
        reportingPeriodStart: periodStart,
        reportingPeriodEnd: periodEnd,
      },
      _max: { version: true },
    });
    const version = (maxVersion._max.version || 0) + 1;
    const now = new Date();

    const provenance: Prisma.InputJsonValue = {
      adapterVersion: '1.0',
      catalogueVersion: catalogueEntry.version,
      generatedAt: now.toISOString(),
      generatedById: actor.id,
      sourceModules: this.unique(
        build.freshness.map((item) => item.sourceModule).concat(catalogueEntry.sourceModule),
      ),
      filters: {
        schoolId,
        category: category,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        academicYearId,
        termId: dto.termId || null,
      },
      schoolAssignmentId: assignment?.id || null,
      districtId: assignment?.districtId || null,
    };

    const snapshot = await this.prisma.$transaction(async (tx) => {
      const created = await tx.dataSnapshot.create({
        data: {
          catalogueEntryId: catalogueEntry.id,
          schoolId,
          category: category,
          reportingPeriodStart: periodStart,
          reportingPeriodEnd: periodEnd,
          academicYearId,
          termId: dto.termId || null,
          sourceExtractedAt: now,
          version,
          checksum,
          payload: build.payload as Prisma.InputJsonValue,
          provenance,
          notes: dto.notes?.trim(),
          createdById: actor.id,
          freshnessRecords: {
            create: build.freshness.map((item) => {
              const ageSeconds = item.sourceUpdatedAt
                ? Math.max(0, Math.floor((now.getTime() - item.sourceUpdatedAt.getTime()) / 1000))
                : null;
              return {
                sourceModule: item.sourceModule,
                sourceUpdatedAt: item.sourceUpdatedAt,
                status: !item.sourceUpdatedAt
                  ? 'UNKNOWN'
                  : ageSeconds !== null && ageSeconds * 1000 <= FRESH_WINDOW_MS
                    ? 'FRESH'
                    : 'STALE',
                ageSeconds,
                details: (item.details || {}) as Prisma.InputJsonValue,
              };
            }),
          },
          qualityFindings: {
            create: build.findings.map((finding) => ({
              severity: finding.severity,
              code: finding.code,
              message: finding.message,
              details: (finding.details || {}) as Prisma.InputJsonValue,
            })),
          },
        },
        include: {
          catalogueEntry: true,
          freshnessRecords: true,
          qualityFindings: true,
        },
      });

      await tx.administrativeAuditEvent.create({
        data: {
          actorUserId: actor.id,
          action: 'DATA_SNAPSHOT_GENERATED',
          entityType: 'DATA_SNAPSHOT',
          entityId: created.id,
          scopeType: 'SCHOOL',
          scopeId: schoolId,
          metadata: {
            category: created.category,
            version: created.version,
            checksum: created.checksum,
            freshness: created.freshnessRecords.map((item) => item.status),
            qualityFindings: created.qualityFindings.length,
          } as Prisma.InputJsonValue,
          ipAddress: actor.ip,
          userAgent: actor.userAgent,
        },
      });

      return created;
    });

    return snapshot;
  }

  async listSchoolSnapshots(
    schoolId: string,
    query: { category?: string; termId?: string; page?: string; limit?: string },
    actor: DataExchangeActor,
  ) {
    await this.loadSchoolScope(schoolId, actor);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
    const where: Prisma.DataSnapshotWhereInput = { schoolId };
    if (query.category) {
      where.category = this.assertSupportedCategory(query.category);
    }
    if (query.termId) where.termId = query.termId;

    const [items, total] = await Promise.all([
      this.prisma.dataSnapshot.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          catalogueEntry: { select: { code: true, name: true, version: true } },
          freshnessRecords: { orderBy: { checkedAt: 'desc' }, take: 3 },
          qualityFindings: {
            where: { resolvedAt: null },
            orderBy: { createdAt: 'desc' },
          },
        },
      }),
      this.prisma.dataSnapshot.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async getSnapshot(snapshotId: string, actor: DataExchangeActor) {
    const snapshot = await this.prisma.dataSnapshot.findUnique({
      where: { id: snapshotId },
      include: {
        catalogueEntry: true,
        freshnessRecords: { orderBy: { checkedAt: 'desc' } },
        qualityFindings: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!snapshot) throw new NotFoundException('Data snapshot was not found');
    await this.loadSchoolScope(snapshot.schoolId, actor);
    return snapshot;
  }

  async reviewSnapshot(snapshotId: string, dto: ReviewDataSnapshotDto, actor: DataExchangeActor) {
    if (!actor.isSuperAdmin) throw new ForbiddenException('Only SuperAdmin can verify data snapshots');

    const snapshot = await this.prisma.dataSnapshot.findUnique({ where: { id: snapshotId } });
    if (!snapshot) throw new NotFoundException('Data snapshot was not found');

    const updated = await this.prisma.dataSnapshot.update({
      where: { id: snapshotId },
      data: {
        verificationStatus: dto.verificationStatus,
        ...(dto.notes !== undefined ? { notes: dto.notes.trim() } : {}),
      },
      include: { catalogueEntry: true, freshnessRecords: true, qualityFindings: true },
    });

    await this.audit(
      actor,
      'DATA_SNAPSHOT_REVIEWED',
      'DATA_SNAPSHOT',
      snapshotId,
      'SCHOOL',
      snapshot.schoolId,
      {
        verificationStatus: dto.verificationStatus,
        notes: dto.notes || null,
      },
    );
    return updated;
  }

  private async buildSnapshotPayload(input: {
    school: Awaited<ReturnType<DataExchangeService['loadSchoolScope']>>['school'];
    assignment: Awaited<ReturnType<DataExchangeService['loadSchoolScope']>>['assignment'];
    category: (typeof DATA_SNAPSHOT_CATEGORIES)[number];
    periodStart: Date;
    periodEnd: Date;
    academicYearId: string | null;
    term: Awaited<ReturnType<DataExchangeService['loadTermForSchool']>> | null;
  }): Promise<SnapshotBuild> {
    const { school, assignment, category, periodStart, periodEnd, academicYearId, term } = input;

    if (category === 'SCHOOL_PROFILE') {
      return {
        payload: {
          reportingPeriod: { start: periodStart, end: periodEnd },
          school: {
            id: school.id,
            name: school.name,
            emisNumber: school.emisNumber,
            registrationNumber: school.registrationNumber,
            institutionType: school.institutionType?.name || null,
            locationType: school.locationType,
            schoolType: school.schoolType,
            runningAgency: school.runningAgency,
            capacity: school.capacity,
            isActive: school.isActive,
            legacyLocation: {
              district: school.district,
              province: school.province,
              constituency: school.constituency,
              ward: school.ward,
              zone: school.zone,
            },
          },
          administrativeAssignment: assignment
            ? {
                id: assignment.id,
                districtId: assignment.districtId,
                districtName: assignment.district.name,
                provinceId: assignment.district.provinceId,
                provinceName: assignment.district.province.name,
                zoneId: assignment.zoneId,
                verificationStatus: assignment.verificationStatus,
                effectiveFrom: assignment.effectiveFrom,
              }
            : null,
        },
        freshness: [
          {
            sourceModule: 'school',
            sourceUpdatedAt: assignment?.updatedAt || null,
            details: { assignmentId: assignment?.id || null },
          },
        ],
        findings: [
          ...(!assignment
            ? [
                {
                  severity: 'WARNING' as const,
                  code: 'SCHOOL_UNASSIGNED',
                  message: 'School has no active administrative assignment',
                },
              ]
            : []),
          ...(!school.emisNumber
            ? [
                {
                  severity: 'WARNING' as const,
                  code: 'MISSING_EMIS_NUMBER',
                  message: 'School profile is missing an EMIS number',
                },
              ]
            : []),
        ],
      };
    }

    if (category === 'ENROLLMENT') {
      const where: Prisma.EnrollmentWhereInput = { schoolId: school.id };
      if (academicYearId) where.academicYearId = academicYearId;
      const [byStatus, byClass, activeStudents] = await Promise.all([
        this.prisma.enrollment.groupBy({
          by: ['status'],
          where,
          _count: { _all: true },
        }),
        this.prisma.enrollment.groupBy({
          by: ['classId'],
          where,
          _count: { _all: true },
        }),
        this.prisma.student.count({
          where: { schoolId: school.id, deletedAt: null, status: 'ACTIVE' },
        }),
      ]);
      const classIds = byClass.map((row) => row.classId);
      const classes = classIds.length
        ? await this.prisma.class.findMany({
            where: { id: { in: classIds } },
            select: { id: true, name: true },
          })
        : [];
      const classNames = new Map(classes.map((row) => [row.id, row.name]));
      const total = byStatus.reduce((sum, row) => sum + row._count._all, 0);

      return {
        payload: {
          reportingPeriod: { start: periodStart, end: periodEnd },
          academicYearId,
          totalEnrollments: total,
          activeStudents,
          byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
          byClass: byClass.map((row) => ({
            classId: row.classId,
            className: classNames.get(row.classId) || null,
            count: row._count._all,
          })),
        },
        freshness: [{ sourceModule: 'enrollment', sourceUpdatedAt: null }],
        findings: total === 0
          ? [{ severity: 'WARNING', code: 'NO_ENROLLMENT_DATA', message: 'No enrollment records matched the reporting period' }]
          : [],
      };
    }

    if (category === 'ATTENDANCE') {
      const where: Prisma.AttendanceWhereInput = {
        schoolId: school.id,
        date: { gte: periodStart, lte: periodEnd },
      };
      const [aggregate, byStatus, byStudent, latest] = await Promise.all([
        this.prisma.attendance.aggregate({
          where,
          _count: { _all: true },
          _min: { date: true },
          _max: { date: true },
        }),
        this.prisma.attendance.groupBy({
          by: ['status'],
          where,
          _count: { _all: true },
        }),
        this.prisma.attendance.groupBy({
          by: ['studentId'],
          where,
        }),
        this.prisma.attendance.aggregate({
          where,
          _max: { updatedAt: true },
        }),
      ]);
      const total = aggregate._count._all;

      return {
        payload: {
          reportingPeriod: { start: periodStart, end: periodEnd },
          totalRecords: total,
          distinctStudents: byStudent.length,
          byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
          coverage: {
            firstRecordDate: aggregate._min.date,
            lastRecordDate: aggregate._max.date,
          },
        },
        freshness: [
          {
            sourceModule: 'attendance',
            sourceUpdatedAt: latest._max.updatedAt,
            details: { firstRecordDate: aggregate._min.date, lastRecordDate: aggregate._max.date },
          },
        ],
        findings: total === 0
          ? [{ severity: 'WARNING', code: 'NO_ATTENDANCE_DATA', message: 'No attendance records matched the reporting period' }]
          : [],
      };
    }

    if (category === 'STAFF_AGGREGATE') {
      const [teacherTotal, byGender, byStaffType, hrTotal, hrByStatus, latestHr] = await Promise.all([
        this.prisma.teacher.count({ where: { schoolId: school.id } }),
        this.prisma.teacher.groupBy({
          by: ['gender'],
          where: { schoolId: school.id },
          _count: { _all: true },
        }),
        this.prisma.teacher.groupBy({
          by: ['staffType'],
          where: { schoolId: school.id },
          _count: { _all: true },
        }),
        this.prisma.staffHrProfile.count({ where: { schoolId: school.id } }),
        this.prisma.staffHrProfile.groupBy({
          by: ['employmentStatus'],
          where: { schoolId: school.id },
          _count: { _all: true },
        }),
        this.prisma.staffHrProfile.aggregate({
          where: { schoolId: school.id },
          _max: { updatedAt: true },
        }),
      ]);

      return {
        payload: {
          reportingPeriod: { start: periodStart, end: periodEnd },
          teacherRegister: {
            total: teacherTotal,
            byGender: byGender.map((row) => ({ gender: row.gender, count: row._count._all })),
            byStaffType: byStaffType.map((row) => ({ staffType: row.staffType, count: row._count._all })),
          },
          hrProfiles: {
            total: hrTotal,
            byEmploymentStatus: hrByStatus.map((row) => ({
              employmentStatus: row.employmentStatus,
              count: row._count._all,
            })),
          },
        },
        freshness: [
          {
            sourceModule: 'staff',
            sourceUpdatedAt: latestHr._max.updatedAt,
            details: { teacherRegisterTotal: teacherTotal, hrProfileTotal: hrTotal },
          },
        ],
        findings: teacherTotal === 0
          ? [{ severity: 'WARNING', code: 'NO_STAFF_DATA', message: 'No staff records were found for this school' }]
          : [],
      };
    }

    const termId = term?.id;
    if (!termId) throw new BadRequestException('ACADEMIC_AGGREGATE snapshots require a valid term');
    const where: Prisma.ComputedResultWhereInput = {
      schoolId: school.id,
      termId,
      status: { in: [...APPROVED_ACADEMIC_STATUSES] },
    };
    const [aggregate, bySubject, byGrade, byStudent, resultSheets, latest] = await Promise.all([
      this.prisma.computedResult.aggregate({
        where,
        _count: { _all: true },
        _avg: { finalPercentage: true },
      }),
      this.prisma.computedResult.groupBy({
        by: ['subjectId'],
        where,
        _count: { _all: true },
        _avg: { finalPercentage: true },
      }),
      this.prisma.computedResult.groupBy({
        by: ['finalGrade'],
        where,
        _count: { _all: true },
      }),
      this.prisma.computedResult.groupBy({
        by: ['studentId'],
        where,
      }),
      this.prisma.resultSheet.groupBy({
        by: ['status'],
        where: { schoolId: school.id, termId },
        _count: { _all: true },
      }),
      this.prisma.computedResult.aggregate({
        where,
        _max: { updatedAt: true, verifiedAt: true },
      }),
    ]);
    const subjectIds = bySubject.map((row) => row.subjectId);
    const subjects = subjectIds.length
      ? await this.prisma.subject.findMany({
          where: { id: { in: subjectIds } },
          select: { id: true, name: true, code: true },
        })
      : [];
    const subjectNames = new Map(subjects.map((row) => [row.id, row]));

    return {
      payload: {
        reportingPeriod: { start: periodStart, end: periodEnd },
        term: { id: term.id, name: term.name, academicYearId: term.academicYearId },
        approvedStatuses: [...APPROVED_ACADEMIC_STATUSES],
        totalComputedResults: aggregate._count._all,
        distinctStudents: byStudent.length,
        averageFinalPercentage: round(aggregate._avg.finalPercentage),
        bySubject: bySubject.map((row) => ({
          subjectId: row.subjectId,
          subjectName: subjectNames.get(row.subjectId)?.name || null,
          subjectCode: subjectNames.get(row.subjectId)?.code || null,
          count: row._count._all,
          averageFinalPercentage: round(row._avg.finalPercentage),
        })),
        byGrade: byGrade.map((row) => ({ finalGrade: row.finalGrade, count: row._count._all })),
        resultSheetsByStatus: resultSheets.map((row) => ({
          status: row.status,
          count: row._count._all,
        })),
      },
      freshness: [
        {
          sourceModule: 'academic',
          sourceUpdatedAt: latest._max.verifiedAt || latest._max.updatedAt,
          details: { termId },
        },
      ],
      findings: aggregate._count._all === 0
        ? [
            {
              severity: 'WARNING',
              code: 'NO_VERIFIED_ACADEMIC_DATA',
              message: 'No verified, published or locked computed results were found for the term',
            },
          ]
        : [],
    };
  }

  private async loadSchoolScope(schoolId: string, actor: DataExchangeActor) {
    const now = new Date();
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        emisNumber: true,
        registrationNumber: true,
        isActive: true,
        district: true,
        province: true,
        constituency: true,
        ward: true,
        zone: true,
        locationType: true,
        schoolType: true,
        runningAgency: true,
        capacity: true,
        institutionType: { select: { name: true } },
        administrativeAssignments: {
          where: {
            status: 'ACTIVE',
            effectiveFrom: { lte: now },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }],
          },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
          select: {
            id: true,
            districtId: true,
            zoneId: true,
            verificationStatus: true,
            effectiveFrom: true,
            updatedAt: true,
            district: {
              select: {
                id: true,
                name: true,
                provinceId: true,
                province: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!school) throw new NotFoundException('School was not found');
    const assignment = school.administrativeAssignments[0] || null;

    if (!actor.isSuperAdmin) {
      if (!assignment) {
        throw new ForbiddenException('School has no active administrative assignment');
      }
      await this.districtPlatform.assertCanAccessScope(
        actor.id,
        {
          provinceId: assignment.district.provinceId,
          districtId: assignment.districtId,
        },
        'DATA_EXCHANGE_READ',
      );
    }

    return { school, assignment };
  }

  private async loadTermForSchool(termId: string, schoolId: string) {
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      select: {
        id: true,
        name: true,
        academicYearId: true,
        academicYear: { select: { schoolId: true } },
      },
    });
    if (!term) throw new NotFoundException('Term was not found');
    if (term.academicYear.schoolId !== schoolId) {
      throw new BadRequestException('Term does not belong to the selected school');
    }
    return term;
  }

  private async assertAcademicYearBelongsToSchool(academicYearId: string, schoolId: string) {
    const year = await this.prisma.academicYear.findUnique({
      where: { id: academicYearId },
      select: { id: true, schoolId: true },
    });
    if (!year) throw new NotFoundException('Academic year was not found');
    if (year.schoolId !== schoolId) {
      throw new BadRequestException('Academic year does not belong to the selected school');
    }
  }

  private assertSupportedCategory(value: string): (typeof DATA_SNAPSHOT_CATEGORIES)[number] {
    const category = this.normalizeCode(value);
    if (!DATA_SNAPSHOT_CATEGORIES.includes(category as (typeof DATA_SNAPSHOT_CATEGORIES)[number])) {
      throw new BadRequestException(`Unsupported data exchange category ${value}`);
    }
    return category as (typeof DATA_SNAPSHOT_CATEGORIES)[number];
  }

  private normalizeCode(value: string) {
    return value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  }

  private unique(values: string[]) {
    return Array.from(new Set(values.filter(Boolean)));
  }

  private async audit(
    actor: DataExchangeActor,
    action: string,
    entityType: string,
    entityId: string,
    scopeType: string,
    scopeId: string,
    metadata: Record<string, unknown>,
  ) {
    await this.prisma.administrativeAuditEvent.create({
      data: {
        actorUserId: actor.id,
        action,
        entityType,
        entityId,
        scopeType,
        scopeId,
        metadata: metadata as Prisma.InputJsonValue,
        ipAddress: actor.ip,
        userAgent: actor.userAgent,
      },
    });
  }
}
