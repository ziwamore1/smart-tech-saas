import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { GradingEngineService } from '../grading-engine/grading-engine.service';
import { SocketGateway } from '../messaging/socket.gateway';
import { CompositeSubjectService } from '../composite-subject/composite-subject.service';
import { SchoolEventsGateway } from '../common/school-events.gateway';
import { normalizeExamType } from '../common/utils/exam-type.util';
import { mapBounded } from '../common/utils/concurrency.util';
import { SchoolActivityService } from '../common/services/school-activity.service';
import { ActivityEventType, ActivityCategory, ActivitySeverity } from '../common/types/activity-event.types';

export interface CreateAssessmentDefinitionDto {
  name: string;
  code: string;
  category?: string;
  examType?: string;
  description?: string;
  defaultMaxScore?: number;
  defaultWeight?: number;
  contributesToFinal?: boolean;
  termBased?: boolean;
  sortOrder?: number;
  active?: boolean;
}

export interface ConfigureTermAssessmentDto {
  classId: string;
  subjectId: string;
  termId: string;
  configurations: {
    assessmentDefId: string;
    maxScore: number;
    weightPercentage: number;
    mandatory?: boolean;
    sequenceOrder?: number;
    allowHalfMarks?: boolean;
    allowNegative?: boolean;
    decimalPlaces?: number;
    aggregateExamType?: string | null;
  }[];
}

export interface BulkScoreEntryDto {
  batchId?: string;
  classId: string;
  subjectId: string;
  termId: string;
  assessmentDefId: string;
  examType?: string;
  title?: string;
  description?: string;
  maxScore: number;
  scores: {
    studentId: string;
    rawScore: number | null;
    isAbsent?: boolean;
    absentCode?: 'X' | 'A';
    remarks?: string;
  }[];
  enteredBy: string;
}

export interface ScoreEntryDto {
  studentId: string;
  subjectId: string;
  termId: string;
  classId: string;
  assessmentDefId: string;
  examType?: string;
  rawScore: number | null;
  isAbsent?: boolean;
  absentCode?: 'X' | 'A';
  maxScore?: number;
  remarks?: string;
  enteredBy: string;
}

@Injectable()
export class AssessmentEngineService {
  private readonly logger = new Logger(AssessmentEngineService.name);

  constructor(
    private prisma: PrismaService,
    private gradingEngine: GradingEngineService,
    private socketGateway: SocketGateway,
    private compositeSubjectService: CompositeSubjectService,
    @Optional() private schoolEvents?: SchoolEventsGateway,
    @Optional() private readonly activityService?: SchoolActivityService,
  ) {}

  private async assertSheetEditable(schoolId: string, classId: string, termId: string, examType?: string | null) {
    const normalized = examType ? normalizeExamType(examType) : '';
    const lockedSheet = await this.prisma.resultSheet.findFirst({
      where: {
        schoolId,
        classId,
        termId,
        ...(normalized ? { examType: normalized } : {}),
        status: { in: ['PUBLISHED', 'LOCKED'] },
      },
      select: { status: true },
    });
    if (lockedSheet) {
      throw new ForbiddenException(`This result sheet is ${String(lockedSheet.status).toLowerCase()} and cannot be edited. Contact the Director to unlock it.`);
    }
  }

  private async emitLiveResult(schoolId: string, data: { classId: string; subjectId: string; termId: string; studentId?: string; score?: number | null; enteredBy?: string }) {
    try {
      const [teacher, subject, classEntity] = await Promise.all([
        data.enteredBy ? this.prisma.user.findUnique({ where: { id: data.enteredBy }, select: { id: true, firstName: true, lastName: true } }) : null,
        this.prisma.subject.findUnique({ where: { id: data.subjectId }, select: { id: true, name: true, code: true } }),
        this.prisma.class.findUnique({ where: { id: data.classId }, select: { id: true, name: true } }),
      ]);
      this.schoolEvents?.emitResultsLive(schoolId, {
        id: `${data.studentId || data.classId}-${data.subjectId}-${Date.now()}`,
        ...data,
        timestamp: new Date(),
        teacher,
        teacherName: teacher ? `${teacher.firstName} ${teacher.lastName}`.trim() : 'Teacher',
        subject,
        subjectName: subject?.name || 'Subject',
        class: classEntity,
        className: classEntity?.name || 'Class',
      });
    } catch (e: any) {
      this.logger.warn(`emitLiveResult failed: ${e.message}`);
    }
  }

  async createAssessmentDefinition(schoolId: string, data: CreateAssessmentDefinitionDto) {
    const existing = await this.prisma.assessmentDefinition.findUnique({
      where: { schoolId_code: { schoolId, code: data.code } },
    });

    if (existing) {
      throw new BadRequestException(`Assessment definition with code "${data.code}" already exists`);
    }

    return this.prisma.assessmentDefinition.create({
      data: {
        schoolId,
        name: data.name,
        code: data.code,
        category: data.category || 'continuous',
        examType: data.examType as any || undefined,
        description: data.description,
        defaultMaxScore: data.defaultMaxScore || 100,
        defaultWeight: data.defaultWeight || 0,
        contributesToFinal: data.contributesToFinal ?? true,
        termBased: data.termBased ?? true,
        sortOrder: data.sortOrder || 0,
      },
    });
  }

  async getAssessmentDefinitions(schoolId: string, activeOnly = true) {
    return this.prisma.assessmentDefinition.findMany({
      where: {
        schoolId,
        ...(activeOnly ? { active: true } : {}),
      },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async updateAssessmentDefinition(id: string, data: Partial<CreateAssessmentDefinitionDto>) {
    const existing = await this.prisma.assessmentDefinition.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Assessment definition not found');
    }

    return this.prisma.assessmentDefinition.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.code !== undefined && { code: data.code }),
        ...(data.category !== undefined && { category: data.category }),
        ...(data.examType !== undefined && { examType: data.examType as any || null }),
        ...(data.description !== undefined && { description: data.description || null }),
        ...(data.defaultMaxScore !== undefined && { defaultMaxScore: data.defaultMaxScore }),
        ...(data.defaultWeight !== undefined && { defaultWeight: data.defaultWeight }),
        ...(data.contributesToFinal !== undefined && { contributesToFinal: data.contributesToFinal }),
        ...(data.termBased !== undefined && { termBased: data.termBased }),
        ...(data.sortOrder !== undefined && { sortOrder: data.sortOrder }),
        ...(data.active !== undefined && { active: data.active }),
      },
    });
  }

  async deleteAssessmentDefinition(id: string) {
    const existing = await this.prisma.assessmentDefinition.findUnique({
      where: { id },
      include: { configurations: true },
    });

    if (!existing) {
      throw new NotFoundException('Assessment definition not found');
    }

    if (existing.configurations.length > 0) {
      throw new BadRequestException('Cannot delete assessment definition with active configurations');
    }

    return this.prisma.assessmentDefinition.delete({ where: { id } });
  }

  async configureTermAssessment(schoolId: string, data: ConfigureTermAssessmentDto) {
    const { classId, subjectId, termId, configurations } = data;

    const classExists = await this.prisma.class.findUnique({
      where: { id: classId },
      select: { schoolId: true },
    });

    if (!classExists || classExists.schoolId !== schoolId) {
      throw new NotFoundException('Class not found or access denied');
    }

    const termExists = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: { select: { schoolId: true } } },
    });

    if (!termExists || termExists.academicYear.schoolId !== schoolId) {
      throw new NotFoundException('Term not found or access denied');
    }

    // If every component assessment for the subject has been unconfigured
    // (all rows removed), automatically revert the subject to a single
    // aggregate assessment — the End of Term examination (or Mid-Term as a
    // fallback) — weighted 100%, so one score still drives the subject.
    let effectiveConfigs = configurations;
    if (!configurations || configurations.length === 0) {
      const fallbackDef = await this.prisma.assessmentDefinition.findFirst({
        where: {
          schoolId,
          active: true,
          examType: { in: ['END_TERM', 'MID_TERM'] },
        },
        orderBy: [
          { examType: 'asc' },
          { sortOrder: 'asc' },
        ],
        select: {
          id: true,
          defaultMaxScore: true,
          defaultWeight: true,
          examType: true,
        },
      });

      if (fallbackDef) {
        effectiveConfigs = [{
          assessmentDefId: fallbackDef.id,
          maxScore: fallbackDef.defaultMaxScore ?? 100,
          weightPercentage: 100,
          mandatory: true,
          sequenceOrder: 0,
          allowHalfMarks: true,
          allowNegative: false,
          decimalPlaces: 0,
        }];
        this.logger.log(
          `No configured assessments for class ${classId}, subject ${subjectId}, term ${termId} — ` +
          `reverting to single ${String(fallbackDef.examType).replace('_', '-')} assessment at 100%`,
        );
      }
    }

    const results = [];

    for (const config of effectiveConfigs) {
      const assessmentDef = await this.prisma.assessmentDefinition.findUnique({
        where: { id: config.assessmentDefId },
        select: { schoolId: true },
      });

      if (!assessmentDef || assessmentDef.schoolId !== schoolId) {
        throw new NotFoundException(`Assessment definition "${config.assessmentDefId}" not found`);
      }

      const result = await this.prisma.termAssessmentConfiguration.upsert({
        where: {
          classId_subjectId_termId_assessmentDefId: {
            classId,
            subjectId,
            termId,
            assessmentDefId: config.assessmentDefId,
          },
        },
        update: {
          maxScore: config.maxScore,
          weightPercentage: config.weightPercentage,
          mandatory: config.mandatory ?? false,
          sequenceOrder: config.sequenceOrder ?? 0,
          allowHalfMarks: config.allowHalfMarks ?? true,
          allowNegative: config.allowNegative ?? false,
          decimalPlaces: config.decimalPlaces ?? 0,
          aggregateExamType: config.aggregateExamType ? normalizeExamType(config.aggregateExamType) : (config.aggregateExamType === null ? null : undefined),
        },
        create: {
          classId,
          subjectId,
          termId,
          assessmentDefId: config.assessmentDefId,
          maxScore: config.maxScore,
          weightPercentage: config.weightPercentage,
          mandatory: config.mandatory ?? false,
          sequenceOrder: config.sequenceOrder ?? 0,
          allowHalfMarks: config.allowHalfMarks ?? true,
          allowNegative: config.allowNegative ?? false,
          decimalPlaces: config.decimalPlaces ?? 0,
          aggregateExamType: config.aggregateExamType ? normalizeExamType(config.aggregateExamType) : null,
        },
        include: {
          assessmentDef: true,
        },
      });

      results.push(result);
    }

    const submittedDefIds = effectiveConfigs.map((c) => c.assessmentDefId);
    const deleted = await this.prisma.termAssessmentConfiguration.deleteMany({
      where: {
        classId,
        subjectId,
        termId,
        assessmentDefId: { notIn: submittedDefIds },
      },
    });

    if (deleted.count > 0) {
      this.logger.log(`Removed ${deleted.count} deleted assessment configs for class ${classId}, subject ${subjectId}, term ${termId}`);
    }

    // Rebuild computed rows when configuration changes after component scores
    // already exist. This creates the selected aggregate target immediately
    // instead of requiring teachers to re-enter the component scores.
    const configuredExamTypes = new Set<string>();
    for (const config of results) {
      const examType = normalizeExamType(config.assessmentDef?.examType);
      configuredExamTypes.add(examType);
      try {
        await this.syncComputedResult(classId, subjectId, termId, schoolId, config.assessmentDefId, examType);
      } catch (error: any) {
        this.logger.warn(`Configuration resync failed for ${config.assessmentDefId}: ${error.message}`);
      }
    }
    for (const examType of configuredExamTypes) {
      try {
        await this.syncResultSheet(schoolId, classId, termId, 'SYSTEM', examType);
      } catch (error: any) {
        this.logger.warn(`Result sheet count sync failed for ${examType}: ${error.message}`);
      }
    }

    // Rebuild the selected cross-exam target even when no component itself
    // uses that exam type (for example, Mid-Term + End of Term components
    // configured to aggregate into an End-Term target).
    const aggregateTarget = this.resolveAggregateTarget(results as any[]);
    if (aggregateTarget) {
      configuredExamTypes.add(aggregateTarget);
      try {
        await this.syncComputedResult(classId, subjectId, termId, schoolId, undefined, aggregateTarget);
        await this.syncResultSheet(schoolId, classId, termId, 'SYSTEM', aggregateTarget);
      } catch (error: any) {
        this.logger.warn(`Aggregate target resync failed for ${aggregateTarget}: ${error.message}`);
      }
    }

    this.logger.log(`Configured ${results.length} assessment types for class ${classId}, subject ${subjectId}, term ${termId}`);

    return results;
  }

  async getTermAssessmentConfigurations(classId: string, subjectId: string, termId: string) {
    return this.prisma.termAssessmentConfiguration.findMany({
      where: { classId, subjectId, termId },
      include: {
        assessmentDef: true,
      },
      orderBy: { sequenceOrder: 'asc' },
    });
  }

  async updateTermAssessmentConfiguration(
    schoolId: string,
    classId: string,
    subjectId: string,
    termId: string,
    assessmentDefId: string,
    data: { weightPercentage?: number; maxScore?: number; mandatory?: boolean; aggregateExamType?: string | null }
  ) {
    const config = await this.prisma.termAssessmentConfiguration.findUnique({
      where: {
        classId_subjectId_termId_assessmentDefId: {
          classId,
          subjectId,
          termId,
          assessmentDefId,
        },
      },
    });

    if (!config) {
      throw new NotFoundException('Configuration not found');
    }

    return this.prisma.termAssessmentConfiguration.update({
      where: {
        classId_subjectId_termId_assessmentDefId: {
          classId,
          subjectId,
          termId,
          assessmentDefId,
        },
      },
      data: {
        ...(data.weightPercentage !== undefined && { weightPercentage: data.weightPercentage }),
        ...(data.maxScore !== undefined && { maxScore: data.maxScore }),
        ...(data.mandatory !== undefined && { mandatory: data.mandatory }),
        ...(data.aggregateExamType !== undefined && {
          aggregateExamType: data.aggregateExamType ? normalizeExamType(data.aggregateExamType) : null,
        }),
      },
      include: {
        assessmentDef: true,
      },
    });
  }

  private resolveAggregateTarget(allConfigs: any[]): string | null {
    const examTypes = allConfigs.map((c: any) => normalizeExamType(c.assessmentDef?.examType)).filter(Boolean);
    const unique = new Set(examTypes);
    const total = allConfigs.reduce((sum: number, c: any) => sum + (Number(c.weightPercentage) || 0), 0);
    const allWeighted = allConfigs.length > 1 && allConfigs.every((c: any) => Number(c.weightPercentage) > 0) && Math.abs(total - 100) < 0.001;
    if (unique.size <= 1 || !allWeighted || examTypes.length !== allConfigs.length) return null;
    const explicit = allConfigs.map((c: any) => c.aggregateExamType ? normalizeExamType(c.aggregateExamType) : null).filter(Boolean);
    if (explicit.length > 0) return explicit[0];
    // Default: if END_TERM participates with MID_TERM/others, aggregate to END_TERM.
    // If MID_TERM participates with non-END_TERM exam types, aggregate to MID_TERM.
    if (unique.has('END_TERM')) return 'END_TERM';
    if (unique.has('MID_TERM')) return 'MID_TERM';
    return examTypes[0];
  }

  private async syncComputedResult(
    classId: string,
    subjectId: string,
    termId: string,
    schoolId: string,
    assessmentDefId?: string,
    targetExamType?: string,
  ) {
    const allConfigs = await this.prisma.termAssessmentConfiguration.findMany({
      where: { classId, subjectId, termId },
      include: { assessmentDef: { select: { examType: true } } },
    });
    const triggeringDefinition = assessmentDefId
      ? await this.prisma.assessmentDefinition.findUnique({
          where: { id: assessmentDefId },
          select: { examType: true },
        })
      : null;
    const resolvedExamType = targetExamType
      ? normalizeExamType(targetExamType)
      : triggeringDefinition?.examType
        ? normalizeExamType(triggeringDefinition.examType)
        : null;
    const aggregateTarget = this.resolveAggregateTarget(allConfigs as any[]);
    const sameExamConfigs = resolvedExamType
      ? allConfigs.filter(c => normalizeExamType(c.assessmentDef.examType) === resolvedExamType)
      : allConfigs;
    const crossExamAggregate = !!(resolvedExamType && aggregateTarget && resolvedExamType === aggregateTarget);
    const configs = crossExamAggregate ? allConfigs : sameExamConfigs;

    // Resolve the academic year for this term so the enrollment query is
    // reliable even when the Term ↔ AcademicYear join is missing or the
    // nested Prisma query doesn't traverse correctly.
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      select: { academicYearId: true },
    });
    const enrollmentWhere: any = { classId, status: 'ACTIVE', student: { status: 'ACTIVE' } };
    if (term?.academicYearId) {
      enrollmentWhere.academicYearId = term.academicYearId;
    } else {
      // Fallback: derive academic year via the term relation
      enrollmentWhere.academicYear = { terms: { some: { id: termId } } };
    }
    const assignedStudents = await this.prisma.studentSubject.findMany({
      where: {
        classId,
        schoolId,
        subjectId,
        isActive: true,
        ...(term?.academicYearId
          ? { OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }] }
          : {}),
      },
      select: { studentId: true },
      distinct: ['studentId'],
    });
    if (assignedStudents.length > 0) {
      enrollmentWhere.studentId = { in: assignedStudents.map((row) => row.studentId) };
    }
    const enrollments = await this.prisma.enrollment.findMany({
      where: enrollmentWhere,
      select: { studentId: true },
    });

    // Fetch every applicable result for the class once instead of issuing one
    // query per student. Class-wide saves otherwise spend most of their time
    // waiting on N+1 round trips.
    const allStudentResults = await this.prisma.studentAssessmentResult.findMany({
      where: {
        subjectId,
        termId,
        classId,
        OR: [{ rawScore: { not: null } }, { isAbsent: true }],
      },
      include: { assessmentDef: { select: { examType: true } } },
    });
    const resultsByStudent = new Map<string, typeof allStudentResults>();
    for (const result of allStudentResults) {
      const list = resultsByStudent.get(result.studentId) || [];
      list.push(result);
      resultsByStudent.set(result.studentId, list);
    }
    // Entered scores must survive a component sync triggered by another
    // student. Load the current target rows so a sync for a student with no
    // component data can never delete or blank an existing result.
    const syncExamType = resolvedExamType || 'END_TERM';
    const existingComputed = await this.prisma.computedResult.findMany({
      where: { classId, subjectId, termId, examType: syncExamType },
      select: { id: true, studentId: true, finalPercentage: true, totalRawScore: true, isAbsent: true },
    });
    const existingComputedByStudent = new Map(existingComputed.map((row) => [row.studentId, row]));
    const gradeCache = new Map<string, any>();

    await mapBounded(enrollments, async (enrollment) => {
      // Include absent entries (rawScore is null when isAbsent) so that
      // students who were absent for every component are recognised instead
      // of being treated as having no data at all.
      const allResults = resultsByStudent.get(enrollment.studentId) || [];
      const results = crossExamAggregate
        ? allResults
        : resolvedExamType
        ? allResults.filter(r => {
            const metadataExamType = (r.metadata as any)?.examType
              ? normalizeExamType((r.metadata as any).examType)
              : null;
            if (metadataExamType) return metadataExamType === resolvedExamType;
            return normalizeExamType(r.assessmentDef.examType) === resolvedExamType;
          })
        : allResults;
      const absentResult = results.find(r => r.isAbsent);
      const absentCode = String(
        (absentResult?.metadata as any)?.absentCode
          || absentResult?.remarks?.match(/\[Absent-([XA])\]/i)?.[1]
          || 'X',
      ).toUpperCase();

      if (configs.length === 0) {
        const scoredResults = results.filter(r => r.rawScore != null);
        if (scoredResults.length > 0) {

          const totalRaw = scoredResults.reduce((s, r) => s + (r.rawScore ?? 0), 0);
          const totalMax = scoredResults.reduce((s, r) => s + (r.maxScore ?? 100), 0);
          const pct = totalMax > 0 ? parseFloat(((totalRaw / totalMax) * 100).toFixed(2)) : null;
          const grade = pct != null
            ? (await this.gradingEngine.computeGradeFull(pct, classId, subjectId, termId, schoolId, gradeCache)).grade
            : null;

          await this.prisma.computedResult.upsert({
            where: {
              studentId_subjectId_termId_examType: {
                studentId: enrollment.studentId,
                subjectId,
                termId,
                examType: resolvedExamType || 'END_TERM',
              },
            },
            update: { classId, schoolId, totalRawScore: totalRaw, finalPercentage: pct, finalGrade: grade, isAbsent: false, status: 'COMPUTED', computedAt: new Date() },
            create: {
              studentId: enrollment.studentId,
              subjectId, termId, examType: resolvedExamType || 'END_TERM', classId, schoolId,
              totalRawScore: totalRaw, finalPercentage: pct, finalGrade: grade, isAbsent: false, status: 'COMPUTED', computedAt: new Date(),
            },
          });
        } else if (results.length > 0) {
          // Absence-only data without configured assessments — keep the
          // subject flagged as ABSENT rather than silently scoring zero.
          await this.prisma.computedResult.upsert({
            where: {
              studentId_subjectId_termId_examType: {
                studentId: enrollment.studentId,
                subjectId,
                termId,
                examType: resolvedExamType || 'END_TERM',
              },
            },
            update: { classId, schoolId, totalRawScore: 0, finalPercentage: null, finalGrade: null, finalRemark: `ABSENT (${absentCode})`, points: null, isAbsent: true, status: 'COMPUTED', metadata: { absentCode }, computedAt: new Date() },
            create: {
              studentId: enrollment.studentId,
              subjectId, termId, examType: resolvedExamType || 'END_TERM', classId, schoolId,
              totalRawScore: 0, finalPercentage: null, finalGrade: null, finalRemark: `ABSENT (${absentCode})`, points: null, isAbsent: true, status: 'COMPUTED', metadata: { absentCode }, computedAt: new Date(),
            },
          });
        }

        return;
      }

      let totalWeighted = 0;
      let totalWeight = 0;

      for (const config of configs) {
        const result = results.find(r => r.assessmentDefId === config.assessmentDefId);
        if (result?.rawScore != null) {
          const pct = (result.rawScore / (config.maxScore || 100)) * 100;
          totalWeighted += pct * (config.weightPercentage / 100);
          totalWeight += config.weightPercentage;
        }
      }

      const finalPct = totalWeight > 0
        ? parseFloat(((totalWeighted / totalWeight) * 100).toFixed(2))
        : null;

      const finalGrade = finalPct != null
        ? (await this.gradingEngine.computeGradeFull(finalPct, classId, subjectId, termId, schoolId, gradeCache)).grade
        : null;

      const allFilled = configs.every(c => {
        const result = results.find(r => r.assessmentDefId === c.assessmentDefId);
        return result && (result.rawScore != null || result.isAbsent);
      });

      // The student has an entry for every configured component and all of
      // them are absences (entered as X/A) — the subject is ABSENT, not
      // missing. Persist an authoritative absent ComputedResult so entry
      // tables, view results and reports show Absent instead of a dash.
      const allComponentsAbsent =
        results.length > 0 &&
        configs.every(c => {
          const result = results.find(r => r.assessmentDefId === c.assessmentDefId);
          return result && result.isAbsent && result.rawScore == null;
        });

      // A cross-exam aggregate result is final, not a partial score normalized by
      // only the components entered so far. Keep it empty until all components are filled.
      if (crossExamAggregate && !allFilled) {
        const existing = existingComputedByStudent.get(enrollment.studentId);
        // This student has no component data at all. Leave any directly entered
        // score untouched instead of blanking it on behalf of other students.
        if (results.length === 0 && existing) return;
        await this.prisma.computedResult.upsert({
          where: {
            studentId_subjectId_termId_examType: {
              studentId: enrollment.studentId,
              subjectId,
              termId,
              examType: aggregateTarget!,
            },
          },
          update: { classId, schoolId, totalRawScore: null, totalWeightedScore: null, finalPercentage: null, finalGrade: null, finalRemark: null, points: null, isAbsent: false, status: 'PENDING', computedAt: null },
          create: { studentId: enrollment.studentId, subjectId, termId, examType: aggregateTarget!, classId, schoolId, totalRawScore: null, totalWeightedScore: null, finalPercentage: null, finalGrade: null, finalRemark: null, points: null, isAbsent: false, status: 'PENDING', computedAt: null },
        });
        return;
      }

      if (totalWeight > 0) {
        const existing = existingComputedByStudent.get(enrollment.studentId);
        // Incomplete component data must never replace a directly entered score.
        // Only a complete aggregate (all components filled) is authoritative.
        if (!allFilled && existing && (existing.finalPercentage != null || existing.isAbsent)) return;
        await this.prisma.computedResult.upsert({
          where: {
            studentId_subjectId_termId_examType: {
              studentId: enrollment.studentId,
              subjectId,
              termId,
              examType: resolvedExamType || 'END_TERM',
            },
          },
          update: {
            classId,
            schoolId,
            totalRawScore: results.reduce((s, r) => s + (r.rawScore ?? 0), 0),
            totalWeightedScore: totalWeighted,
            finalPercentage: finalPct,
            finalGrade,
            isAbsent: false,
            status: allFilled ? 'COMPUTED' : 'PENDING',
            computedAt: allFilled ? new Date() : null,
          },
          create: {
            studentId: enrollment.studentId,
            subjectId, termId, examType: resolvedExamType || 'END_TERM', classId, schoolId,
            totalRawScore: results.reduce((s, r) => s + (r.rawScore ?? 0), 0),
            totalWeightedScore: totalWeighted,
            finalPercentage: finalPct,
            finalGrade,
            isAbsent: false,
            status: allFilled ? 'COMPUTED' : 'PENDING',
            computedAt: allFilled ? new Date() : null,
          },
        });
      } else if (results.some(r => r.isAbsent)) {
        // Entries exist but none carry a usable score (absence-only data).
        const metadata = allComponentsAbsent ? { absentCode } : {};
        await this.prisma.computedResult.upsert({
          where: {
            studentId_subjectId_termId_examType: {
              studentId: enrollment.studentId,
              subjectId,
              termId,
              examType: resolvedExamType || 'END_TERM',
            },
          },
          update: {
            classId,
            schoolId,
            totalRawScore: 0,
            totalWeightedScore: null,
            finalPercentage: null,
            finalGrade: null,
            finalRemark: allComponentsAbsent ? `ABSENT (${absentCode})` : null,
            points: null,
            isAbsent: true,
            status: allComponentsAbsent && allFilled ? 'COMPUTED' : 'PENDING',
            metadata,
            computedAt: allComponentsAbsent && allFilled ? new Date() : null,
          },
          create: {
            studentId: enrollment.studentId,
            subjectId, termId, examType: resolvedExamType || 'END_TERM', classId, schoolId,
            totalRawScore: 0,
            totalWeightedScore: null,
            finalPercentage: null,
            finalGrade: null,
            finalRemark: allComponentsAbsent ? `ABSENT (${absentCode})` : null,
            points: null,
            isAbsent: true,
            status: allComponentsAbsent && allFilled ? 'COMPUTED' : 'PENDING',
            metadata,
            computedAt: allComponentsAbsent && allFilled ? new Date() : null,
          },
        });
      } else {
        // No components entered for this student. Only remove an empty phantom
        // row; never delete an entered score or absence because another
        // student's component save triggered this sync.
        const existing = existingComputedByStudent.get(enrollment.studentId);
        if (existing && existing.finalPercentage == null && existing.totalRawScore == null && !existing.isAbsent) {
          await this.prisma.computedResult.deleteMany({ where: { id: existing.id } });
        }
      }
    }, 10);
  }


  private async refreshCrossExamAggregateIfNeeded(
    classId: string,
    subjectId: string,
    termId: string,
    schoolId: string,
    savedExamType?: string,
  ) {
    const allConfigs = await this.prisma.termAssessmentConfiguration.findMany({
      where: { classId, subjectId, termId },
      include: { assessmentDef: { select: { examType: true } } },
    });
    const aggregateTarget = this.resolveAggregateTarget(allConfigs as any[]);
    if (!aggregateTarget) return;
    const saved = savedExamType ? normalizeExamType(savedExamType) : null;
    // Always ensure the aggregate target is computed when components span exam types.
    if (saved === aggregateTarget) return; // already computed by syncComputedResult
    await this.syncComputedResult(classId, subjectId, termId, schoolId, undefined, aggregateTarget);
  }
  private async syncResultSheet(
    schoolId: string,
    classId: string,
    termId: string,
    userId: string,
    examType?: string,
  ) {
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });
    if (!term) return;

    const resolvedExamType = normalizeExamType(examType);

    const totalStudents = await this.prisma.enrollment.count({
      where: { classId, academicYearId: term.academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
    });

    const sheet = await this.prisma.resultSheet.upsert({
      where: {
        classId_termId_examType: {
          classId,
          termId,
          examType: resolvedExamType,
        },
      },
      update: { totalStudents },
      create: {
        schoolId,
        classId,
        termId,
        academicYearId: term.academicYearId,
        examType: resolvedExamType,
        createdBy: userId || 'SYSTEM',
        status: 'DRAFT',
        totalStudents,
      },
    });

    const scoredStudents = await this.prisma.computedResult.findMany({
      where: {

        classId,
        termId,
        schoolId,
        examType: resolvedExamType,
        OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }],
        student: { status: 'ACTIVE' },
      },
      select: { studentId: true },
      distinct: ['studentId'],
    });

    await this.prisma.resultSheet.update({
      where: { id: sheet.id },
      data: {
        enteredCount: scoredStudents.length,
      },
    });

    try {
      await this.prisma.resultAuditLog.create({
        data: {
          schoolId,
          action: 'SCORES_UPDATED',
          entityType: 'RESULT_SHEET',
          entityId: sheet.id,
          classId,
          termId,
          performedBy: userId || 'SYSTEM',
          metadata: { scoredStudents: scoredStudents.length, totalStudents },
        },
      });
    } catch { }

    return sheet;
  }

  async bulkEnterScores(schoolId: string, data: BulkScoreEntryDto) {
    const { classId, subjectId, termId, assessmentDefId, maxScore, scores, enteredBy } = data;
    const entryExamType = data.examType ? normalizeExamType(data.examType) : null;

    const config = await this.prisma.termAssessmentConfiguration.findUnique({
      where: {
        classId_subjectId_termId_assessmentDefId: {
          classId,
          subjectId,
          termId,
          assessmentDefId,
        },
      },
    });

    const effectiveMaxScore = config?.maxScore || maxScore;
    const decimalPlaces = config?.decimalPlaces ?? 0;
    const allowNegative = config?.allowNegative ?? false;
    const allowHalfMarks = config?.allowHalfMarks ?? true;
    const def = await this.prisma.assessmentDefinition.findUnique({
      where: { id: assessmentDefId },
      select: { examType: true },
    });
    await this.assertSheetEditable(schoolId, classId, termId, data.examType || config?.aggregateExamType || def?.examType || entryExamType);

    const batch = await this.prisma.assessmentBatch.create({
      data: {
        schoolId,
        classId,
        subjectId,
        termId,
        assessmentDefId,
        title: data.title || `${assessmentDefId} Entry`,
        description: data.description,
        maxScore: effectiveMaxScore,
        totalStudents: scores.length,
        createdBy: enteredBy,
      },
    });

    // ── Pre-fetch grading system once (avoid N+1 DB calls per student) ──
    let gradingSystem: any = null;
    const cls = await this.prisma.class.findUnique({
      where: { id: classId },
      select: { gradingSystemId: true },
    });
    if (cls?.gradingSystemId) {
      gradingSystem = await this.prisma.gradingSystem.findUnique({
        where: { id: cls.gradingSystemId },
        include: { gradeScales: true },
      });
    }
    if (!gradingSystem) {
      gradingSystem = await this.prisma.gradingSystem.findFirst({
        where: { schoolId, isDefault: true },
        include: { gradeScales: true },
      });
    }
    if (!gradingSystem) {
      gradingSystem = await this.prisma.gradingSystem.findFirst({
        where: { schoolId },
        include: { gradeScales: true },
      });
    }

    // ── Pre-validate and compute grades in-memory ──
    const validScores: Array<{ entry: typeof scores[0]; roundedScore: number; weightedScore: number; grade: string | null }> = [];
    const validationErrors: Array<{ studentId: string; error: string }> = [];

    for (const scoreEntry of scores) {
      const isAbsent = scoreEntry.isAbsent || scoreEntry.absentCode === 'X' || scoreEntry.absentCode === 'A';
      if (isAbsent) {
        validScores.push({ entry: scoreEntry, roundedScore: 0, weightedScore: 0, grade: null });
        continue;
      }

      if (scoreEntry.rawScore !== null && scoreEntry.rawScore !== undefined) {
        if (!allowNegative && scoreEntry.rawScore < 0) {
          validationErrors.push({ studentId: scoreEntry.studentId, error: 'Negative scores not allowed' });
          continue;
        }
        if (scoreEntry.rawScore > effectiveMaxScore) {
          validationErrors.push({ studentId: scoreEntry.studentId, error: `Score ${scoreEntry.rawScore} exceeds max score ${effectiveMaxScore}` });
          continue;
        }
        if (!allowHalfMarks && !Number.isInteger(scoreEntry.rawScore)) {
          validationErrors.push({ studentId: scoreEntry.studentId, error: 'Half marks not allowed' });
          continue;
        }
      }

      const rawScore = scoreEntry.rawScore ?? null;
      const roundedScore = rawScore !== null ? parseFloat(rawScore.toFixed(decimalPlaces)) : null;
      const weightedScore = roundedScore !== null ? (roundedScore / effectiveMaxScore) * 100 : null;

      // In-memory grade lookup
      let grade: string | null = null;
      if (weightedScore !== null && gradingSystem?.gradeScales?.length > 0) {
        const scale = gradingSystem.gradeScales.find(
          (s: any) => weightedScore >= s.minScore && weightedScore < s.maxScore + 1,
        );
        grade = scale?.grade ?? null;
      }

      validScores.push({ entry: scoreEntry, roundedScore: roundedScore ?? 0, weightedScore: weightedScore ?? 0, grade });
    }

    // ── Execute upserts in transaction chunks ──
    const results: any[] = [];
    const CHUNK_SIZE = 50;

    for (let i = 0; i < validScores.length; i += CHUNK_SIZE) {
      const chunk = validScores.slice(i, i + CHUNK_SIZE);
      const chunkResults = await this.prisma.$transaction(async (tx) => {
        return Promise.all(chunk.map(async ({ entry, roundedScore, weightedScore, grade }) => {
          const isAbsent = entry.isAbsent || entry.absentCode === 'X' || entry.absentCode === 'A';
          const absentRemarks = isAbsent && entry.absentCode
            ? `[Absent-${entry.absentCode}] ${entry.remarks || ''}`.trim()
            : isAbsent ? `[Absent] ${entry.remarks || ''}`.trim() : null;

          const result = await tx.studentAssessmentResult.upsert({
            where: {
              studentId_subjectId_termId_assessmentDefId: {
                studentId: entry.studentId,
                subjectId,
                termId,
                assessmentDefId,
              },
            },
            update: {
              rawScore: isAbsent ? null : roundedScore,
              maxScore: effectiveMaxScore,
              weightedScore: isAbsent ? null : weightedScore,
              percentage: isAbsent ? null : weightedScore,
              grade: isAbsent ? null : grade,
              isAbsent,
              remarks: absentRemarks || entry.remarks || null,
              metadata: { ...(entryExamType ? { examType: entryExamType } : {}), ...(isAbsent ? { absentCode: entry.absentCode || 'X' } : {}) },
              enteredBy,
              status: 'SUBMITTED',
              batchId: batch.id,
            },
            create: {
              studentId: entry.studentId,
              subjectId,
              termId,
              classId,
              assessmentDefId,
              rawScore: isAbsent ? null : roundedScore,
              maxScore: effectiveMaxScore,
              weightedScore: isAbsent ? null : weightedScore,
              percentage: isAbsent ? null : weightedScore,
              grade: isAbsent ? null : grade,
              isAbsent,
              remarks: absentRemarks || entry.remarks || null,
              metadata: { ...(entryExamType ? { examType: entryExamType } : {}), ...(isAbsent ? { absentCode: entry.absentCode || 'X' } : {}) },
              enteredBy,
              status: 'SUBMITTED',
              batchId: batch.id,
            },
          });
          return result;
        }));
      }, { maxWait: 30000, timeout: 60000 });

      results.push(...chunkResults);
    }

    await this.prisma.assessmentBatch.update({
      where: { id: batch.id },
      data: {
        enteredCount: results.filter(r => r.rawScore !== null).length,
        status: 'IN_PROGRESS',
      },
    });

    this.logger.log(`Bulk entered ${results.length} scores for batch ${batch.id}`);

    let sheet: any = null;

    await (async () => {
      try {
        await this.syncComputedResult(classId, subjectId, termId, schoolId, assessmentDefId, data.examType);
        // Refresh the configured aggregate after the component save without delaying the save response.
        const enteredExamType = normalizeExamType(data.examType || def?.examType);
        await this.refreshCrossExamAggregateIfNeeded(classId, subjectId, termId, schoolId, enteredExamType);
        sheet = await this.syncResultSheet(
          schoolId, classId, termId, enteredBy,
          (data.examType || def?.examType) as string | undefined,
        );
      } catch (error: any) {
        this.logger.warn(`Post-save result sync failed: ${error.message}`);
      }

      await this.compositeSubjectService.recomputeAllComposites(subjectId, classId, termId, schoolId);

      // Emit real-time WebSocket event (safe — server may be null in serverless)
      try {
        this.socketGateway.server?.emit?.(`result:updated:${schoolId}`, {
          classId,
          subjectId,
          termId,
          batchId: batch.id,

          sheetId: sheet?.id,
          enteredCount: results.filter(r => r.rawScore !== null).length,
          timestamp: new Date(),
        });
      } catch (e: any) {
        this.logger.warn(`WebSocket emit failed: ${e.message}`);
      }
      await this.emitLiveResult(schoolId, { classId, subjectId, termId, enteredBy, score: results[0]?.rawScore ?? null });

      const [enteredUser, enteredClass, enteredSubject] = await Promise.all([
        this.prisma.user.findUnique({ where: { id: enteredBy }, select: { firstName: true, lastName: true } }),
        this.prisma.class.findUnique({ where: { id: classId }, select: { name: true } }),
        this.prisma.subject.findUnique({ where: { id: subjectId }, select: { name: true } }),
      ]).catch(() => [null, null, null] as any);
      const enteredByName = enteredUser ? `${enteredUser.firstName ?? ''} ${enteredUser.lastName ?? ''}`.trim() : undefined;
      const className = enteredClass?.name;
      const subjectName = enteredSubject?.name;

      this.activityService?.publish({
        type: ActivityEventType.RESULT_BULK_ENTERED,
        category: ActivityCategory.RESULTS,
        severity: ActivitySeverity.SUCCESS,
        schoolId,
        userId: enteredBy,
        userName: enteredByName || undefined,
        title: 'Bulk results entered',
        description: `${results?.length || 0} scores entered for ${className || 'class'} - ${subjectName || 'subject'}`,
        metadata: { classId, subjectId, termId, count: results?.length || 0, teacherName: enteredByName, className, subjectName },
      });
    })().catch(error => this.logger.warn(`Post-save assessment sync failed: ${error.message}`));

    return {
      batch,

      results,
      validationErrors,
      summary: {
        total: scores.length,
        entered: results.filter(r => r.rawScore !== null).length,
        absent: results.filter(r => r.isAbsent).length,
        missing: results.filter(r => r.rawScore === null && !r.isAbsent).length,
        validationErrors: validationErrors.length,
      },
    };
  }

  async enterSingleScore(schoolId: string, data: ScoreEntryDto) {
    const entryExamType = data.examType ? normalizeExamType(data.examType) : null;
    const config = await this.prisma.termAssessmentConfiguration.findUnique({
      where: {
        classId_subjectId_termId_assessmentDefId: {
          classId: data.classId,
          subjectId: data.subjectId,
          termId: data.termId,
          assessmentDefId: data.assessmentDefId,
        },
      },
    });

    const effectiveMaxScore = config?.maxScore || data.maxScore || 100;
    const decimalPlaces = config?.decimalPlaces ?? 0;
    const singleDef = await this.prisma.assessmentDefinition.findUnique({
      where: { id: data.assessmentDefId },
      select: { examType: true },
    });
    await this.assertSheetEditable(schoolId, data.classId, data.termId, data.examType || config?.aggregateExamType || singleDef?.examType || entryExamType);

    const isAbsent = data.isAbsent || data.absentCode === 'X' || data.absentCode === 'A';

    if (isAbsent) {
      const absentRemarks = data.absentCode
        ? `[Absent-${data.absentCode}] ${data.remarks || ''}`.trim()
        : `[Absent] ${data.remarks || ''}`.trim();

      const result = await this.prisma.studentAssessmentResult.upsert({
        where: {
          studentId_subjectId_termId_assessmentDefId: {
            studentId: data.studentId,
            subjectId: data.subjectId,
            termId: data.termId,
            assessmentDefId: data.assessmentDefId,
          },
        },
        update: {
          rawScore: null,
          maxScore: effectiveMaxScore,
          weightedScore: null,
          percentage: null,
          grade: null,
          isAbsent: true,
          remarks: absentRemarks || null,
          metadata: { ...(entryExamType ? { examType: entryExamType } : {}), absentCode: data.absentCode || 'X' },
          enteredBy: data.enteredBy,
          status: 'SUBMITTED',
        },
        create: {
          studentId: data.studentId,
          subjectId: data.subjectId,
          termId: data.termId,
          classId: data.classId,
          assessmentDefId: data.assessmentDefId,
          rawScore: null,
          maxScore: effectiveMaxScore,
          weightedScore: null,
          percentage: null,
          grade: null,
          isAbsent: true,
          remarks: absentRemarks || null,
          metadata: { ...(entryExamType ? { examType: entryExamType } : {}), absentCode: data.absentCode || 'X' },
          enteredBy: data.enteredBy,
          status: 'SUBMITTED',
        },
      });

      // Sync computed results and result sheet for real-time web analytics
      await this.syncComputedResult(data.classId, data.subjectId, data.termId, schoolId, data.assessmentDefId, data.examType).catch(e =>
        this.logger.error(`syncComputedResult failed: ${e.message}`),
      );
      const absentDef = await this.prisma.assessmentDefinition.findUnique({
        where: { id: data.assessmentDefId },
        select: { examType: true },
      });
      const absentExamType = normalizeExamType(data.examType || absentDef?.examType);
      await this.refreshCrossExamAggregateIfNeeded(
        data.classId,
        data.subjectId,
        data.termId,
        schoolId,
        absentExamType,
      );
      await this.compositeSubjectService.recomputeAllComposites(data.subjectId, data.classId, data.termId, schoolId).catch(e =>
        this.logger.error(`composite recompute failed: ${e.message}`),
      );
      await this.syncResultSheet(
        schoolId, data.classId, data.termId, data.enteredBy,
        (data.examType || absentDef?.examType) as string | undefined,
      ).catch(e => {
        this.logger.error(`syncResultSheet failed: ${e.message}`);
      });

      // Emit real-time WebSocket event (safe — server may be null in serverless)
      try {
        this.socketGateway.server?.emit?.(`result:updated:${schoolId}`, {
          classId: data.classId,
          subjectId: data.subjectId,
          termId: data.termId,
          studentId: data.studentId,
          timestamp: new Date(),
        });
      } catch (e: any) {
        this.logger.warn(`WebSocket emit failed: ${e.message}`);
      }
      await this.emitLiveResult(schoolId, { classId: data.classId, subjectId: data.subjectId, termId: data.termId, studentId: data.studentId, enteredBy: data.enteredBy, score: null }).catch(() => {});

      this.activityService?.publish({
        type: ActivityEventType.RESULT_ENTERED,
        category: ActivityCategory.RESULTS,
        severity: ActivitySeverity.SUCCESS,
        schoolId,
        userId: data.enteredBy,
        title: 'Score entered',
        description: `Absent marked for a student`,
        metadata: { classId: data.classId, subjectId: data.subjectId, termId: data.termId, studentId: data.studentId, isAbsent: true },
      });

      return result;
    }

    if (data.rawScore !== null) {
      if (data.rawScore < 0 && !(config?.allowNegative)) {
        throw new BadRequestException('Negative scores not allowed');
      }

      if (data.rawScore > effectiveMaxScore) {
        throw new BadRequestException(`Score exceeds max score ${effectiveMaxScore}`);
      }
    }

    const roundedScore = data.rawScore !== null
      ? parseFloat(data.rawScore.toFixed(decimalPlaces))
      : null;

    const weightedScore = roundedScore !== null
      ? (roundedScore / effectiveMaxScore) * 100
      : null;

    const grade = weightedScore !== null
      ? await this.gradingEngine.computeGrade(weightedScore, data.classId, data.subjectId, data.termId, schoolId)
      : null;

    const result = await this.prisma.studentAssessmentResult.upsert({
      where: {
        studentId_subjectId_termId_assessmentDefId: {
          studentId: data.studentId,
          subjectId: data.subjectId,
          termId: data.termId,
          assessmentDefId: data.assessmentDefId,
        },
      },
      update: {
        rawScore: roundedScore,
        maxScore: effectiveMaxScore,
        weightedScore,
        percentage: weightedScore,
        grade,
        isAbsent: false,
        remarks: data.remarks || null,
        metadata: entryExamType ? { examType: entryExamType } : {},
        enteredBy: data.enteredBy,
        status: 'SUBMITTED',
      },
      create: {
        studentId: data.studentId,
        subjectId: data.subjectId,
        termId: data.termId,
        classId: data.classId,
        assessmentDefId: data.assessmentDefId,
        rawScore: roundedScore,
        maxScore: effectiveMaxScore,
        weightedScore,
        percentage: weightedScore,
        grade,
        isAbsent: false,
        remarks: data.remarks || null,
        metadata: entryExamType ? { examType: entryExamType } : {},
        enteredBy: data.enteredBy,
        status: 'SUBMITTED',
      },
    });

    const scoreDef = await this.prisma.assessmentDefinition.findUnique({
      where: { id: data.assessmentDefId },
      select: { examType: true },
    });

    // Sync computed results and result sheet for real-time web analytics
    await this.syncComputedResult(data.classId, data.subjectId, data.termId, schoolId, data.assessmentDefId, data.examType).catch(e =>
      this.logger.error(`syncComputedResult failed: ${e.message}`),
    );
    await this.refreshCrossExamAggregateIfNeeded(
      data.classId,
      data.subjectId,
      data.termId,
      schoolId,
      normalizeExamType(data.examType || scoreDef?.examType),
    ).catch(e => this.logger.error(`cross-exam syncComputedResult failed: ${e.message}`));
    // Recompute any composite subjects that include this subject
    await this.compositeSubjectService.recomputeAllComposites(data.subjectId, data.classId, data.termId, schoolId).catch(e =>
      this.logger.error(`composite recompute failed: ${e.message}`),
    );
    await this.syncResultSheet(
      schoolId, data.classId, data.termId, data.enteredBy,
      (data.examType || scoreDef?.examType) as string | undefined,
    ).catch(e => {
      this.logger.error(`syncResultSheet failed: ${e.message}`);
    });

    // Emit real-time WebSocket event (safe — server may be null in serverless)
    try {
      this.socketGateway.server?.emit?.(`result:updated:${schoolId}`, {
        classId: data.classId,
        subjectId: data.subjectId,
        termId: data.termId,
        studentId: data.studentId,
        timestamp: new Date(),
      });
    } catch (e: any) {
      this.logger.warn(`WebSocket emit failed: ${e.message}`);
    }
    await this.emitLiveResult(schoolId, { classId: data.classId, subjectId: data.subjectId, termId: data.termId, studentId: data.studentId, enteredBy: data.enteredBy, score: data.rawScore }).catch(() => {});

    const [enteredClass, enteredSubject] = await Promise.all([
      this.prisma.class.findUnique({ where: { id: data.classId }, select: { name: true } }),
      this.prisma.subject.findUnique({ where: { id: data.subjectId }, select: { name: true } }),
    ]).catch(() => [null, null] as any);

    this.activityService?.publish({
      type: ActivityEventType.RESULT_ENTERED,
      category: ActivityCategory.RESULTS,
      severity: ActivitySeverity.SUCCESS,
      schoolId,
      userId: data.enteredBy,
      title: 'Score entered',
      description: `${data.rawScore ?? 'No'} score for ${enteredClass?.name || 'class'} - ${enteredSubject?.name || 'subject'}`,
      metadata: { classId: data.classId, subjectId: data.subjectId, termId: data.termId, studentId: data.studentId, score: data.rawScore },
    });

    return result;
  }

  async getStudentResults(studentId: string, termId?: string) {
    return this.prisma.studentAssessmentResult.findMany({
      where: {
        studentId,
        ...(termId ? { termId } : {}),
      },
      include: {
        assessmentDef: true,
        subject: { select: { id: true, name: true, code: true } },
        term: { select: { id: true, name: true } },
        class: { select: { id: true, name: true } },
      },
      orderBy: [
        { term: { startDate: 'asc' } },
        { subject: { name: 'asc' } },
        { assessmentDef: { sortOrder: 'asc' } },
      ],
    });
  }

  async getClassResults(classId: string, subjectId: string, termId: string, assessmentDefId?: string, examType?: string) {
    const where: any = { classId, subjectId, termId };
    if (assessmentDefId) {
      where.assessmentDefId = assessmentDefId;
    }
    if (examType) {
      where.assessmentDef = { examType: normalizeExamType(examType) };
    }

    return this.prisma.studentAssessmentResult.findMany({
      where,
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
          },
        },
        assessmentDef: true,
      },
      orderBy: [
        { student: { lastName: 'asc' } },
        { student: { firstName: 'asc' } },
        { student: { id: 'asc' } },
        { assessmentDef: { sortOrder: 'asc' } },
      ],
    });
  }

  async getBatchResults(batchId: string) {
    const batch = await this.prisma.assessmentBatch.findUnique({
      where: { id: batchId },
      include: {
        assessmentDef: true,
        class: true,
        subject: true,
        term: true,
        results: {
          include: {
            student: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                admissionNumber: true,
              },
            },
          },
          orderBy: [
            { student: { lastName: 'asc' } },
            { student: { firstName: 'asc' } },
            { student: { id: 'asc' } },
          ],
        },
      },
    });

    if (!batch) {
      throw new NotFoundException('Batch not found');
    }

    return batch;
  }

  async verifyBatch(batchId: string, verifiedBy: string) {
    const batch = await this.prisma.assessmentBatch.findUnique({
      where: { id: batchId },
      include: { results: true },
    });

    if (!batch) {
      throw new NotFoundException('Batch not found');
    }

    const missingScores = batch.results.filter(r => r.rawScore === null && !r.isAbsent);

    if (missingScores.length > 0) {
      throw new BadRequestException(`${missingScores.length} scores are missing. Cannot verify batch.`);
    }

    await this.prisma.$transaction([
      this.prisma.assessmentBatch.update({
        where: { id: batchId },
        data: {
          status: 'VERIFIED',
          verifiedCount: batch.results.length,
          completedAt: new Date(),
        },
      }),
      this.prisma.studentAssessmentResult.updateMany({
        where: { batchId },
        data: {
          status: 'VERIFIED',
          verifiedBy,
          verifiedAt: new Date(),
        },
      }),
    ]);

    this.logger.log(`Batch ${batchId} verified by ${verifiedBy}`);

    return this.getBatchResults(batchId);
  }

  async lockBatch(batchId: string) {
    await this.prisma.$transaction([
      this.prisma.assessmentBatch.update({
        where: { id: batchId },
        data: { status: 'LOCKED' },
      }),
      this.prisma.studentAssessmentResult.updateMany({
        where: { batchId },
        data: { status: 'LOCKED' },
      }),
    ]);

    this.logger.log(`Batch ${batchId} locked`);

    return this.getBatchResults(batchId);
  }

  async getTeacherPendingAssessments(
    teacherId: string,
    schoolId: string,
    termId?: string,
    teacherIds?: string[],
    includeCompleted = false,
  ) {
    const selectedTerm = termId
      ? await this.prisma.term.findFirst({ where: { id: termId, academicYear: { schoolId } } })
      : await this.prisma.term.findFirst({ where: { academicYear: { schoolId }, isCurrent: true } });
    if (!selectedTerm) return [];

    const assignments = await this.prisma.teachingAssignment.findMany({
      where: {
        teacherId: { in: teacherIds?.length ? teacherIds : [teacherId] },
        schoolId,
        academicYearId: selectedTerm.academicYearId,
      },
      include: {
        class: true,
        subject: true,
        teacher: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    const pending = [];
    const classIds = [...new Set(assignments.map((assignment) => assignment.classId))];
    const subjectIds = [...new Set(assignments.map((assignment) => assignment.subjectId))];
    const [configs, enrollmentCounts, enteredCounts, examTypeCounts, examDefs] = await Promise.all([
      this.prisma.termAssessmentConfiguration.findMany({
        where: { termId: selectedTerm.id, classId: { in: classIds }, subjectId: { in: subjectIds } },
        include: { assessmentDef: true },
        orderBy: { sequenceOrder: 'asc' },
      }),
      this.prisma.enrollment.groupBy({
        by: ['classId'],
        where: { classId: { in: classIds }, academicYearId: selectedTerm.academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
        _count: { _all: true },
      }),
      this.prisma.studentAssessmentResult.groupBy({
        by: ['classId', 'subjectId', 'assessmentDefId', 'enteredBy'],
        where: {
          classId: { in: classIds },
          subjectId: { in: subjectIds },
          termId: selectedTerm.id,
          enteredBy: { in: teacherIds?.length ? teacherIds : [teacherId] },
          OR: [{ rawScore: { not: null } }, { isAbsent: true }],
        },
        _count: { _all: true },
      }),
      this.prisma.computedResult.groupBy({
        by: ['classId', 'subjectId', 'examType'],
        where: {
          schoolId,
          termId: selectedTerm.id,
          classId: { in: classIds },
          subjectId: { in: subjectIds },
          student: { status: 'ACTIVE' },
          OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }],
        },
        _count: { _all: true },
      }),
      this.prisma.assessmentDefinition.findMany({
        where: { schoolId, active: true, examType: { not: null } },
        select: { id: true, examType: true, name: true, defaultMaxScore: true, defaultWeight: true },
        orderBy: { sortOrder: 'asc' },
      }),
    ]);
    const enrolledByClass = new Map(enrollmentCounts.map((row) => [row.classId, row._count._all]));
    const enteredByKey = new Map(enteredCounts.map((row) => [`${row.classId}:${row.subjectId}:${row.assessmentDefId}:${row.enteredBy}`, row._count._all]));
    const configsByPair = new Map<string, typeof configs>();
    const configuredExamTypes = new Map<string, Set<string>>();
    for (const config of configs) {
      const key = `${config.classId}:${config.subjectId}`;
      const current = configsByPair.get(key) || [];
      current.push(config);
      configsByPair.set(key, current);
      if (config.assessmentDef.examType) {
        const examTypes = configuredExamTypes.get(key) || new Set<string>();
        examTypes.add(config.assessmentDef.examType);
        configuredExamTypes.set(key, examTypes);
      }
    }
    const examDefByType = new Map<string, (typeof examDefs)[number]>();
    for (const def of examDefs) {
      if (def.examType && !examDefByType.has(def.examType)) examDefByType.set(def.examType, def);
    }

    for (const assignment of assignments) {
      const enrolledStudents = enrolledByClass.get(assignment.classId) || 0;
      for (const config of configsByPair.get(`${assignment.classId}:${assignment.subjectId}`) || []) {
        const enteredCount = enteredByKey.get(`${assignment.classId}:${assignment.subjectId}:${config.assessmentDefId}:${assignment.teacherId}`) || 0;
        if (includeCompleted || enteredCount < enrolledStudents) {
          pending.push({
            teacherId: assignment.teacherId,
            teacherName: `${assignment.teacher.firstName || ''} ${assignment.teacher.lastName || ''}`.trim(),
            classId: assignment.classId,
            className: assignment.class.name,
            subjectId: assignment.subjectId,
            subjectName: assignment.subject.name,
            termId: selectedTerm.id,
            termName: selectedTerm.name,
            assessmentDefId: config.assessmentDefId,
            assessmentName: config.assessmentDef.name,
            maxScore: config.maxScore,
            weightPercentage: config.weightPercentage,
            totalStudents: enrolledStudents,
            enteredCount,
            missingCount: enrolledStudents - enteredCount,
            completionRate: enrolledStudents > 0 ? (enteredCount / enrolledStudents) * 100 : 0,
            completed: enteredCount >= enrolledStudents,
          });
        }
      }
    }

    for (const row of examTypeCounts) {
      const examType = row.examType || 'END_TERM';
      const key = `${row.classId}:${row.subjectId}`;
      if (configuredExamTypes.get(key)?.has(examType)) continue;

      const assignment = assignments.find(
        (item) => item.classId === row.classId && item.subjectId === row.subjectId,
      );
      if (!assignment) continue;

      const enrolledStudents = enrolledByClass.get(row.classId) || 0;
      const enteredCount = row._count._all;
      if (!includeCompleted && enteredCount >= enrolledStudents) continue;

      const def = examDefByType.get(examType);
      const examLabel = examType.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
      pending.push({
        teacherId: assignment.teacherId,
        teacherName: `${assignment.teacher.firstName || ''} ${assignment.teacher.lastName || ''}`.trim(),
        classId: row.classId,
        className: assignment.class.name,
        subjectId: row.subjectId,
        subjectName: assignment.subject.name,
        termId: selectedTerm.id,
        termName: selectedTerm.name,
        assessmentDefId: def?.id || `exam-type:${examType}`,
        assessmentName: def?.name || `${examLabel} Examination`,
        maxScore: def?.defaultMaxScore || 100,
        weightPercentage: def?.defaultWeight || 0,
        totalStudents: enrolledStudents,
        enteredCount,
        missingCount: Math.max(enrolledStudents - enteredCount, 0),
        completionRate: enrolledStudents > 0 ? Math.min((enteredCount / enrolledStudents) * 100, 100) : 0,
        completed: enrolledStudents > 0 && enteredCount >= enrolledStudents,
      });
    }

    return pending;
  }

  async getAssessmentCompletionStats(classId: string, subjectId: string, termId: string) {
    const configs = await this.prisma.termAssessmentConfiguration.findMany({
      where: { classId, subjectId, termId },
      include: { assessmentDef: true },
      orderBy: { sequenceOrder: 'asc' },
    });

    const enrolledStudents = await this.prisma.enrollment.count({
      where: { classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
    });

    const stats = [];

    for (const config of configs) {
      const enteredCount = await this.prisma.studentAssessmentResult.count({
          where: {
            classId,
            subjectId,
            termId,
            assessmentDefId: config.assessmentDefId,
            OR: [
              { rawScore: { not: null } },
              { isAbsent: true },
            ],
          },
        });

      stats.push({
        assessmentDefId: config.assessmentDefId,
        assessmentName: config.assessmentDef.name,
        assessmentCode: config.assessmentDef.code,
        maxScore: config.maxScore,
        weightPercentage: config.weightPercentage,
        totalStudents: enrolledStudents,
        enteredCount,
        missingCount: enrolledStudents - enteredCount,
        completionRate: enrolledStudents > 0 ? (enteredCount / enrolledStudents) * 100 : 0,
      });
    }

    return {
      classId,
      subjectId,
      termId,
      totalStudents: enrolledStudents,
      assessments: stats,
      overallCompletionRate: stats.length > 0
        ? stats.reduce((sum, s) => sum + s.completionRate, 0) / stats.length
        : 0,
    };
  }
}
