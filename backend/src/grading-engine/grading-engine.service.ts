import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StudentSubjectService } from '../student-subject/student-subject.service';
import { Decimal } from 'decimal.js';
import { mapBounded } from '../common/utils/concurrency.util';
import { ECZ_MIN_BEST_SIX_POINTS } from '../ecz-eligibility/ecz-eligibility.util';
import { normalizeExamType } from '../common/utils/exam-type.util';

export interface GradeResult {
  grade: string;
  remark: string;
  points?: number;
  gpa?: number;
}

export interface ComputeClassResultsDto {
  classId: string;
  subjectId: string;
  termId: string;
  schoolId: string;
}

@Injectable()
export class GradingEngineService {
  private readonly logger = new Logger(GradingEngineService.name);

  constructor(
    private prisma: PrismaService,
    private studentSubjectService: StudentSubjectService,
  ) {}

  /**
   * Deduplicates the identical grading/config queries that are re-issued for
   * every student during a class-wide computation pass. The cache lives for the
   * duration of one `computeAllClassResults` call, so results are never stale.
   */
  private async memoLookup<T>(
    cache: Map<string, any> | undefined,
    key: string,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (cache?.has(key)) return cache.get(key) as T;
    const value = await loader();
    if (cache) cache.set(key, value);
    return value;
  }

  async computeGrade(
    percentage: number,
    classId: string,
    subjectId: string,
    termId: string,
    schoolId: string,
  ): Promise<string | null> {
    // First check: new GradingSystem via class.gradingSystemId
    if (classId) {
      const cls = await this.prisma.class.findUnique({
        where: { id: classId },
        include: {
          gradingSystem: {
            include: { gradeScales: { orderBy: { minScore: 'asc' } } },
          },
        },
      });

      if (cls?.gradingSystem?.gradeScales?.length > 0) {
        const scale = cls.gradingSystem.gradeScales.find(
          s => percentage >= s.minScore && percentage < s.maxScore + 1,
        );
        if (scale) return scale.grade;
      }
    }

    // Check school's default grading system
    const schoolDefault = await this.prisma.gradingSystem.findFirst({
      where: { schoolId, isDefault: true },
      include: { gradeScales: { orderBy: { minScore: 'asc' } } },
    });
    if (schoolDefault?.gradeScales?.length > 0) {
      const scale = schoolDefault.gradeScales.find(
        s => percentage >= s.minScore && percentage < s.maxScore + 1,
      );
      if (scale) return scale.grade;
    }

    // Check any grading system for the school
    const anySystem = await this.prisma.gradingSystem.findFirst({
      where: { schoolId },
      include: { gradeScales: { orderBy: { minScore: 'asc' } } },
    });
    if (anySystem?.gradeScales?.length > 0) {
      const scale = anySystem.gradeScales.find(
        s => percentage >= s.minScore && percentage < s.maxScore + 1,
      );
      if (scale) return scale.grade;
    }

    // Fallback: old GradingPolicy via ClassGradingPolicy
    const policy = await this.getActiveGradingPolicy(classId, subjectId, termId, schoolId);

    if (!policy) {
      this.logger.warn(`No grading system found for school ${schoolId}, classId ${classId}`);
      return null;
    }

    const scale = await this.prisma.gradingScale.findFirst({
      where: {
        policyId: policy.id,
        minScore: { lte: percentage },
        maxScore: { gte: percentage },
      },
      orderBy: { sortOrder: 'asc' },
    });

    return scale?.grade || null;
  }

  async computeGradeFull(
    percentage: number,
    classId: string,
    subjectId: string,
    termId: string,
    schoolId: string,
    cache?: Map<string, any>,
  ): Promise<GradeResult> {
    // First check: new GradingSystem via class.gradingSystemId
    if (classId) {
      const cls = await this.memoLookup(cache, `class|${classId}`, () => this.prisma.class.findUnique({
        where: { id: classId },
        include: {
          gradingSystem: {
            include: { gradeScales: { orderBy: { minScore: 'asc' } } },
          },
        },
      }));

      if (cls?.gradingSystem?.gradeScales?.length > 0) {
        const scale = cls.gradingSystem.gradeScales.find(
          s => percentage >= s.minScore && percentage < s.maxScore + 1,
        );
        if (scale) {
          return {
            grade: scale.grade,
            remark: scale.remark,
            points: scale.points ?? undefined,
            gpa: undefined,
          };
        }
      }
    }

    // Check school's default grading system
    const schoolDefault = await this.memoLookup(cache, `default|${schoolId}`, () => this.prisma.gradingSystem.findFirst({
      where: { schoolId, isDefault: true },
      include: { gradeScales: { orderBy: { minScore: 'asc' } } },
    }));
    if (schoolDefault?.gradeScales?.length > 0) {
      const scale = schoolDefault.gradeScales.find(
        s => percentage >= s.minScore && percentage < s.maxScore + 1,
      );
      if (scale) {
        return {
          grade: scale.grade,
          remark: scale.remark,
          points: scale.points ?? undefined,
          gpa: undefined,
        };
      }
    }

    // Check any grading system for the school
    const anySystem = await this.memoLookup(cache, `any|${schoolId}`, () => this.prisma.gradingSystem.findFirst({
      where: { schoolId },
      include: { gradeScales: { orderBy: { minScore: 'asc' } } },
    }));
    if (anySystem?.gradeScales?.length > 0) {
      const scale = anySystem.gradeScales.find(
        s => percentage >= s.minScore && percentage < s.maxScore + 1,
      );
      if (scale) {
        return {
          grade: scale.grade,
          remark: scale.remark,
          points: scale.points ?? undefined,
          gpa: undefined,
        };
      }
    }

    // Fallback: old GradingPolicy via ClassGradingPolicy
    const policy = await this.memoLookup(
      cache,
      `policy|${classId}|${subjectId}|${termId}|${schoolId}`,
      () => this.getActiveGradingPolicy(classId, subjectId, termId, schoolId),
    );

    if (!policy) {
      this.logger.warn(`No grading system found for school ${schoolId}, classId ${classId}`);
      return { grade: 'N/A', remark: 'No grading system configured', points: undefined, gpa: undefined };
    }

    const scale = await this.prisma.gradingScale.findFirst({
      where: {
        policyId: policy.id,
        minScore: { lte: percentage },
        maxScore: { gte: percentage },
      },
    });

    return {
      grade: scale?.grade || 'N/A',
      remark: scale?.remark || 'No grade scale match',
      points: scale?.points ?? undefined,
      gpa: scale?.gpa ?? undefined,
    };
  }

  private resolveAggregateTarget(allConfigs: any[]): string | null {
    const examTypes = allConfigs.map((c: any) => normalizeExamType(c.assessmentDef?.examType)).filter(Boolean);
    const unique = new Set(examTypes);
    const total = allConfigs.reduce((sum: number, c: any) => sum + (Number(c.weightPercentage) || 0), 0);
    const allWeighted = allConfigs.length > 1 && allConfigs.every((c: any) => Number(c.weightPercentage) > 0) && Math.abs(total - 100) < 0.001;
    if (unique.size <= 1 || !allWeighted || examTypes.length !== allConfigs.length) return null;
    const explicit = allConfigs.map((c: any) => c.aggregateExamType ? normalizeExamType(c.aggregateExamType) : null).filter(Boolean);
    if (explicit.length > 0) return explicit[0];
    if (unique.has('END_TERM')) return 'END_TERM';
    if (unique.has('MID_TERM')) return 'MID_TERM';
    return examTypes[0];
  }

  async computeWeightedTotal(
    studentId: string,
    subjectId: string,
    termId: string,
    classId: string,
    schoolId: string,
    cache?: Map<string, any>,
    examType = 'END_TERM',
    allowLegacyFallback = true,
  ): Promise<{
    totalRawScore: number | null;
    totalWeightedScore: number | null;
    finalPercentage: number | null;
    finalGrade: string | null;
    finalRemark: string | null;
    points: number | null;
    gpa: number | null;
  }> {
    const allConfigs: any[] = await this.memoLookup(
      cache,
      `configs-all|${classId}|${subjectId}|${termId}`,
      () => this.prisma.termAssessmentConfiguration.findMany({
        where: { classId, subjectId, termId },
        include: { assessmentDef: { select: { examType: true } } },
        orderBy: { sequenceOrder: 'asc' },
      }),
    );

    const resolvedExamType = normalizeExamType(examType);
    const aggregateTarget = this.resolveAggregateTarget(allConfigs);
    const isCrossExamTarget = !!(aggregateTarget && resolvedExamType === aggregateTarget);
    const configs = isCrossExamTarget
      ? allConfigs
      : allConfigs.filter((c: any) => normalizeExamType(c.assessmentDef?.examType) === resolvedExamType);

    if (configs.length === 0) {
      return allowLegacyFallback
        ? this.getLegacyResultFallback(studentId, subjectId, termId, classId, schoolId, cache)
        : {
            totalRawScore: null,
            totalWeightedScore: null,
            finalPercentage: null,
            finalGrade: null,
            finalRemark: null,
            points: null,
            gpa: null,
          };
    }

    const results = await this.prisma.studentAssessmentResult.findMany({
      where: {
        studentId,
        subjectId,
        termId,
        assessmentDefId: { in: configs.map((c: any) => c.assessmentDefId) },
        status: { not: 'DRAFT' },
      },
    });

    let totalWeightedScore = new Decimal(0);
    let totalWeight = 0;
    let totalRawScore = new Decimal(0);
    let hasAllMandatory = true;

    for (const config of configs) {
      const result = results.find(r => r.assessmentDefId === config.assessmentDefId);

      if (config.mandatory && !result?.rawScore) {
        hasAllMandatory = false;
      }

      if (result?.rawScore !== null && result?.rawScore !== undefined) {
        const rawScore = new Decimal(result.rawScore);
        const maxScore = new Decimal(result.maxScore || config.maxScore);
        const weight = new Decimal(config.weightPercentage);

        const percentage = rawScore.div(maxScore).mul(100);
        const weightedContribution = percentage.mul(weight).div(100);

        totalWeightedScore = totalWeightedScore.add(weightedContribution);
        totalRawScore = totalRawScore.add(rawScore);
        totalWeight += config.weightPercentage;
      }
    }

    const allComponentsPresent = configs.every((config: any) => {
      const result = results.find((r: any) => r.assessmentDefId === config.assessmentDefId);
      return !!result && ((result as any).rawScore != null || (result as any).isAbsent);
    });

    // Cross-exam aggregate must only be final when every component is present.
    if (isCrossExamTarget && !allComponentsPresent) {
      return {
        totalRawScore: totalRawScore.toNumber(),
        totalWeightedScore: null,
        finalPercentage: null,
        finalGrade: null,
        finalRemark: null,
        points: null,
        gpa: null,
      };
    }

    if (totalWeight === 0 || !hasAllMandatory) {
      if (allowLegacyFallback) {
        const fallback = await this.getLegacyResultFallback(studentId, subjectId, termId, classId, schoolId, cache);
        if (fallback.finalPercentage != null) return fallback;
      }
      return {
        totalRawScore: totalRawScore.toNumber(),
        totalWeightedScore: null,
        finalPercentage: null,
        finalGrade: null,
        finalRemark: null,
        points: null,
        gpa: null,
      };
    }

    const finalPercentage = totalWeightedScore.toNumber();
    const gradeResult = await this.computeGradeFull(
      finalPercentage,
      classId,
      subjectId,
      termId,
      schoolId,
      cache,
    );

    return {
      totalRawScore: totalRawScore.toNumber(),
      totalWeightedScore: totalWeightedScore.toNumber(),
      finalPercentage,
      finalGrade: gradeResult.grade,
      finalRemark: gradeResult.remark,
      points: gradeResult.points ?? null,
      gpa: gradeResult.gpa ?? null,
    };
  }

  private async getLegacyResultFallback(
    studentId: string,
    subjectId: string,
    termId: string,
    classId: string,
    schoolId: string,
    cache?: Map<string, any>,
  ): Promise<{
    totalRawScore: number | null;
    totalWeightedScore: number | null;
    finalPercentage: number | null;
    finalGrade: string | null;
    finalRemark: string | null;
    points: number | null;
    gpa: number | null;
  }> {
    const legacy = await this.prisma.result.findUnique({
      where: { studentId_subjectId_termId: { studentId, subjectId, termId } },
    });

    if (!legacy || legacy.score == null) {
      return {
        totalRawScore: null,
        totalWeightedScore: null,
        finalPercentage: null,
        finalGrade: null,
        finalRemark: null,
        points: null,
        gpa: null,
      };
    }

    const gradeResult = await this.computeGradeFull(
      legacy.score,
      classId,
      subjectId,
      termId,
      schoolId,
      cache,
    ).catch(() => null);

    return {
      totalRawScore: legacy.score,
      totalWeightedScore: legacy.score,
      finalPercentage: legacy.score,
      finalGrade: gradeResult?.grade ?? legacy.grade ?? null,
      finalRemark: gradeResult?.remark ?? legacy.remark ?? null,
      points: gradeResult?.points ?? null,
      gpa: gradeResult?.gpa ?? null,
    };
  }

  async computeAllClassResults(
    classId: string,
    subjectId: string,
    termId: string,
    schoolId: string,
    examType = 'END_TERM',
    allowLegacyFallback = true,
  ): Promise<{
    computed: number;
    failed: number;
    results: any[];
  }> {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
      select: { studentId: true },
    });

    const studentIds = enrollments.map(e => e.studentId);
    const subjectMap = await this.studentSubjectService.getClassSubjectsForStudents(studentIds, classId);

    // A verification covers every student in the class. Process a bounded
    // number in parallel instead of awaiting the full class serially, while
    // keeping database pressure predictable. Gradient/config lookups are shared
    // across the whole pass via cache so the same class-level data is not
    // re-fetched once per student.
    const cache = new Map<string, any>();
    const studentResults = await mapBounded(enrollments, async (enrollment) => {
      const validSubjectIds = subjectMap.get(enrollment.studentId) ?? [];
      if (!validSubjectIds.includes(subjectId)) return null;

      try {
        const result = await this.computeWeightedTotal(
          enrollment.studentId,
          subjectId,
          termId,
          classId,
          schoolId,
          cache,
          examType,
          allowLegacyFallback,
        );

        if (!allowLegacyFallback && result.finalPercentage == null && result.totalRawScore == null && result.totalWeightedScore == null) {
          return null;
        }

        const existing = await this.prisma.computedResult.findUnique({
          where: {
            studentId_subjectId_termId_examType: {
              studentId: enrollment.studentId,
              subjectId,
              termId,
              examType,
            },
          },
          select: { id: true, finalPercentage: true, totalRawScore: true, isAbsent: true },
        });

        // Never overwrite an existing entered score with an incomplete/empty
        // recompute. Direct result-entry rows are authoritative until an
        // authorized user updates them; cross-exam aggregates should only replace
        // them when a complete aggregate value is actually computed.
        if (existing && result.finalPercentage == null && result.totalRawScore == null && result.totalWeightedScore == null && (existing.finalPercentage != null || existing.totalRawScore != null || existing.isAbsent)) {
          return existing;
        }

        return await this.prisma.computedResult.upsert({
          where: {
            studentId_subjectId_termId_examType: {
              studentId: enrollment.studentId,
              subjectId,
              termId,
              examType,
            },
          },
          update: {
            ...result,
            status: 'COMPUTED',
            computedAt: new Date(),
          },
          create: {
            studentId: enrollment.studentId,
            subjectId,
            termId,
            examType,
            classId,
            schoolId,
            ...result,
            status: 'COMPUTED',
            computedAt: new Date(),
          },
        });
      } catch (error) {
        this.logger.error(`Failed to compute result for student ${enrollment.studentId}: ${error.message}`);
        return { failedStudentId: enrollment.studentId };
      }
    }, 8);

    const computed = studentResults.filter((result): result is any => result !== null && !('failedStudentId' in result));
    const failed = studentResults
      .filter((result): result is { failedStudentId: string } => result !== null && 'failedStudentId' in result)
      .map(result => result.failedStudentId);

    this.logger.log(`Computed ${computed.length} results for class ${classId}, subject ${subjectId}, term ${termId}`);

    return {
      computed: computed.length,
      failed: failed.length,
      results: computed,
    };
  }

  async computeTermSummary(
    studentId: string,
    termId: string,
    schoolId: string,
  ): Promise<any> {
    const computedResults = await this.prisma.computedResult.findMany({
      where: {
        studentId,
        termId,
        status: 'COMPUTED',
      },
      include: {
        subject: true,
        class: true,
      },
    });

    if (computedResults.length === 0) {
      return null;
    }

    const classId = computedResults[0].classId;
    const validSubjectIds = await this.studentSubjectService.getClassSubjectsForStudent(studentId, classId);
    const filteredResults = computedResults.filter(r => validSubjectIds.includes(r.subjectId));
    if (filteredResults.length === 0) return null;

    const institutionType = await this.getSchoolInstitutionType(schoolId);
    const isPrimary = institutionType === 'PRIMARY_SCHOOL';
    const passThreshold = isPrimary ? 35 : 50;

    const classSize = await this.prisma.enrollment.count({
      where: { classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
    });

    const subjectsPassed = filteredResults.filter(r => {
      const percentage = r.finalPercentage ?? 0;
      return percentage >= passThreshold;
    }).length;

    const subjectsFailed = filteredResults.length - subjectsPassed;

    const avgPercentage = filteredResults.reduce((sum, r) => sum + (r.finalPercentage ?? 0), 0) / filteredResults.length;

    const overallGradeResult = await this.computeGradeFull(
      avgPercentage,
      classId,
      null,
      termId,
      schoolId,
    );

    const sortedByPercentage = [...filteredResults].sort((a, b) => (b.finalPercentage ?? 0) - (a.finalPercentage ?? 0));
    const strengths = sortedByPercentage.slice(0, 3).map(r => r.subject.name);
    const weaknesses = sortedByPercentage.slice(-3).reverse().map(r => r.subject.name);

    const avgGpa = filteredResults.some(r => r.gpa !== null)
      ? filteredResults.reduce((sum, r) => sum + (r.gpa ?? 0), 0) / filteredResults.filter(r => r.gpa !== null).length
      : null;

    // Aggregate points = best 6 subject points (never below the ECZ floor of 6),
    // consistent with report cards and rankings.
    const sortedPoints = filteredResults
      .map(r => r.points ?? 0)
      .filter(p => p > 0)
      .sort((a, b) => a - b);
    const totalPoints = sortedPoints.length > 0
      ? Math.max(ECZ_MIN_BEST_SIX_POINTS, sortedPoints.slice(0, 6).reduce((sum, p) => sum + p, 0))
      : 0;

    return {
      studentId,
      termId,
      classId,
      schoolId,
      totalSubjects: filteredResults.length,
      subjectsPassed,
      subjectsFailed,
      overallPercentage: parseFloat(avgPercentage.toFixed(2)),
      overallGrade: overallGradeResult.grade,
      overallRemark: overallGradeResult.remark,
      gpa: avgGpa ? parseFloat(avgGpa.toFixed(2)) : null,
      totalPoints: parseFloat(totalPoints.toFixed(2)),
      classSize,
      strengths,
      weaknesses,
      status: 'COMPUTED',
      computedAt: new Date(),
    };
  }

  async createGradingPolicy(schoolId: string, data: {
    name: string;
    code: string;
    description?: string;
    type?: string;
    isDefault?: boolean;
    scales: {
      minScore: number;
      maxScore: number;
      grade: string;
      remark: string;
      points?: number;
      gpa?: number;
      color?: string;
      sortOrder?: number;
    }[];
  }) {
    return this.prisma.$transaction(async (tx) => {
      if (data.isDefault) {
        await tx.gradingPolicy.updateMany({
          where: { schoolId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const policy = await tx.gradingPolicy.create({
        data: {
          schoolId,
          name: data.name,
          code: data.code,
          description: data.description,
          type: data.type as any || 'PERCENTAGE',
          isDefault: data.isDefault ?? false,
        },
      });

      const scales = await Promise.all(
        data.scales.map(scale =>
          tx.gradingScale.create({
            data: {
              policyId: policy.id,
              minScore: scale.minScore,
              maxScore: scale.maxScore,
              grade: scale.grade,
              remark: scale.remark,
              points: scale.points,
              gpa: scale.gpa,
              color: scale.color,
              sortOrder: scale.sortOrder ?? 0,
            },
          }),
        ),
      );

      return { policy, scales };
    });
  }

  async getGradingPolicies(schoolId: string) {
    return this.prisma.gradingPolicy.findMany({
      where: { schoolId, active: true },
      include: {
        scales: {
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: { isDefault: 'desc' },
    });
  }

  async getGradingPolicyById(id: string) {
    return this.prisma.gradingPolicy.findUnique({
      where: { id },
      include: {
        scales: { orderBy: { sortOrder: 'asc' } },
        classPolicies: {
          include: {
            class: { select: { id: true, name: true } },
            subject: { select: { id: true, name: true, code: true } },
            term: { select: { id: true, name: true } },
          },
        },
      },
    });
  }

  async getClassTermReport(classId: string, termId: string, schoolId: string) {
    const computedResults = await this.prisma.computedResult.findMany({
      where: { classId, termId, schoolId, status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] } },
      include: {
        student: {
          select: { id: true, firstName: true, lastName: true, admissionNumber: true },
        },
        subject: {
          select: { id: true, name: true, code: true },
        },
      },
      orderBy: [
        { student: { lastName: 'asc' } },
        { subject: { name: 'asc' } },
      ],
    });

    const enrollments = await this.prisma.enrollment.count({
      where: { classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
    });

    const subjectAverages: Record<string, { count: number; total: number; name: string }> = {};
    for (const r of computedResults as any[]) {
      if (r.finalPercentage != null) {
        if (!subjectAverages[r.subjectId]) {
          subjectAverages[r.subjectId] = { count: 0, total: 0, name: r.subject?.name || '' };
        }
        subjectAverages[r.subjectId].count++;
        subjectAverages[r.subjectId].total += r.finalPercentage;
      }
    }

    const subjectSummary = Object.entries(subjectAverages).map(([id, data]) => ({
      subjectId: id,
      subjectName: data.name,
      averagePercentage: parseFloat((data.total / data.count).toFixed(2)),
      studentCount: data.count,
    }));

    const classAverage = computedResults.length > 0
      ? parseFloat((computedResults.reduce((s, r) => s + (r.finalPercentage ?? 0), 0) / computedResults.length).toFixed(2))
      : null;

    return {
      classId,
      termId,
      totalStudents: enrollments,
      studentsWithResults: computedResults.length
        ? [...new Set(computedResults.map(r => r.studentId))].length
        : 0,
      classAverage,
      subjectSummary,
      results: (computedResults as any[]).map(r => ({
        studentId: r.studentId,
        studentName: `${r.student?.firstName || ''} ${r.student?.lastName || ''}`.trim(),
        admissionNumber: r.student?.admissionNumber || null,
        subjectId: r.subjectId,
        subjectName: r.subject?.name || '',
        totalRawScore: r.totalRawScore,
        finalPercentage: r.finalPercentage,
        finalGrade: r.finalGrade,
        finalRemark: r.finalRemark,
        points: r.points,
        classRank: r.classRank,
        subjectRank: r.subjectRank,
      })),
    };
  }

  async assignGradingPolicy(data: {
    classId: string;
    subjectId?: string;
    termId?: string;
    policyId: string;
    schoolId: string;
  }) {
    return this.prisma.classGradingPolicy.upsert({
      where: {
        classId_subjectId_termId_policyId: {
          classId: data.classId,
          subjectId: data.subjectId || '',
          termId: data.termId || '',
          policyId: data.policyId,
        },
      },
      update: { policyId: data.policyId },
      create: {
        classId: data.classId,
        subjectId: data.subjectId,
        termId: data.termId,
        policyId: data.policyId,
        schoolId: data.schoolId,
      },
      include: {
        policy: {
          include: { scales: { orderBy: { sortOrder: 'asc' } } },
        },
      },
    });
  }

  async getActiveGradingPolicy(
    classId: string,
    subjectId: string | null,
    termId: string | null,
    schoolId: string,
  ) {
    const policies = await this.prisma.classGradingPolicy.findMany({
      where: {
        classId,
        schoolId,
        ...(subjectId ? { subjectId } : { subjectId: null }),
        ...(termId ? { termId } : { termId: null }),
      },
      include: { policy: true },
      orderBy: [
        { subjectId: 'desc' },
        { termId: 'desc' },
      ],
    });

    if (policies.length > 0) {
      return policies[0].policy;
    }

    return this.prisma.gradingPolicy.findFirst({
      where: {
        schoolId,
        isDefault: true,
        active: true,
      },
    });
  }

  async createPrimaryLowerPolicy(schoolId: string) {
    return this.createGradingPolicy(schoolId, {
      name: 'Primary Lower (Grades 1-4) - Competency Based',
      code: 'PRIMARY_LOWER',
      type: 'COMPETENCY',
      isDefault: false,
      scales: [
        { minScore: 80, maxScore: 100, grade: 'A', remark: 'Outstanding', points: 5, gpa: 4.0, sortOrder: 1 },
        { minScore: 65, maxScore: 79, grade: 'B', remark: 'Very Good', points: 4, gpa: 3.5, sortOrder: 2 },
        { minScore: 50, maxScore: 64, grade: 'C', remark: 'Good', points: 3, gpa: 3.0, sortOrder: 3 },
        { minScore: 35, maxScore: 49, grade: 'D', remark: 'Needs Improvement', points: 2, gpa: 2.0, sortOrder: 4 },
        { minScore: 0, maxScore: 34, grade: 'E', remark: 'Below Expectation', points: 1, gpa: 1.0, sortOrder: 5 },
      ],
    });
  }

  async createPrimaryUpperPolicy(schoolId: string) {
    return this.createGradingPolicy(schoolId, {
      name: 'Primary Upper (Grades 5-6) - Standard',
      code: 'PRIMARY_UPPER',
      type: 'PERCENTAGE',
      isDefault: false,
      scales: [
        { minScore: 80, maxScore: 100, grade: 'A', remark: 'Excellent', points: 5, gpa: 4.0, sortOrder: 1 },
        { minScore: 65, maxScore: 79, grade: 'B', remark: 'Very Good', points: 4, gpa: 3.5, sortOrder: 2 },
        { minScore: 50, maxScore: 64, grade: 'C', remark: 'Good', points: 3, gpa: 3.0, sortOrder: 3 },
        { minScore: 35, maxScore: 49, grade: 'D', remark: 'Pass', points: 2, gpa: 2.0, sortOrder: 4 },
        { minScore: 0, maxScore: 34, grade: 'F', remark: 'Fail', points: 1, gpa: 0, sortOrder: 5 },
      ],
    });
  }

  async createPrimaryDefaultPolicy(schoolId: string) {
    return this.createGradingPolicy(schoolId, {
      name: 'Primary School Default Grading',
      code: 'PRIMARY_DEFAULT',
      type: 'PERCENTAGE',
      isDefault: true,
      scales: [
        { minScore: 80, maxScore: 100, grade: 'A', remark: 'Excellent', points: 5, gpa: 4.0, sortOrder: 1 },
        { minScore: 65, maxScore: 79, grade: 'B', remark: 'Very Good', points: 4, gpa: 3.5, sortOrder: 2 },
        { minScore: 50, maxScore: 64, grade: 'C', remark: 'Good', points: 3, gpa: 3.0, sortOrder: 3 },
        { minScore: 35, maxScore: 49, grade: 'D', remark: 'Pass', points: 2, gpa: 2.0, sortOrder: 4 },
        { minScore: 0, maxScore: 34, grade: 'F', remark: 'Fail', points: 1, gpa: 0, sortOrder: 5 },
      ],
    });
  }

  async getSchoolInstitutionType(schoolId: string): Promise<string | null> {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      include: { institutionType: { select: { code: true } } },
    });
    return school?.institutionType?.code ?? null;
  }

  async createEczZambiaPolicy(schoolId: string) {
    return this.createGradingPolicy(schoolId, {
      name: 'ECZ Zambia Grading System',
      code: 'ECZ_ZM',
      type: 'ECZ_ZAMBIA',
      isDefault: true,
      scales: [
        { minScore: 75, maxScore: 100, grade: '1', remark: 'Distinction', points: 1, gpa: 4.0, sortOrder: 1 },
        { minScore: 70, maxScore: 74, grade: '2', remark: 'Distinction', points: 2, gpa: 3.75, sortOrder: 2 },
        { minScore: 65, maxScore: 69, grade: '3', remark: 'Merit', points: 3, gpa: 3.5, sortOrder: 3 },
        { minScore: 60, maxScore: 64, grade: '4', remark: 'Merit', points: 4, gpa: 3.25, sortOrder: 4 },
        { minScore: 55, maxScore: 59, grade: '5', remark: 'Credit', points: 5, gpa: 3.0, sortOrder: 5 },
        { minScore: 50, maxScore: 54, grade: '6', remark: 'Credit', points: 6, gpa: 2.75, sortOrder: 6 },
        { minScore: 45, maxScore: 49, grade: '7', remark: 'Satisfactory', points: 7, gpa: 2.5, sortOrder: 7 },
        { minScore: 40, maxScore: 44, grade: '8', remark: 'Satisfactory', points: 8, gpa: 2.0, sortOrder: 8 },
        { minScore: 0, maxScore: 39, grade: '9', remark: 'Unsatisfactory', points: 9, gpa: 0, sortOrder: 9 },
      ],
    });
  }

  async createEczCompetencyPolicy(schoolId: string) {
    return this.createGradingPolicy(schoolId, {
      name: 'ECZ Competency Based (Forms 1-4)',
      code: 'ECZ_COMPETENCY',
      type: 'COMPETENCY',
      isDefault: false,
      scales: [
        { minScore: 70, maxScore: 100, grade: '1', remark: 'Outstanding', points: 1, gpa: 4.0, sortOrder: 1 },
        { minScore: 60, maxScore: 69, grade: '2', remark: 'Advanced', points: 2, gpa: 3.5, sortOrder: 2 },
        { minScore: 50, maxScore: 59, grade: '3', remark: 'Basic', points: 3, gpa: 3.0, sortOrder: 3 },
        { minScore: 40, maxScore: 49, grade: '4', remark: 'Satisfactory', points: 4, gpa: 2.0, sortOrder: 4 },
        { minScore: 0, maxScore: 39, grade: '5', remark: 'Unsatisfactory', points: 5, gpa: 0, sortOrder: 5 },
      ],
    });
  }

  async createGpaPolicy(schoolId: string) {
    return this.createGradingPolicy(schoolId, {
      name: 'GPA Grading System',
      code: 'GPA_4.0',
      type: 'GPA',
      isDefault: false,
      scales: [
        { minScore: 90, maxScore: 100, grade: 'A', remark: 'Excellent', points: 4, gpa: 4.0, sortOrder: 1 },
        { minScore: 80, maxScore: 89, grade: 'B+', remark: 'Very Good', points: 3.5, gpa: 3.5, sortOrder: 2 },
        { minScore: 70, maxScore: 79, grade: 'B', remark: 'Good', points: 3, gpa: 3.0, sortOrder: 3 },
        { minScore: 60, maxScore: 69, grade: 'C+', remark: 'Above Average', points: 2.5, gpa: 2.5, sortOrder: 4 },
        { minScore: 50, maxScore: 59, grade: 'C', remark: 'Average', points: 2, gpa: 2.0, sortOrder: 5 },
        { minScore: 40, maxScore: 49, grade: 'D', remark: 'Below Average', points: 1, gpa: 1.0, sortOrder: 6 },
        { minScore: 0, maxScore: 39, grade: 'F', remark: 'Fail', points: 0, gpa: 0, sortOrder: 7 },
      ],
    });
  }

  async createStandardPolicy(schoolId: string) {
    return this.createGradingPolicy(schoolId, {
      name: 'Standard Percentage System',
      code: 'STANDARD',
      type: 'PERCENTAGE',
      isDefault: false,
      scales: [
        { minScore: 80, maxScore: 100, grade: 'A', remark: 'Excellent', points: 5, sortOrder: 1 },
        { minScore: 70, maxScore: 79, grade: 'B', remark: 'Very Good', points: 4, sortOrder: 2 },
        { minScore: 60, maxScore: 69, grade: 'C', remark: 'Good', points: 3, sortOrder: 3 },
        { minScore: 50, maxScore: 59, grade: 'D', remark: 'Satisfactory', points: 2, sortOrder: 4 },
        { minScore: 40, maxScore: 49, grade: 'E', remark: 'Pass', points: 1, sortOrder: 5 },
        { minScore: 0, maxScore: 39, grade: 'F', remark: 'Fail', points: 0, sortOrder: 6 },
      ],
    });
  }

  private institutionTypeCache = new Map<string, string | null>();

  private async getCachedInstitutionType(schoolId: string): Promise<string | null> {
    if (!this.institutionTypeCache.has(schoolId)) {
      const type = await this.getSchoolInstitutionType(schoolId);
      this.institutionTypeCache.set(schoolId, type);
    }
    return this.institutionTypeCache.get(schoolId);
  }

  async getDefaultGradeForSchool(percentage: number, schoolId: string): Promise<string> {
    const institutionType = await this.getCachedInstitutionType(schoolId);
    if (institutionType === 'PRIMARY_SCHOOL') {
      if (percentage >= 80) return 'A';
      if (percentage >= 65) return 'B';
      if (percentage >= 50) return 'C';
      if (percentage >= 35) return 'D';
      return 'E';
    }
    return this.getDefaultGrade(percentage);
  }

  async getDefaultRemarkForSchool(percentage: number, schoolId: string): Promise<string> {
    const institutionType = await this.getCachedInstitutionType(schoolId);
    if (institutionType === 'PRIMARY_SCHOOL') {
      if (percentage >= 80) return 'Excellent';
      if (percentage >= 65) return 'Very Good';
      if (percentage >= 50) return 'Good';
      if (percentage >= 35) return 'Pass';
      return 'Below Expectation';
    }
    return this.getDefaultRemark(percentage);
  }

  async getDefaultPointsForSchool(percentage: number, schoolId: string): Promise<number> {
    const institutionType = await this.getCachedInstitutionType(schoolId);
    if (institutionType === 'PRIMARY_SCHOOL') {
      if (percentage >= 80) return 5;
      if (percentage >= 65) return 4;
      if (percentage >= 50) return 3;
      if (percentage >= 35) return 2;
      return 1;
    }
    return this.getDefaultPoints(percentage);
  }

  private getDefaultGrade(percentage: number): string {
    if (percentage >= 75) return '1';
    if (percentage >= 70) return '2';
    if (percentage >= 65) return '3';
    if (percentage >= 60) return '4';
    if (percentage >= 55) return '5';
    if (percentage >= 50) return '6';
    if (percentage >= 45) return '7';
    if (percentage >= 40) return '8';
    return '9';
  }

  private getDefaultRemark(percentage: number): string {
    if (percentage >= 75) return 'Distinction';
    if (percentage >= 70) return 'Distinction';
    if (percentage >= 65) return 'Merit';
    if (percentage >= 60) return 'Merit';
    if (percentage >= 55) return 'Credit';
    if (percentage >= 50) return 'Credit';
    if (percentage >= 45) return 'Satisfactory';
    if (percentage >= 40) return 'Satisfactory';
    return 'Unsatisfactory';
  }

  private getDefaultPoints(percentage: number): number {
    if (percentage >= 75) return 1;
    if (percentage >= 70) return 2;
    if (percentage >= 65) return 3;
    if (percentage >= 60) return 4;
    if (percentage >= 55) return 5;
    if (percentage >= 50) return 6;
    if (percentage >= 45) return 7;
    if (percentage >= 40) return 8;
    return 9;
  }
}
