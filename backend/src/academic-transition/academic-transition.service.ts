import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  AcademicTransitionStatus,
  EnrollmentStatus,
  Prisma,
  PromotionOutcome,
  PromotionType,
  StudentStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdmissionNumberService } from '../admission-number/admission-number.service';

export type TransitionActor = { id?: string; email?: string };

export type TransitionOptions = {
  graduationEnabled?: boolean;
  requireResultsForGraduation?: boolean;
  includeInactive?: boolean;
  includeWithdrawn?: boolean;
  includeSuspended?: boolean;
  includeTransferred?: boolean;
  graduationDate?: string;
  effectiveDate?: string;
  repeatStudentIds?: string[];
  classIds?: string[];
  excludeStudentIds?: string[];
  reason?: string;
};

type ManualAction = 'PROMOTE' | 'REPEAT' | 'GRADUATE' | 'EXCLUDE';

type PreviewItem = {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  studentStatus: StudentStatus;
  enrollmentStatus?: EnrollmentStatus | null;
  fromClassId?: string | null;
  fromClassName?: string | null;
  toClassId?: string | null;
  toClassName?: string | null;
  outcome: PromotionOutcome;
  eligible: boolean;
  reason: string;
  warnings: string[];
  curriculumPathway?: string | null;
  alreadyProcessed?: boolean;
  existingPromotionId?: string | null;
  hasTargetEnrollment?: boolean;
  promotionType?: PromotionType;
};

type PreviewResult = {
  fromAcademicYearId: string;
  toAcademicYearId: string;
  generatedAt: string;
  summary: {
    totalStudents: number;
    eligibleCount: number;
    promotedCount: number;
    repeatedCount: number;
    graduatedCount: number;
    excludedCount: number;
    reviewCount: number;
    alreadyProcessedCount: number;
  };
  progression: Array<{
    classId: string;
    className: string;
    order: number;
    progressionGroup: string | null;
    levelTypeId: string;
    levelTypeName: string | null;
    isFinalClass: boolean;
    nextClassId: string | null;
    nextClassName: string | null;
    destination: 'CLASS' | 'GRADUATION' | 'REVIEW';
    reason: string;
  }>;
  items: PreviewItem[];
};

type ProgressEntry = {
  destination: 'CLASS' | 'GRADUATION' | 'REVIEW';
  nextClassId: string | null;
  nextClassName: string | null;
  reason: string;
  curriculumPathway: string | null;
};

const DEFAULT_CHUNK_SIZE = 100;

export function resolveClassProgression(classes: any[]): Map<string, ProgressEntry> {
  const byId = new Map<string, any>(classes.map((c) => [c.id, c]));
  const groupKey = (c: any) =>
    c.progressionGroup && String(c.progressionGroup).trim()
      ? `group:${String(c.progressionGroup).trim()}`
      : `level:${c.levelTypeId}`;

  const result = new Map<string, ProgressEntry>();

  for (const cls of classes) {
    const pathway = cls.progressionGroup?.trim?.() || cls.levelType?.name || null;

    if (cls.nextClassId) {
      const next = byId.get(cls.nextClassId);
      if (!next || next.schoolId !== cls.schoolId) {
        result.set(cls.id, {
          destination: 'REVIEW',
          nextClassId: null,
          nextClassName: null,
          reason: 'Configured next class is invalid or belongs to another school',
          curriculumPathway: pathway,
        });
        continue;
      }

      // Walk the explicit chain to detect cycles.
      const visited = new Set<string>([cls.id]);
      let cursor: any = next;
      let cycle = false;
      while (cursor) {
        if (visited.has(cursor.id)) {
          cycle = true;
          break;
        }
        visited.add(cursor.id);
        cursor = cursor.nextClassId ? byId.get(cursor.nextClassId) : null;
        if (cursor && cursor.schoolId !== cls.schoolId) cursor = null;
      }
      if (cycle) {
        result.set(cls.id, {
          destination: 'REVIEW',
          nextClassId: null,
          nextClassName: null,
          reason: 'Circular class progression configuration detected',
          curriculumPathway: pathway,
        });
        continue;
      }

      result.set(cls.id, {
        destination: 'CLASS',
        nextClassId: next.id,
        nextClassName: next.name,
        reason: `Configured progression to ${next.name}`,
        curriculumPathway: pathway,
      });
      continue;
    }

    if (cls.isFinalClass) {
      result.set(cls.id, {
        destination: 'GRADUATION',
        nextClassId: null,
        nextClassName: null,
        reason: 'Final class configured for graduation',
        curriculumPathway: pathway,
      });
      continue;
    }

    const group = classes
      .filter((c) => groupKey(c) === groupKey(cls))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(String(b.name)));
    const orderCounts = new Map<number, number>();
    for (const member of group) {
      const order = member.order ?? 0;
      orderCounts.set(order, (orderCounts.get(order) ?? 0) + 1);
    }
    const duplicateOrder = [...orderCounts.entries()].find(([, count]) => count > 1)?.[0];
    if (duplicateOrder !== undefined) {
      result.set(cls.id, {
        destination: 'REVIEW',
        nextClassId: null,
        nextClassName: null,
        reason: `Progression order ${duplicateOrder} is shared by multiple classes; configure nextClassId or progressionGroup to avoid ambiguous promotion`,
        curriculumPathway: pathway,
      });
      continue;
    }
    const index = group.findIndex((c) => c.id === cls.id);
    const next = index >= 0 ? group[index + 1] : undefined;
    if (next) {
      result.set(cls.id, {
        destination: 'CLASS',
        nextClassId: next.id,
        nextClassName: next.name,
        reason: `Next class by progression order to ${next.name}`,
        curriculumPathway: pathway,
      });
    } else {
      result.set(cls.id, {
        destination: 'REVIEW',
        nextClassId: null,
        nextClassName: null,
        reason: 'No next class or graduation configuration exists for this class',
        curriculumPathway: pathway,
      });
    }
  }

  return result;
}

@Injectable()
export class AcademicTransitionService {
  private readonly logger = new Logger(AcademicTransitionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly admissionNumber: AdmissionNumberService,
  ) {}

  // ---------------------------------------------------------------------------
  // Validation and shared helpers
  // ---------------------------------------------------------------------------

  private async assertAcademicYears(fromAcademicYearId: string, toAcademicYearId: string, schoolId: string) {
    if (!fromAcademicYearId || !toAcademicYearId) {
      throw new BadRequestException('Both previous and new academic years are required');
    }
    if (fromAcademicYearId === toAcademicYearId) {
      throw new BadRequestException('Previous and new academic years must be different');
    }
    const years = await this.prisma.academicYear.findMany({
      where: { id: { in: [fromAcademicYearId, toAcademicYearId] } },
    });
    const from = years.find((y) => y.id === fromAcademicYearId);
    const to = years.find((y) => y.id === toAcademicYearId);
    if (!from || from.schoolId !== schoolId) throw new NotFoundException('Previous academic year not found');
    if (!to || to.schoolId !== schoolId) throw new NotFoundException('New academic year not found');
    if (to.startDate.getTime() < from.startDate.getTime()) {
      throw new BadRequestException('The new academic year must start after the previous academic year');
    }
    return { from, to };
  }

  private async loadClasses(schoolId: string) {
    return this.prisma.class.findMany({
      where: { schoolId },
      include: { levelType: { select: { id: true, name: true } } },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
    });
  }

  private normalizeOptions(options: TransitionOptions = {}): TransitionOptions {
    return {
      graduationEnabled: options.graduationEnabled !== false,
      requireResultsForGraduation: options.requireResultsForGraduation === true,
      includeInactive: options.includeInactive === true,
      includeWithdrawn: options.includeWithdrawn === true,
      includeSuspended: options.includeSuspended === true,
      includeTransferred: options.includeTransferred === true,
      graduationDate: options.graduationDate,
      effectiveDate: options.effectiveDate,
      repeatStudentIds: Array.isArray(options.repeatStudentIds) ? options.repeatStudentIds : [],
      classIds: Array.isArray(options.classIds) ? options.classIds : undefined,
      excludeStudentIds: Array.isArray(options.excludeStudentIds) ? options.excludeStudentIds : [],
      reason: options.reason,
    };
  }

  private summarize(items: PreviewItem[]): PreviewResult['summary'] {
    return {
      totalStudents: items.length,
      eligibleCount: items.filter((item) => item.eligible).length,
      promotedCount: items.filter((item) => item.eligible && item.outcome === 'PROMOTED').length,
      repeatedCount: items.filter((item) => item.eligible && item.outcome === 'REPEATED').length,
      graduatedCount: items.filter((item) => item.eligible && item.outcome === 'GRADUATED').length,
      excludedCount: items.filter((item) => item.outcome === 'EXCLUDED').length,
      reviewCount: items.filter((item) => item.outcome === 'REVIEW').length,
      alreadyProcessedCount: items.filter((item) => item.alreadyProcessed).length,
    };
  }

  private buildProgressionPreview(classes: any[], progression: Map<string, ProgressEntry>) {
    return classes.map((cls) => {
      const entry = progression.get(cls.id);
      return {
        classId: cls.id,
        className: cls.name,
        order: cls.order ?? 0,
        progressionGroup: cls.progressionGroup ?? null,
        levelTypeId: cls.levelTypeId,
        levelTypeName: cls.levelType?.name ?? null,
        isFinalClass: cls.isFinalClass === true,
        nextClassId: entry?.destination === 'CLASS' ? entry.nextClassId : cls.nextClassId ?? null,
        nextClassName: entry?.destination === 'CLASS' ? entry.nextClassName : null,
        destination: entry?.destination ?? 'REVIEW',
        reason: entry?.reason ?? 'Class progression is not configured',
      };
    });
  }

  private async buildPreview(
    fromAcademicYearId: string,
    toAcademicYearId: string,
    schoolId: string,
    rawOptions: TransitionOptions = {},
  ): Promise<{ preview: PreviewResult; options: TransitionOptions }> {
    const options = this.normalizeOptions(rawOptions);
    const classes = await this.loadClasses(schoolId);
    const classById = new Map<string, any>(classes.map((c) => [c.id, c]));
    const progression = resolveClassProgression(classes);

    const allowedClasses = options.classIds?.length ? new Set(options.classIds) : null;
    const excludedStudents = new Set(options.excludeStudentIds ?? []);
    const repeatIds = new Set(options.repeatStudentIds ?? []);

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        schoolId,
        academicYearId: fromAcademicYearId,
        ...(allowedClasses ? { classId: { in: Array.from(allowedClasses) } } : {}),
      },
      include: {
        student: true,
        class: { include: { levelType: { select: { id: true, name: true } } } },
      },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
    });

    type Candidate = {
      student: any;
      fromClass: any;
      enrollment?: any;
      source: 'ENROLLMENT' | 'STUDENT_CLASS';
    };
    const candidates = new Map<string, Candidate>();

    for (const enrollment of enrollments) {
      const student = enrollment.student;
      if (!student || student.deletedAt) continue;
      if (excludedStudents.has(student.id)) {
        // Keep in candidates so the preview clearly reports the exclusion.
      }
      if (!candidates.has(student.id)) {
        candidates.set(student.id, {
          student,
          fromClass: enrollment.class ?? classById.get(enrollment.classId),
          enrollment,
          source: 'ENROLLMENT',
        });
      }
    }

    // Legacy students who have a current class but no explicit enrollment row for the from year.
    const fallbackStudents = await this.prisma.student.findMany({
      where: {
        schoolId,
        deletedAt: null,
        classId: allowedClasses ? { in: Array.from(allowedClasses) } : { not: null },
        id: { notIn: Array.from(candidates.keys()) },
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    for (const student of fallbackStudents) {
      const fromClass = classById.get(student.classId);
      if (!fromClass) continue;
      candidates.set(student.id, { student, fromClass, enrollment: null, source: 'STUDENT_CLASS' });
    }

    const studentIds = Array.from(candidates.keys());
    const toEnrollments = studentIds.length
      ? await this.prisma.enrollment.findMany({
          where: { schoolId, academicYearId: toAcademicYearId, studentId: { in: studentIds } },
        })
      : [];
    const toEnrollmentByStudent = new Map(toEnrollments.map((e) => [e.studentId, e]));

    const priorPromotions = studentIds.length
      ? await this.prisma.studentPromotion.findMany({
          where: {
            schoolId,
            fromAcademicYearId,
            toAcademicYearId,
            studentId: { in: studentIds },
            outcome: { in: ['PROMOTED', 'REPEATED', 'GRADUATED'] },
            promotionType: { in: ['AUTOMATIC', 'MANUAL', 'GRADUATION', 'REPETITION'] },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const priorByStudent = new Map<string, any>();
    for (const promotion of priorPromotions) {
      if (!priorByStudent.has(promotion.studentId)) priorByStudent.set(promotion.studentId, promotion);
    }

    const withResults = new Set<string>();
    if (options.requireResultsForGraduation && studentIds.length > 0) {
      const [results, computed] = await Promise.all([
        this.prisma.result.findMany({
          where: { studentId: { in: studentIds }, term: { academicYearId: fromAcademicYearId } },
          select: { studentId: true },
          distinct: ['studentId'],
        }),
        this.prisma.computedResult.findMany({
          where: { studentId: { in: studentIds }, term: { academicYearId: fromAcademicYearId } },
          select: { studentId: true },
          distinct: ['studentId'],
        }),
      ]);
      for (const row of [...results, ...computed]) withResults.add(row.studentId);
    }

    const items: PreviewItem[] = [];
    for (const [studentId, candidate] of candidates.entries()) {
      const student = candidate.student;
      const fromClass = candidate.fromClass;
      const entry = fromClass ? progression.get(fromClass.id) : undefined;
      const item: PreviewItem = {
        studentId,
        studentName: `${student.firstName ?? ''} ${student.lastName ?? ''}`.trim(),
        admissionNumber: student.admissionNumber,
        studentStatus: student.status,
        enrollmentStatus: candidate.enrollment?.status ?? null,
        fromClassId: fromClass?.id ?? null,
        fromClassName: fromClass?.name ?? null,
        toClassId: null,
        toClassName: null,
        outcome: 'EXCLUDED',
        eligible: false,
        reason: '',
        warnings: [],
        curriculumPathway: entry?.curriculumPathway ?? null,
      };

      const prior = priorByStudent.get(studentId);
      if (prior) {
        item.outcome = prior.outcome;
        item.toClassId = prior.toClassId ?? null;
        item.toClassName = prior.toClassName ?? null;
        item.alreadyProcessed = true;
        item.existingPromotionId = prior.id;
        item.reason = `Already processed in an academic transition (${prior.promotionType} / ${prior.outcome})`;
        items.push(item);
        continue;
      }

      if (excludedStudents.has(studentId)) {
        item.reason = options.reason?.trim() || 'Excluded by administrator';
        items.push(item);
        continue;
      }

      if (student.status === 'GRADUATED') {
        item.reason = 'Student is already graduated';
        items.push(item);
        continue;
      }
      if (student.status === 'DECEASED') {
        item.reason = 'Student record is marked deceased';
        items.push(item);
        continue;
      }
      if (student.status === 'TRANSFERRED' && !options.includeTransferred) {
        item.reason = 'Transferred students are excluded by policy';
        items.push(item);
        continue;
      }
      if (student.status === 'WITHDRAWN' && !options.includeWithdrawn) {
        item.reason = 'Withdrawn students are excluded by policy';
        items.push(item);
        continue;
      }
      if (student.status === 'INACTIVE' && !options.includeInactive) {
        item.reason = 'Inactive students are excluded by policy';
        items.push(item);
        continue;
      }
      if (student.status === 'SUSPENDED' && !options.includeSuspended) {
        item.outcome = 'REVIEW';
        item.reason = 'Suspended students require manual review';
        items.push(item);
        continue;
      }

      const enrollmentStatus = candidate.enrollment?.status as EnrollmentStatus | undefined;
      if (enrollmentStatus && enrollmentStatus !== 'ACTIVE') {
        const includeInactive = enrollmentStatus === 'INACTIVE' && options.includeInactive;
        if (!includeInactive) {
          item.reason = `Previous enrolment status is ${enrollmentStatus}`;
          items.push(item);
          continue;
        }
      }

      if (student.promotionRequiresReview) {
        item.outcome = 'REVIEW';
        item.reason = 'Student is flagged as requiring academic review';
        items.push(item);
        continue;
      }

      const targetEnrollment = toEnrollmentByStudent.get(studentId);
      if (targetEnrollment && targetEnrollment.status === 'ACTIVE') {
        item.outcome = 'REVIEW';
        item.hasTargetEnrollment = true;
        item.toClassId = targetEnrollment.classId;
        item.toClassName = classById.get(targetEnrollment.classId)?.name ?? null;
        item.reason = 'Student already has an active enrolment in the target academic year';
        items.push(item);
        continue;
      }

      if (!fromClass) {
        item.outcome = 'REVIEW';
        item.reason = 'Student has no current class';
        items.push(item);
        continue;
      }
      if (!entry) {
        item.outcome = 'REVIEW';
        item.reason = 'Class progression is not configured';
        items.push(item);
        continue;
      }

      if (student.repeatRequested || repeatIds.has(studentId)) {
        item.outcome = 'REPEATED';
        item.toClassId = fromClass.id;
        item.toClassName = fromClass.name;
        item.eligible = true;
        item.reason = 'Approved to repeat the current class';
        items.push(item);
        continue;
      }

      if (entry.destination === 'GRADUATION') {
        if (options.graduationEnabled === false) {
          item.outcome = 'REVIEW';
          item.reason = 'Graduation is disabled for this transition and requires manual confirmation';
          items.push(item);
          continue;
        }
        if (options.requireResultsForGraduation && !withResults.has(studentId)) {
          item.outcome = 'REVIEW';
          item.warnings.push('No Result or ComputedResult found for the previous academic year');
          item.reason = 'No academic results found for the graduation eligibility check';
          items.push(item);
          continue;
        }
        item.outcome = 'GRADUATED';
        item.eligible = true;
        item.reason = entry.reason || 'Final class graduation';
        items.push(item);
        continue;
      }

      if (entry.destination === 'CLASS' && entry.nextClassId) {
        const next = classById.get(entry.nextClassId);
        if (!next || next.schoolId !== schoolId) {
          item.outcome = 'REVIEW';
          item.reason = 'Configured next class is unavailable';
          items.push(item);
          continue;
        }
        item.outcome = 'PROMOTED';
        item.toClassId = next.id;
        item.toClassName = next.name;
        item.eligible = true;
        item.reason = entry.reason;
        items.push(item);
        continue;
      }

      item.outcome = 'REVIEW';
      item.reason = entry.reason || 'Class progression requires manual review';
      items.push(item);
    }

    items.sort((a, b) => a.studentName.localeCompare(b.studentName));

    return {
      options,
      preview: {
        fromAcademicYearId,
        toAcademicYearId,
        generatedAt: new Date().toISOString(),
        summary: this.summarize(items),
        progression: this.buildProgressionPreview(classes, progression),
        items,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Automatic transition: preview, execute, background processing, recovery
  // ---------------------------------------------------------------------------

  async previewTransition(
    fromAcademicYearId: string,
    toAcademicYearId: string,
    schoolId: string,
    options: TransitionOptions = {},
    actor?: TransitionActor,
  ) {
    await this.assertAcademicYears(fromAcademicYearId, toAcademicYearId, schoolId);
    const { preview, options: normalizedOptions } = await this.buildPreview(
      fromAcademicYearId,
      toAcademicYearId,
      schoolId,
      options,
    );

    const draft = await this.prisma.academicYearTransition.findFirst({
      where: {
        schoolId,
        fromAcademicYearId,
        toAcademicYearId,
        mode: 'AUTOMATIC',
        status: { in: ['NOT_STARTED', 'PREVIEW_READY', 'FAILED', 'CANCELLED'] },
      },
      orderBy: { createdAt: 'desc' },
    });

    const data = {
      options: normalizedOptions as any,
      preview: preview as any,
      totalStudents: preview.summary.totalStudents,
      eligibleCount: preview.summary.eligibleCount,
      promotedCount: preview.summary.promotedCount,
      repeatedCount: preview.summary.repeatedCount,
      graduatedCount: preview.summary.graduatedCount,
      excludedCount: preview.summary.excludedCount,
      reviewCount: preview.summary.reviewCount,
      failedCount: 0,
      processedCount: 0,
      lastError: null,
      initiatedById: actor?.id ?? null,
      initiatedByEmail: actor?.email ?? null,
    };

    const batch = draft
      ? await this.prisma.academicYearTransition.update({
          where: { id: draft.id },
          data: { ...data, status: 'PREVIEW_READY' },
        })
      : await this.prisma.academicYearTransition.create({
          data: {
            schoolId,
            fromAcademicYearId,
            toAcademicYearId,
            mode: 'AUTOMATIC',
            status: 'PREVIEW_READY',
            ...data,
          },
        });

    return this.withYears(batch);
  }

  async executeTransition(batchId: string, schoolId: string, actor?: TransitionActor, wait = false) {
    const batch = await this.prisma.academicYearTransition.findUnique({ where: { id: batchId } });
    if (!batch || batch.schoolId !== schoolId) throw new NotFoundException('Academic transition batch not found');
    if (batch.status === 'PROCESSING') throw new ConflictException('This transition is already being processed');
    if (batch.status === 'COMPLETED') throw new ConflictException('This transition has already been completed');
    if (batch.status === 'CANCELLED') throw new ConflictException('This transition was cancelled. Generate a new preview to continue.');

    // Always refresh the preview immediately before execution so totals reflect current data.
    const options = this.normalizeOptions((batch.options ?? {}) as TransitionOptions);
    const { preview, options: normalizedOptions } = await this.buildPreview(
      batch.fromAcademicYearId,
      batch.toAcademicYearId,
      schoolId,
      options,
    );
    const claimed = await this.prisma.academicYearTransition.updateMany({
      where: {
        id: batchId,
        schoolId,
        status: { in: ['NOT_STARTED', 'PREVIEW_READY', 'FAILED', 'COMPLETED_WITH_EXCEPTIONS'] },
      },
      data: {
        status: 'PROCESSING',
        options: normalizedOptions as any,
        preview: preview as any,
        totalStudents: preview.summary.totalStudents,
        eligibleCount: preview.summary.eligibleCount,
        promotedCount: 0,
        repeatedCount: 0,
        graduatedCount: 0,
        excludedCount: preview.summary.excludedCount,
        reviewCount: preview.summary.reviewCount,
        failedCount: 0,
        processedCount: 0,
        errors: [] as any,
        lastError: null,
        startedAt: new Date(),
        completedAt: null,
        initiatedById: actor?.id ?? batch.initiatedById,
        initiatedByEmail: actor?.email ?? batch.initiatedByEmail,
      },
    });
    if (claimed.count === 0) throw new ConflictException('The transition batch could not be locked for processing');

    if (wait) {
      await this.processBatch(batchId);
      return this.getBatch(batchId, schoolId);
    }

    void this.processBatch(batchId).catch((error) => {
      this.logger.error(`Academic transition ${batchId} failed: ${error?.message}`, error?.stack);
    });

    return {
      batchId,
      status: 'PROCESSING',
      message: 'Transition started in the background. Poll the batch status for progress.',
    };
  }

  async retryTransition(batchId: string, schoolId: string, actor?: TransitionActor, wait = false) {
    const batch = await this.prisma.academicYearTransition.findUnique({ where: { id: batchId } });
    if (!batch || batch.schoolId !== schoolId) throw new NotFoundException('Academic transition batch not found');
    if (batch.status === 'PROCESSING') {
      const started = batch.startedAt ? new Date(batch.startedAt).getTime() : 0;
      const staleAfterMs = 10 * 60 * 1000;
      if (Date.now() - started < staleAfterMs) {
        throw new ConflictException('This transition is currently processing. Wait for it to finish before retrying.');
      }
      await this.prisma.academicYearTransition.updateMany({
        where: { id: batchId, schoolId, status: 'PROCESSING' },
        data: { status: 'FAILED', lastError: 'Processing timed out and was reset for retry' },
      });
    }
    if (batch.status === 'COMPLETED') throw new ConflictException('This transition is already completed');
    if (batch.mode === 'MANUAL') return this.manualExecute(batchId, schoolId, actor);
    return this.executeTransition(batchId, schoolId, actor, wait);
  }

  async processBatch(batchId: string): Promise<void> {
    const batch = await this.prisma.academicYearTransition.findUnique({ where: { id: batchId } });
    if (!batch) return;
    if (batch.status !== 'PROCESSING') {
      // Another worker already finished or cancelled this batch.
      return;
    }

    const preview = (batch.preview ?? {}) as any as PreviewResult;
    const options = this.normalizeOptions((batch.options ?? {}) as TransitionOptions);
    const actor: TransitionActor | undefined =
      batch.initiatedById || batch.initiatedByEmail
        ? { id: batch.initiatedById ?? undefined, email: batch.initiatedByEmail ?? undefined }
        : undefined;
    const items: PreviewItem[] = Array.isArray(preview.items) ? preview.items : [];
    const errors: Array<{ studentId: string; studentName: string; error: string }> = [];
    const processedClassIds = new Set<string>();

    try {
      const eligible = items.filter(
        (item) => item.eligible && ['PROMOTED', 'REPEATED', 'GRADUATED'].includes(item.outcome),
      );

      for (let i = 0; i < eligible.length; i += DEFAULT_CHUNK_SIZE) {
        const chunk = eligible.slice(i, i + DEFAULT_CHUNK_SIZE);
        for (const item of chunk) {
          try {
            await this.runStudentTransition({
              batch,
              item: {
                ...item,
                promotionType:
                  item.outcome === 'GRADUATED'
                    ? 'GRADUATION'
                    : item.outcome === 'REPEATED'
                      ? 'REPETITION'
                      : 'AUTOMATIC',
              },
              actor,
              options,
            });
            if (item.outcome === 'GRADUATED') {
              if (item.fromClassId) processedClassIds.add(item.fromClassId);
            } else if (item.toClassId) {
              processedClassIds.add(item.toClassId);
            }
          } catch (error: any) {
            errors.push({
              studentId: item.studentId,
              studentName: item.studentName,
              error: error?.message || 'Unknown processing error',
            });
          }
        }
      }

      await this.resequenceClasses(batch.schoolId, batch.toAcademicYearId, processedClassIds);

      const grouped = await this.prisma.studentPromotion.groupBy({
        by: ['outcome'],
        where: { batchId },
        _count: { _all: true },
      });
      const countFor = (outcome: PromotionOutcome) =>
        grouped.find((row) => row.outcome === outcome)?._count._all ?? 0;

      const promotedCount = countFor('PROMOTED');
      const repeatedCount = countFor('REPEATED');
      const graduatedCount = countFor('GRADUATED');
      const excludedCount = items.filter((item) => item.outcome === 'EXCLUDED').length;
      const reviewCount = items.filter((item) => item.outcome === 'REVIEW').length || preview.summary?.reviewCount || 0;
      const failedCount = errors.length;
      const status: AcademicTransitionStatus =
        failedCount > 0 || reviewCount > 0 ? 'COMPLETED_WITH_EXCEPTIONS' : 'COMPLETED';

      const report = {
        generatedAt: new Date().toISOString(),
        fromAcademicYearId: batch.fromAcademicYearId,
        toAcademicYearId: batch.toAcademicYearId,
        status,
        summary: {
          totalStudents: items.length,
          eligibleCount: preview.summary?.eligibleCount ?? 0,
          processedCount: promotedCount + repeatedCount + graduatedCount,
          promotedCount,
          repeatedCount,
          graduatedCount,
          excludedCount,
          reviewCount,
          failedCount,
          alreadyProcessedCount: preview.summary?.alreadyProcessedCount ?? 0,
        },
        errors,
        reviewItems: items.filter((item) => item.outcome === 'REVIEW'),
        excludedItems: items.filter((item) => item.outcome === 'EXCLUDED'),
        progression: preview.progression ?? [],
      };

      await this.prisma.academicYearTransition.update({
        where: { id: batchId },
        data: {
          status,
          promotedCount,
          repeatedCount,
          graduatedCount,
          excludedCount,
          reviewCount,
          failedCount,
          processedCount: promotedCount + repeatedCount + graduatedCount,
          errors: errors as any,
          report: report as any,
          completedAt: new Date(),
          lastError: failedCount > 0 ? `${failedCount} student(s) failed processing` : null,
        },
      });
    } catch (error: any) {
      this.logger.error(`processBatch ${batchId} fatal error: ${error?.message}`, error?.stack);
      await this.prisma.academicYearTransition.update({
        where: { id: batchId },
        data: {
          status: 'FAILED',
          lastError: error?.message || 'Unexpected transition failure',
          errors: errors as any,
          completedAt: new Date(),
        },
      });
    }
  }

  private async runStudentTransition(params: {
    batch: any;
    item: PreviewItem;
    actor?: TransitionActor;
    options: TransitionOptions;
  }) {
    const { batch, item, actor, options } = params;

    return this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.studentPromotion.findUnique({
          where: { batchId_studentId: { batchId: batch.id, studentId: item.studentId } },
        });
        if (existing) return existing;

        const student = await tx.student.findUnique({ where: { id: item.studentId } });
        if (!student || student.schoolId !== batch.schoolId || student.deletedAt) {
          throw new Error('Student is no longer available in this school');
        }

        const fromClassId = item.fromClassId || student.classId || null;
        const fromClass = fromClassId
          ? await tx.class.findUnique({
              where: { id: fromClassId },
              include: { levelType: { select: { name: true } } },
            })
          : null;

        const fromStatus = student.status;
        let toStatus: StudentStatus = StudentStatus.ACTIVE;
        let outcome = item.outcome;
        let toClassId: string | null = item.toClassId ?? null;
        let toClassName: string | null = item.toClassName ?? null;
        let promotionType: PromotionType = item.promotionType ?? 'AUTOMATIC';

        if (outcome === 'PROMOTED') {
          if (!toClassId) throw new Error('Promotion target class is missing from the preview');
          const toClass = await tx.class.findUnique({ where: { id: toClassId } });
          if (!toClass || toClass.schoolId !== batch.schoolId) {
            throw new Error('Promotion target class no longer exists in this school');
          }
          toClassId = toClass.id;
          toClassName = toClass.name;
          await tx.enrollment.upsert({
            where: {
              studentId_academicYearId: { studentId: student.id, academicYearId: batch.toAcademicYearId },
            },
            create: {
              studentId: student.id,
              academicYearId: batch.toAcademicYearId,
              classId: toClass.id,
              schoolId: batch.schoolId,
              status: 'ACTIVE',
            },
            update: { classId: toClass.id, status: 'ACTIVE' },
          });
          await tx.student.update({
            where: { id: student.id },
            data: { classId: toClass.id, className: toClass.name, status: 'ACTIVE' },
          });
          toStatus = StudentStatus.ACTIVE;
          if (!item.promotionType) promotionType = 'AUTOMATIC';
        } else if (outcome === 'REPEATED') {
          const repeatClassId = toClassId || fromClassId;
          if (!repeatClassId) throw new Error('Repeat class is missing');
          const repeatClass = await tx.class.findUnique({ where: { id: repeatClassId } });
          if (!repeatClass || repeatClass.schoolId !== batch.schoolId) {
            throw new Error('Repeat class no longer exists in this school');
          }
          toClassId = repeatClass.id;
          toClassName = repeatClass.name;
          await tx.enrollment.upsert({
            where: {
              studentId_academicYearId: { studentId: student.id, academicYearId: batch.toAcademicYearId },
            },
            create: {
              studentId: student.id,
              academicYearId: batch.toAcademicYearId,
              classId: repeatClass.id,
              schoolId: batch.schoolId,
              status: 'ACTIVE',
            },
            update: { classId: repeatClass.id, status: 'ACTIVE' },
          });
          await tx.student.update({
            where: { id: student.id },
            data: { classId: repeatClass.id, className: repeatClass.name, status: 'ACTIVE' },
          });
          toStatus = StudentStatus.ACTIVE;
          promotionType = 'REPETITION';
        } else if (outcome === 'GRADUATED') {
          if (!fromClassId || !fromClass) throw new Error('Final class is missing for graduation');
          await tx.enrollment.upsert({
            where: {
              studentId_academicYearId: { studentId: student.id, academicYearId: batch.toAcademicYearId },
            },
            create: {
              studentId: student.id,
              academicYearId: batch.toAcademicYearId,
              classId: fromClassId,
              schoolId: batch.schoolId,
              status: 'GRADUATED',
            },
            update: { classId: fromClassId, status: 'GRADUATED' },
          });
          await tx.student.update({
            where: { id: student.id },
            data: {
              classId: null,
              status: 'GRADUATED',
              className: fromClass.name || student.className,
            },
          });
          toClassId = fromClassId;
          toClassName = fromClass.name;
          toStatus = StudentStatus.GRADUATED;
          promotionType = 'GRADUATION';
        } else {
          throw new Error(`Unsupported promotion outcome: ${outcome}`);
        }

        const effectiveDate = options.effectiveDate ? new Date(options.effectiveDate) : new Date();
        const graduationDate = outcome === 'GRADUATED'
          ? options.graduationDate
            ? new Date(options.graduationDate)
            : effectiveDate
          : null;
        const curriculumPathway =
          item.curriculumPathway ?? fromClass?.progressionGroup ?? fromClass?.levelType?.name ?? null;

        return tx.studentPromotion.create({
          data: {
            schoolId: batch.schoolId,
            batchId: batch.id,
            studentId: student.id,
            studentName: item.studentName || `${student.firstName} ${student.lastName}`.trim(),
            fromAcademicYearId: batch.fromAcademicYearId,
            toAcademicYearId: batch.toAcademicYearId,
            fromClassId: fromClassId ?? null,
            fromClassName: fromClass?.name ?? item.fromClassName ?? null,
            toClassId,
            toClassName,
            fromStatus,
            toStatus,
            outcome,
            promotionType,
            reason: item.reason,
            notes: item.reason,
            effectiveDate,
            graduationDate,
            curriculumPathway,
            processedById: actor?.id ?? null,
            processedByEmail: actor?.email ?? null,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000, maxWait: 10000 },
    );
  }

  private async resequenceClasses(schoolId: string, academicYearId: string, classIds: Set<string>) {
    for (const classId of classIds) {
      try {
        await this.prisma.$transaction(
          async (tx) => this.admissionNumber.resequenceClassInTransaction(tx, schoolId, academicYearId, classId),
          { timeout: 120000, maxWait: 10000 },
        );
      } catch (error: any) {
        this.logger.warn(`Could not resequence class ${classId} for transition: ${error?.message}`);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Manual bulk promotion fallback
  // ---------------------------------------------------------------------------

  async manualPreview(
    payload: {
      fromAcademicYearId: string;
      toAcademicYearId: string;
      items?: Array<{ studentId: string; action: ManualAction; toClassId?: string; reason?: string }>;
      classId?: string;
      studentIds?: string[];
      action?: ManualAction;
      toClassId?: string;
      reason?: string;
      includeStatuses?: string[];
      graduationDate?: string;
      effectiveDate?: string;
    },
    schoolId: string,
    actor?: TransitionActor,
  ) {
    const { from } = await this.assertAcademicYears(payload.fromAcademicYearId, payload.toAcademicYearId, schoolId);
    const classes = await this.loadClasses(schoolId);
    const classById = new Map(classes.map((c) => [c.id, c]));
    const validActions: ManualAction[] = ['PROMOTE', 'REPEAT', 'GRADUATE', 'EXCLUDE'];

    const rawItems = Array.isArray(payload.items) && payload.items.length > 0
      ? payload.items
      : await this.buildManualItemsFromSelection(payload, schoolId, classes);

    if (!rawItems.length) throw new BadRequestException('No students were selected for manual promotion');

    const studentIds = Array.from(new Set(rawItems.map((item) => item.studentId)));
    const students = await this.prisma.student.findMany({
      where: { id: { in: studentIds }, schoolId, deletedAt: null },
    });
    const studentById = new Map(students.map((s) => [s.id, s]));
    if (students.length !== studentIds.length) {
      throw new BadRequestException('One or more selected students do not belong to this school');
    }
    const fromEnrollments = await this.prisma.enrollment.findMany({
      where: { schoolId, academicYearId: from.id, studentId: { in: studentIds } },
      select: { studentId: true, classId: true, status: true },
    });
    const fromEnrollmentByStudent = new Map(fromEnrollments.map((e) => [e.studentId, e]));
    const priorPromotions = await this.prisma.studentPromotion.findMany({
      where: {
        schoolId,
        fromAcademicYearId: from.id,
        toAcademicYearId: payload.toAcademicYearId,
        studentId: { in: studentIds },
        outcome: { in: ['PROMOTED', 'REPEATED', 'GRADUATED'] },
      },
      select: { studentId: true },
    });
    const priorProcessed = new Set(priorPromotions.map((p) => p.studentId));

    const normalizedItems: Array<{
      studentId: string;
      action: ManualAction;
      toClassId?: string | null;
      reason?: string;
      promotionType: PromotionType;
    }> = [];
    const previewItems: PreviewItem[] = [];

    for (const raw of rawItems) {
      const student = studentById.get(raw.studentId);
      if (!student) throw new BadRequestException('Student not found');
      const action = raw.action;
      if (!validActions.includes(action)) throw new BadRequestException(`Invalid manual promotion action: ${action}`);

      const enrollment = fromEnrollmentByStudent.get(student.id);
      const fromClassId = enrollment?.classId ?? student.classId ?? null;
      const fromClass = fromClassId ? classById.get(fromClassId) : null;
      if (payload.classId && fromClassId !== payload.classId && student.classId !== payload.classId) {
        throw new BadRequestException('Student is not in the selected source class');
      }

      let targetClassId: string | null = null;
      if (action === 'PROMOTE') {
        targetClassId = raw.toClassId || payload.toClassId || null;
        if (!targetClassId) throw new BadRequestException('A target class is required for manual promotion');
      } else if (action === 'REPEAT') {
        targetClassId = raw.toClassId || payload.toClassId || fromClassId;
        if (!targetClassId) throw new BadRequestException('A target class is required to repeat a student');
      }
      if (targetClassId) {
        const target = classById.get(targetClassId);
        if (!target) throw new BadRequestException('Target class not found in this school');
      }

      const outcome: PromotionOutcome =
        action === 'PROMOTE' ? 'PROMOTED' : action === 'REPEAT' ? 'REPEATED' : action === 'GRADUATE' ? 'GRADUATED' : 'EXCLUDED';
      const promotionType: PromotionType =
        action === 'PROMOTE'
          ? priorProcessed.has(student.id)
            ? 'CORRECTION'
            : 'MANUAL'
          : action === 'REPEAT'
            ? 'REPETITION'
            : action === 'GRADUATE'
              ? 'GRADUATION'
              : 'MANUAL';
      const target = targetClassId ? classById.get(targetClassId) : null;

      normalizedItems.push({
        studentId: student.id,
        action,
        toClassId: targetClassId,
        reason: raw.reason || payload.reason,
        promotionType,
      });

      previewItems.push({
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`.trim(),
        admissionNumber: student.admissionNumber,
        studentStatus: student.status,
        enrollmentStatus: enrollment?.status ?? null,
        fromClassId,
        fromClassName: fromClass?.name ?? null,
        toClassId: targetClassId,
        toClassName: target?.name ?? null,
        outcome,
        eligible: action !== 'EXCLUDE',
        reason: raw.reason || payload.reason || `Manual ${action.toLowerCase()}`,
        warnings: priorProcessed.has(student.id) && action !== 'EXCLUDE' ? ['Student was already processed for this academic year; this will be recorded as a correction'] : [],
        curriculumPathway: fromClass?.progressionGroup ?? fromClass?.levelType?.name ?? null,
        promotionType,
      });
    }

    const normalized = this.normalizeOptions({
      graduationEnabled: true,
      graduationDate: payload.graduationDate,
      effectiveDate: payload.effectiveDate,
      reason: payload.reason,
    });
    const summary = {
      totalStudents: previewItems.length,
      eligibleCount: previewItems.filter((i) => i.eligible).length,
      promotedCount: previewItems.filter((i) => i.eligible && i.outcome === 'PROMOTED').length,
      repeatedCount: previewItems.filter((i) => i.eligible && i.outcome === 'REPEATED').length,
      graduatedCount: previewItems.filter((i) => i.eligible && i.outcome === 'GRADUATED').length,
      excludedCount: previewItems.filter((i) => i.outcome === 'EXCLUDED').length,
      reviewCount: 0,
      alreadyProcessedCount: previewItems.filter((i) => i.warnings.length > 0).length,
    };

    const batch = await this.prisma.academicYearTransition.create({
      data: {
        schoolId,
        fromAcademicYearId: from.id,
        toAcademicYearId: payload.toAcademicYearId,
        mode: 'MANUAL',
        status: 'PREVIEW_READY',
        initiatedById: actor?.id ?? null,
        initiatedByEmail: actor?.email ?? null,
        options: { ...normalized, manualItems: normalizedItems } as any,
        preview: { generatedAt: new Date().toISOString(), summary, items: previewItems } as any,
        totalStudents: summary.totalStudents,
        eligibleCount: summary.eligibleCount,
        promotedCount: summary.promotedCount,
        repeatedCount: summary.repeatedCount,
        graduatedCount: summary.graduatedCount,
        excludedCount: summary.excludedCount,
        reviewCount: 0,
        processedCount: 0,
        failedCount: 0,
      },
    });

    return {
      ...(await this.withYears(batch)),
      preview: { summary, items: previewItems },
    };
  }

  private async buildManualItemsFromSelection(
    payload: {
      classId?: string;
      studentIds?: string[];
      action?: ManualAction;
      toClassId?: string;
      reason?: string;
      includeStatuses?: string[];
      fromAcademicYearId: string;
    },
    schoolId: string,
    _classes: any[],
  ) {
    if (!payload.classId) throw new BadRequestException('classId or explicit items are required');
    if (!payload.action) throw new BadRequestException('action is required for class-based manual promotion');
    const classEntity = await this.prisma.class.findUnique({ where: { id: payload.classId } });
    if (!classEntity || classEntity.schoolId !== schoolId) throw new NotFoundException('Source class not found');

    let studentIds = Array.from(new Set(payload.studentIds || []));
    if (studentIds.length === 0) {
      const [enrollments, students] = await Promise.all([
        this.prisma.enrollment.findMany({
          where: { schoolId, academicYearId: payload.fromAcademicYearId, classId: payload.classId },
          select: { studentId: true },
        }),
        this.prisma.student.findMany({
          where: { schoolId, classId: payload.classId, deletedAt: null },
          select: { id: true },
        }),
      ]);
      studentIds = Array.from(new Set([...enrollments.map((e) => e.studentId), ...students.map((s) => s.id)]));
    }
    if (studentIds.length === 0) return [];
    return studentIds.map((studentId) => ({
      studentId,
      action: payload.action as ManualAction,
      toClassId: payload.toClassId,
      reason: payload.reason,
    }));
  }

  async manualExecute(batchId: string, schoolId: string, actor?: TransitionActor) {
    const batch = await this.prisma.academicYearTransition.findUnique({ where: { id: batchId } });
    if (!batch || batch.schoolId !== schoolId) throw new NotFoundException('Manual promotion batch not found');
    if (batch.mode !== 'MANUAL') throw new BadRequestException('This batch is not a manual promotion batch');
    if (batch.status === 'COMPLETED') throw new ConflictException('This manual promotion batch is already completed');
    if (batch.status === 'PROCESSING') throw new ConflictException('This manual promotion batch is already processing');

    const options = (batch.options ?? {}) as any;
    const manualItems: Array<{ studentId: string; action: ManualAction; toClassId?: string | null; reason?: string; promotionType?: PromotionType }> =
      Array.isArray(options.manualItems) ? options.manualItems : [];
    if (manualItems.length === 0) throw new BadRequestException('No manual promotion items found in this batch');

    const claimed = await this.prisma.academicYearTransition.updateMany({
      where: { id: batchId, schoolId, status: { in: ['NOT_STARTED', 'PREVIEW_READY', 'FAILED', 'COMPLETED_WITH_EXCEPTIONS'] } },
      data: {
        status: 'PROCESSING',
        startedAt: new Date(),
        completedAt: null,
        errors: [] as any,
        lastError: null,
        initiatedById: actor?.id ?? batch.initiatedById,
        initiatedByEmail: actor?.email ?? batch.initiatedByEmail,
      },
    });
    if (claimed.count === 0) throw new ConflictException('The manual promotion batch could not be locked for processing');

    const preview = (batch.preview ?? {}) as any;
    const previewByStudent = new Map<string, PreviewItem>();
    for (const item of (preview.items ?? []) as PreviewItem[]) previewByStudent.set(item.studentId, item);
    const errors: Array<{ studentId: string; error: string }> = [];
    const touchedClasses = new Set<string>();
    const effectiveOptions = this.normalizeOptions(options);

    for (const item of manualItems) {
      if (item.action === 'EXCLUDE') continue;
      const previewItem = previewByStudent.get(item.studentId);
      try {
        const outcome: PromotionOutcome =
          item.action === 'PROMOTE' ? 'PROMOTED' : item.action === 'REPEAT' ? 'REPEATED' : 'GRADUATED';
        const promotionType: PromotionType =
          item.promotionType ||
          (item.action === 'PROMOTE' ? 'MANUAL' : item.action === 'REPEAT' ? 'REPETITION' : 'GRADUATION');
        await this.runStudentTransition({
          batch,
          item: {
            ...(previewItem ?? {
              studentId: item.studentId,
              studentName: '',
              admissionNumber: '',
              studentStatus: 'ACTIVE',
              outcome,
              eligible: true,
              reason: item.reason || 'Manual promotion',
              warnings: [],
            }),
            studentId: item.studentId,
            outcome,
            reason: item.reason || previewItem?.reason || 'Manual promotion',
            eligible: true,
            toClassId: item.toClassId ?? previewItem?.toClassId ?? null,
            toClassName: previewItem?.toClassName ?? null,
            promotionType,
          },
          actor,
          options: effectiveOptions,
        });
        if (previewItem?.fromClassId) touchedClasses.add(previewItem.fromClassId);
        if (item.toClassId) touchedClasses.add(item.toClassId);
      } catch (error: any) {
        errors.push({ studentId: item.studentId, error: error?.message || 'Manual promotion failed' });
      }
    }

    await this.resequenceClasses(schoolId, batch.toAcademicYearId, touchedClasses);

    const grouped = await this.prisma.studentPromotion.groupBy({
      by: ['outcome'],
      where: { batchId },
      _count: { _all: true },
    });
    const countFor = (outcome: PromotionOutcome) =>
      grouped.find((row) => row.outcome === outcome)?._count._all ?? 0;
    const promotedCount = countFor('PROMOTED');
    const repeatedCount = countFor('REPEATED');
    const graduatedCount = countFor('GRADUATED');
    const excludedCount = manualItems.filter((item) => item.action === 'EXCLUDE').length;
    const status: AcademicTransitionStatus =
      errors.length > 0
        ? promotedCount + repeatedCount + graduatedCount === 0
          ? 'FAILED'
          : 'COMPLETED_WITH_EXCEPTIONS'
        : 'COMPLETED';
    const report = {
      generatedAt: new Date().toISOString(),
      fromAcademicYearId: batch.fromAcademicYearId,
      toAcademicYearId: batch.toAcademicYearId,
      status,
      summary: {
        totalStudents: manualItems.length,
        processedCount: promotedCount + repeatedCount + graduatedCount,
        promotedCount,
        repeatedCount,
        graduatedCount,
        excludedCount,
        reviewCount: 0,
        failedCount: errors.length,
      },
      errors,
      items: manualItems,
    };

    await this.prisma.academicYearTransition.update({
      where: { id: batchId },
      data: {
        status,
        promotedCount,
        repeatedCount,
        graduatedCount,
        excludedCount,
        reviewCount: 0,
        failedCount: errors.length,
        processedCount: promotedCount + repeatedCount + graduatedCount,
        errors: errors as any,
        report: report as any,
        completedAt: new Date(),
        lastError: errors.length > 0 ? `${errors.length} student(s) failed manual processing` : null,
      },
    });

    return this.getBatchReport(batchId, schoolId);
  }

  // ---------------------------------------------------------------------------
  // Batch queries / reports / history
  // ---------------------------------------------------------------------------

  private async withYears(batch: any) {
    const years = await this.prisma.academicYear.findMany({
      where: { id: { in: [batch.fromAcademicYearId, batch.toAcademicYearId] } },
      select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true },
    });
    const yearById = new Map(years.map((y) => [y.id, y]));
    return {
      ...batch,
      fromAcademicYear: yearById.get(batch.fromAcademicYearId) ?? null,
      toAcademicYear: yearById.get(batch.toAcademicYearId) ?? null,
      progress: this.computeProgress(batch),
    };
  }

  private computeProgress(batch: any) {
    const total = batch.eligibleCount ?? 0;
    const processed = batch.processedCount ?? 0;
    return {
      eligible: total,
      processed,
      remaining: Math.max(total - processed, 0),
      percent: total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0,
    };
  }

  async listBatches(schoolId: string, filters: { fromAcademicYearId?: string; toAcademicYearId?: string } = {}) {
    const batches = await this.prisma.academicYearTransition.findMany({
      where: {
        schoolId,
        ...(filters.fromAcademicYearId ? { fromAcademicYearId: filters.fromAcademicYearId } : {}),
        ...(filters.toAcademicYearId ? { toAcademicYearId: filters.toAcademicYearId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return Promise.all(batches.map((batch) => this.withYears(batch)));
  }

  async getBatch(batchId: string, schoolId: string) {
    const batch = await this.prisma.academicYearTransition.findUnique({ where: { id: batchId } });
    if (!batch || batch.schoolId !== schoolId) throw new NotFoundException('Academic transition batch not found');
    return this.withYears(batch);
  }

  async getBatchReport(batchId: string, schoolId: string) {
    const batch = await this.prisma.academicYearTransition.findUnique({ where: { id: batchId } });
    if (!batch || batch.schoolId !== schoolId) throw new NotFoundException('Academic transition batch not found');
    const promotions = await this.prisma.studentPromotion.findMany({
      where: { batchId },
      orderBy: [{ outcome: 'asc' }, { studentName: 'asc' }],
    });
    return {
      ...(await this.withYears(batch)),
      promotions,
      report: (batch.report ?? null) as any,
      errors: (batch.errors ?? []) as any,
    };
  }

  async cancelBatch(batchId: string, schoolId: string) {
    const batch = await this.prisma.academicYearTransition.findUnique({ where: { id: batchId } });
    if (!batch || batch.schoolId !== schoolId) throw new NotFoundException('Academic transition batch not found');
    if (batch.status === 'COMPLETED' || batch.status === 'PROCESSING') {
      throw new ConflictException(`Cannot cancel a batch in ${batch.status} state`);
    }
    return this.withYears(
      await this.prisma.academicYearTransition.update({
        where: { id: batchId },
        data: { status: 'CANCELLED', completedAt: new Date() },
      }),
    );
  }

  async getStudentPromotionHistory(studentId: string, schoolId: string) {
    const student = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!student || student.schoolId !== schoolId) throw new NotFoundException('Student not found');
    return this.prisma.studentPromotion.findMany({
      where: { studentId, schoolId },
      include: {
        fromAcademicYear: { select: { id: true, name: true } },
        toAcademicYear: { select: { id: true, name: true } },
        fromClass: { select: { id: true, name: true } },
        toClass: { select: { id: true, name: true } },
        batch: { select: { id: true, mode: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getGraduatedStudents(schoolId: string, academicYearId?: string) {
    return this.prisma.studentPromotion.findMany({
      where: {
        schoolId,
        outcome: 'GRADUATED',
        ...(academicYearId ? { toAcademicYearId: academicYearId } : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            status: true,
            gender: true,
          },
        },
        fromClass: { select: { id: true, name: true } },
        toAcademicYear: { select: { id: true, name: true } },
      },
      orderBy: { graduationDate: 'desc' },
    });
  }

  async updateStudentPromotionFlags(
    studentId: string,
    schoolId: string,
    flags: { promotionRequiresReview?: boolean; repeatRequested?: boolean },
  ) {
    const student = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!student || student.schoolId !== schoolId || student.deletedAt) throw new NotFoundException('Student not found');
    return this.prisma.student.update({
      where: { id: studentId },
      data: {
        ...(flags.promotionRequiresReview !== undefined ? { promotionRequiresReview: flags.promotionRequiresReview === true } : {}),
        ...(flags.repeatRequested !== undefined ? { repeatRequested: flags.repeatRequested === true } : {}),
      },
      select: { id: true, promotionRequiresReview: true, repeatRequested: true, status: true, classId: true },
    });
  }

  // ---------------------------------------------------------------------------
  // Class progression configuration
  // ---------------------------------------------------------------------------

  async getClassProgression(schoolId: string) {
    const classes = await this.loadClasses(schoolId);
    const progression = resolveClassProgression(classes);
    return {
      classes: this.buildProgressionPreview(classes, progression),
      notes: [
        'Set nextClassId to explicitly control progression between classes.',
        'Set isFinalClass to mark a final-year class that graduates instead of moving to a next class.',
        'When neither is set, the next class is derived from class order within the same progressionGroup or level type.',
        'Classes sharing the same progression order are held for review; set nextClassId or a distinct progressionGroup for streams.',
        'Classes with no next class and no final-class flag are flagged for review instead of being promoted blindly.',
      ],
    };
  }

  async updateClassProgression(
    schoolId: string,
    items: Array<{ classId: string; nextClassId?: string | null; isFinalClass?: boolean; progressionGroup?: string | null }>,
    _actor?: TransitionActor,
  ) {
    if (!Array.isArray(items) || items.length === 0) throw new BadRequestException('No progression changes supplied');
    const classes = await this.loadClasses(schoolId);
    const byId = new Map(classes.map((c) => [c.id, { ...c }]));

    for (const item of items) {
      const current = byId.get(item.classId);
      if (!current) throw new BadRequestException('Class not found in this school');
      if (item.nextClassId) {
        if (item.nextClassId === item.classId) throw new BadRequestException('A class cannot progress to itself');
        if (!byId.has(item.nextClassId)) throw new BadRequestException('Next class not found in this school');
        if (item.isFinalClass === true) {
          throw new BadRequestException('A class cannot have both a next class and be marked as a final class');
        }
        current.nextClassId = item.nextClassId;
        current.isFinalClass = false;
      } else if (item.nextClassId === null) {
        current.nextClassId = null;
      }
      if (item.isFinalClass !== undefined) {
        current.isFinalClass = item.isFinalClass === true;
        if (current.isFinalClass) current.nextClassId = null;
      }
      if (item.progressionGroup !== undefined) {
        current.progressionGroup = item.progressionGroup ? String(item.progressionGroup).trim() || null : null;
      }
    }

    // Validate the hypothetical configuration for cycles before writing.
    const hypothetical = Array.from(byId.values());
    const resolved = resolveClassProgression(hypothetical);
    for (const item of items) {
      const entry = resolved.get(item.classId);
      if (entry?.reason === 'Circular class progression configuration detected') {
        throw new BadRequestException('Class progression configuration contains a cycle');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      for (const item of items) {
        const cls = byId.get(item.classId);
        await tx.class.update({
          where: { id: cls.id },
          data: {
            nextClassId: cls.nextClassId ?? null,
            isFinalClass: cls.isFinalClass === true,
            progressionGroup: cls.progressionGroup ?? null,
          },
        });
      }
    }, { timeout: 120000 });

    return this.getClassProgression(schoolId);
  }
}
