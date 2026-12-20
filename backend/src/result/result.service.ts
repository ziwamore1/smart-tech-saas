import { Injectable, ForbiddenException, NotFoundException, BadRequestException, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as XLSX from 'xlsx';
import * as ExcelJS from 'exceljs';
import { getSubjectShortcut } from '../common/subject-shortcuts';
import { ClassAccessService } from '../common/access/class-access.service';
import { SchoolEventsGateway } from '../common/school-events.gateway';
import { CompositeSubjectService } from '../composite-subject/composite-subject.service';
import { GradingEngineService } from '../grading-engine/grading-engine.service';
import { SchoolActivityService } from '../common/services/school-activity.service';
import { ActivityEventType, ActivityCategory, ActivitySeverity } from '../common/types/activity-event.types';
import { mapBounded } from '../common/utils/concurrency.util';
import { normalizeExamType, VALID_EXAM_TYPES } from '../common/utils/exam-type.util';

@Injectable()
export class ResultService {
  private readonly logger = new Logger(ResultService.name);

  constructor(
    private prisma: PrismaService,
    private classAccess: ClassAccessService,
    private compositeSubjectService: CompositeSubjectService,
    private gradingEngine: GradingEngineService,
    private schoolEvents?: SchoolEventsGateway,
    @Optional() private readonly activityService?: SchoolActivityService,
  ) {}

  private async emitLiveResult(data: {
    schoolId: string;
    termId: string;
    classId: string;
    subjectId: string;
    studentId: string;
    score: number | null;
    userId: string;
    examType: string;
    resultId?: string;
  }) {
    if (!this.schoolEvents) return;
    try {
      const timestamp = new Date();
      const [teacher, subject, classEntity] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: data.userId },
          select: { id: true, firstName: true, lastName: true },
        }),
        this.prisma.subject.findUnique({
          where: { id: data.subjectId },
          select: { id: true, name: true, code: true },
        }),
        this.prisma.class.findUnique({
          where: { id: data.classId },
          select: { id: true, name: true },
        }),
      ]);
      this.schoolEvents.emitResultsLive(data.schoolId, {
        id: data.resultId || `${data.studentId}:${data.subjectId}:${data.termId}:${data.examType}:${timestamp.getTime()}`,
        studentId: data.studentId,
        subjectId: data.subjectId,
        termId: data.termId,
        classId: data.classId,
        examType: data.examType,
        score: data.score,
        savedBy: data.userId,
        timestamp,
        action: 'result-saved',
        teacherName: teacher ? `${teacher.firstName} ${teacher.lastName}`.trim() : undefined,
        className: classEntity?.name,
        subjectName: subject?.name,
        teacher,
        class: classEntity,
        subject,
      });
    } catch (error: any) {
      this.logger.warn(`emitLiveResult failed: ${error.message}`);
    }
  }

  async findAll(
    schoolId: string,
    classId?: string,
    termId?: string,
    subjectId?: string,
    examType?: string,
  ) {
    const where: any = { schoolId };

    if (classId) {
      where.student = {
        enrollments: {
          some: {
            classId,
            academicYear: {
              terms: {
                some: { id: termId },
              },
            },
          },
        },
      };
    }

    if (termId) {
      where.termId = termId;
    }

    if (subjectId) {
      where.subjectId = subjectId;
    }

    where.student = { ...where.student, status: 'ACTIVE' };

    const results = await this.prisma.result.findMany({
      where,
      include: {
        student: true,
        subject: true,
        term: true,
      },
      orderBy: [
        { student: { lastName: 'asc' } },
        { student: { firstName: 'asc' } },
        { student: { id: 'asc' } },
        { subject: { name: 'asc' } },
      ],
    });

    // Attach grading/absence info from ComputedResult so the UI can show
    // points and respect "X"/"A" absent students in analytics.
    const studentIds = [...new Set(results.map((r) => r.studentId))];
    const subjectIds = [...new Set(results.map((r) => r.subjectId))];
    const computedMap = new Map<string, any>();

    if (studentIds.length > 0 && subjectIds.length > 0) {
      const computed = await this.prisma.computedResult.findMany({
        where: {
          schoolId,
          ...(termId ? { termId } : {}),
          studentId: { in: studentIds },
          subjectId: { in: subjectIds },
        },
        select: {
          studentId: true,
          subjectId: true,
          termId: true,
          examType: true,
          points: true,
          isAbsent: true,
          finalGrade: true,
          finalRemark: true,
          metadata: true,
        },
      });
      for (const c of computed) {
        computedMap.set(`${c.studentId}|${c.subjectId}|${c.termId}|${normalizeExamType(c.examType)}`, c);
      }
    }

    return results.map((r) => {
      const c = computedMap.get(`${r.studentId}|${r.subjectId}|${r.termId}|${normalizeExamType(examType || 'END_TERM')}`);
      const metadata = (c?.metadata || {}) as any;
      return {
        ...r,
        points: c?.isAbsent ? null : (c?.points ?? null),
        isAbsent: c?.isAbsent ?? false,
        absentCode: metadata?.absentCode ?? null,
        computed: c
          ? {
              points: c.points,
              isAbsent: c.isAbsent,
              finalGrade: c.finalGrade,
              finalRemark: c.finalRemark,
            }
          : null,
      };
    });
  }

  async findComputed(classId: string, termId: string, schoolId: string) {
    const rows = await this.prisma.computedResult.findMany({
      where: {
        schoolId,
        classId,
        termId,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
      include: {
        student: {
          select: { id: true, firstName: true, lastName: true, admissionNumber: true },
        },
        subject: { select: { id: true, name: true, code: true } },
      },
      orderBy: [
        { student: { lastName: 'asc' } },
        { student: { firstName: 'asc' } },
        { student: { id: 'asc' } },
        { subject: { name: 'asc' } },
      ],
    });

    // Composite subjects only exist for the senior band, so this short-circuits
    // for Forms 1-4 and other junior classes. Composite results are computed on
    // the fly (never stored), so we replace each student's component rows with
    // the composite row, mirroring the report-card generators.
    const candidates = await this.compositeSubjectService.getCompositeCandidatesForClass(classId, termId, schoolId);
    if (candidates.length === 0 || rows.length === 0) return rows;

    const compositeCache = new Map<string, any>();
    const gradeCache = new Map<string, any>();
    const byStudent = new Map<string, any[]>();
    for (const r of rows) {
      const arr = byStudent.get(r.studentId) ?? [];
      arr.push(r);
      byStudent.set(r.studentId, arr);
    }

    const output: any[] = [];
    for (const [studentId, studentRows] of byStudent) {
      const computedMap = new Map<string, { finalPercentage: number | null; totalRawScore?: number | null; subjectName: string }>();
      for (const r of studentRows) {
        computedMap.set(r.subjectId, {
          finalPercentage: r.finalPercentage ?? r.totalRawScore,
          totalRawScore: r.totalRawScore,
          subjectName: r.subject?.name ?? '',
        });
      }

      let studentResult = studentRows;
      for (const candidate of candidates) {
        const computed = await this.compositeSubjectService.computeCompositeForStudent(
          candidate.id, studentId, termId, classId, schoolId,
          compositeCache, gradeCache, computedMap,
        ).catch(() => null);
        if (!computed || computed.finalPercentage == null) continue;
        if (!computed.components.every((c: any) => c.present)) continue;

        const componentIds = new Set(computed.components.map((c: any) => c.subjectId));
        const base = studentResult.find((r: any) => componentIds.has(r.subjectId));
        if (!base) continue;

        studentResult = studentResult.filter((r: any) => !componentIds.has(r.subjectId));
        let compositePoints: number | null = computed.points ?? null;
        let compositeRemark: string | null = computed.finalRemark ?? null;
        if ((compositePoints == null || compositeRemark == null) && computed.finalPercentage != null) {
          try {
            const gradeResult = await this.gradingEngine.computeGradeFull(
              computed.finalPercentage, classId, candidate.id, termId, schoolId,
            );
            if (compositePoints == null) compositePoints = gradeResult.points ?? null;
            if (compositeRemark == null) compositeRemark = gradeResult.remark ?? null;
          } catch {
            compositePoints = compositePoints ?? null;
            compositeRemark = compositeRemark ?? null;
          }
        }
        studentResult.push({
          ...base,
          subjectId: candidate.id,
          subject: { id: candidate.id, name: candidate.name, code: candidate.code },
          finalPercentage: computed.finalPercentage,
          finalGrade: computed.finalGrade ?? null,
          finalRemark: compositeRemark,
          points: compositePoints,
          isComposite: true,
          isAbsent: false,
        });
      }

      studentResult.sort((a: any, b: any) => (a.subject?.name || '').localeCompare(b.subject?.name || ''));
      output.push(...studentResult);
    }

    return output.sort((a: any, b: any) =>
      (a.student?.lastName || '').localeCompare(b.student?.lastName || '')
      || (a.student?.firstName || '').localeCompare(b.student?.firstName || '')
      || (a.studentId || '').localeCompare(b.studentId || '')
      || (a.subject?.name || '').localeCompare(b.subject?.name || ''),
    );
  }

  async findOne(id: string, schoolId: string) {
    const result = await this.prisma.result.findUnique({
      where: { id },
      include: {
        student: true,
        subject: true,
        term: true,
      },
    });

    if (!result || result.schoolId !== schoolId) {
      throw new NotFoundException('Result not found');
    }

    return result;
  }

  async findByStudent(studentId: string, termId: string, schoolId: string) {
    let results = await this.prisma.computedResult.findMany({
      where: {
        studentId,
        termId,
        schoolId,
        status: { in: ['PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
      include: {
        subject: { select: { id: true, name: true, code: true } },
      },
      orderBy: { subject: { name: 'asc' } },
    });

    const resultClassId = results[0]?.classId;
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      select: { academicYearId: true },
    });
    const assignmentRows = resultClassId
      ? await this.prisma.studentSubject.findMany({
          where: {
            classId: resultClassId,
            schoolId,
            isActive: true,
            ...(term?.academicYearId
              ? { OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }] }
              : {}),
          },
          select: { studentId: true, subjectId: true },
          distinct: ['studentId', 'subjectId'],
        })
      : [];
    const hasExplicitAssignments = assignmentRows.length > 0;
    const assignmentsByStudent = new Map<string, Set<string>>();
    for (const row of assignmentRows) {
      if (!assignmentsByStudent.has(row.studentId)) assignmentsByStudent.set(row.studentId, new Set());
      assignmentsByStudent.get(row.studentId)!.add(row.subjectId);
    }
    if (hasExplicitAssignments) {
      results = results.filter((result) => assignmentsByStudent.get(result.studentId)?.has(result.subjectId) === true);
    }

    // Class position is the student's rank by average performance in the class,
    // matching report cards and analytics. Compute on the fly so it is always
    // correct even when stored classRank has not been populated yet.
    let classRank: number | null = null;
    const first = results[0];
    if (first?.classId) {
      const peers = await this.prisma.computedResult.findMany({
        where: {
          classId: first.classId,
          termId,
          schoolId,
          status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
          student: { status: 'ACTIVE' },
          isAbsent: false,
        },
        select: { studentId: true, subjectId: true, finalPercentage: true, totalRawScore: true, finalGrade: true },
      });
      const avgMap = new Map<string, { total: number; count: number }>();
      for (const p of peers) {
        if (hasExplicitAssignments && assignmentsByStudent.get(p.studentId)?.has((p as any).subjectId) !== true) continue;
        const score = p.finalPercentage ?? p.totalRawScore;
        if (score == null || p.finalGrade == null || p.finalGrade.trim() === '') continue;
        const existing = avgMap.get(p.studentId) ?? { total: 0, count: 0 };
        existing.total += score;
        existing.count += 1;
        avgMap.set(p.studentId, existing);
      }
      const ranked = Array.from(avgMap.entries())
        .map(([sid, d]) => ({ studentId: sid, average: d.count > 0 ? d.total / d.count : 0 }))
        .sort((a, b) => b.average - a.average);
      let lastRank = 0;
      let lastAvg: number | null = null;
      for (let i = 0; i < ranked.length; i++) {
        if (lastAvg === null || Math.abs(ranked[i].average - lastAvg) > 0.001) {
          lastRank = i + 1;
          lastAvg = ranked[i].average;
        }
        if (ranked[i].studentId === studentId) {
          classRank = lastRank;
          break;
        }
      }
    }

    return results.map(r => ({
      id: r.id,
      studentId: r.studentId,
      subjectId: r.subjectId,
      subject: { id: r.subject.id, name: r.subject.name, code: r.subject.code },
      score: r.isAbsent ? null : (r.finalPercentage ?? r.totalRawScore),
      finalPercentage: r.isAbsent ? null : (r.finalPercentage ?? r.totalRawScore),
      totalRawScore: r.totalRawScore,
      totalWeightedScore: r.totalWeightedScore,
      grade: r.finalGrade,
      remark: r.finalRemark,
      points: r.points,
      gradePoints: r.points,
      gpa: r.gpa,
       classRank: classRank ?? (!r.isAbsent && (r.finalPercentage ?? r.totalRawScore) != null && r.finalGrade ? r.classRank : null),
       subjectRank: !r.isAbsent && (r.finalPercentage ?? r.totalRawScore) != null && r.finalGrade ? r.subjectRank : null,
      isAbsent: r.isAbsent,
    }));
  }

  async create(
    userId: string,
    schoolId: string,
    studentId: string,
    subjectId: string,
    termId: string,
    score: number,
    roles: string[] = [],
    isSuperAdmin = false,
    examType?: string,
  ) {
    const normalizedExamType = normalizeExamType(examType);
    const writesLegacyResult = normalizedExamType === 'END_TERM';
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new ForbiddenException('Invalid term');
    }

    if (term.resultsLocked) {
      throw new ForbiddenException('Results are locked. Contact administrator.');
    }

    // Find the student's enrollment to get their class
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId,
        academicYearId: term.academicYearId,
        schoolId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
    });

    if (!enrollment) {
      throw new ForbiddenException('Student not enrolled in this academic year');
    }

    const [studentSubject, classSubjectAssignment] = await Promise.all([
      this.prisma.studentSubject.findFirst({
        where: {
          studentId,
          classId: enrollment.classId,
          subjectId,
          schoolId,
          isActive: true,
          OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }],
        },
        select: { id: true },
      }),
      this.prisma.studentSubject.findFirst({
        where: {
          classId: enrollment.classId,
          schoolId,
          isActive: true,
          OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }],
        },
        select: { id: true },
      }),
    ]);
    if (classSubjectAssignment && !studentSubject) {
      throw new ForbiddenException('Student is not assigned to this subject');
    }

    await this.classAccess.assertCanEnterResults(
      { id: userId, schoolId, roles, isSuperAdmin },
      enrollment.classId,
      subjectId,
      term.academicYearId,
    );

    const assignment = await this.prisma.teachingAssignment.findFirst({
      where: {
        teacherId: userId,
        subjectId,
        classId: enrollment.classId,
        academicYearId: term.academicYearId,
        schoolId,
      },
    });
    const teacherId = assignment?.teacherId || userId;

    const gradeData = await this.calculateGrade(score, schoolId, enrollment.classId);

    const existing = writesLegacyResult
      ? await this.prisma.result.findFirst({
          where: { studentId, subjectId, termId, schoolId, student: { status: 'ACTIVE' } },
        })
      : null;

    if (existing && writesLegacyResult) {
      const updated = await this.prisma.result.update({
        where: { id: existing.id },
        data: {
          score,
          grade: gradeData.grade,
          remark: gradeData.remark,
          teacherId,
        },
        include: { student: true, subject: true },
      });

      await this.prisma.computedResult.upsert({
        where: {
          studentId_subjectId_termId_examType: {
            studentId,
            subjectId,
            termId,
            examType: normalizedExamType,
          },
        },
        update: {
          classId: enrollment.classId,
          schoolId,

          totalRawScore: score,
          finalPercentage: score,
          finalGrade: gradeData.grade,
          finalRemark: gradeData.remark,
          points: gradeData.points,
          gpa: gradeData.gpa,
          status: 'COMPUTED',
          computedAt: new Date(),
        },
        create: {
          studentId,
          subjectId,
          termId,
          examType: normalizedExamType,
          classId: enrollment.classId,
          schoolId,
          totalRawScore: score,
          finalPercentage: score,
          finalGrade: gradeData.grade,
          finalRemark: gradeData.remark,
          points: gradeData.points,
          gpa: gradeData.gpa,
          status: 'COMPUTED',
          computedAt: new Date(),
        },
      });

      await this.syncExamResultsToAssessmentResults(schoolId, termId, [{
        studentId,
        subjectId,
        termId,
        classId: enrollment.classId,
        score,
        grade: gradeData.grade,
        remarks: gradeData.remark,
      }], userId, normalizedExamType).catch(error =>
        this.logger.warn(`Assessment result sync failed: ${error.message}`),
      );
      await this.refreshSheetAfterSave(
        schoolId, enrollment.classId, termId, term.academicYearId, userId, normalizedExamType,
      );

      void this.emitLiveResult({
        schoolId,
        termId,
        classId: enrollment.classId,
        subjectId,
        studentId,
        score,
        userId: teacherId,
        examType: normalizedExamType,
        resultId: updated.id,
      });

      return updated;
    }

    const created: any = writesLegacyResult
      ? await this.prisma.result.create({
          data: {
            studentId,
            subjectId,
            termId,
            teacherId,
            schoolId,
            score,
            grade: gradeData.grade,
            remark: gradeData.remark,
          },
          include: { student: true, subject: true },
        })
      : {
          id: `${studentId}:${subjectId}:${termId}:${normalizedExamType}`,
          studentId,
          subjectId,
          termId,
          score,
          subject: { id: subjectId },
        };

      await this.prisma.computedResult.upsert({
        where: {
          studentId_subjectId_termId_examType: {
            studentId,
            subjectId,
            termId,
            examType: normalizedExamType,
          },
        },
        update: {
          totalRawScore: score,
          finalPercentage: score,

          finalGrade: gradeData.grade,
          finalRemark: gradeData.remark,
          points: gradeData.points,
          gpa: gradeData.gpa,
          status: 'COMPUTED',
          computedAt: new Date(),
        },
        create: {
          studentId,
          subjectId,
          termId,
          examType: normalizedExamType,
          classId: enrollment.classId,
          schoolId,
          totalRawScore: score,
          finalPercentage: score,
          finalGrade: gradeData.grade,
          finalRemark: gradeData.remark,
          points: gradeData.points,
          gpa: gradeData.gpa,
          status: 'COMPUTED',
          computedAt: new Date(),
        },
      });

      await this.syncExamResultsToAssessmentResults(schoolId, termId, [{
        studentId,
        subjectId,
        termId,
        classId: enrollment.classId,
        score,
        grade: gradeData.grade,
        remarks: gradeData.remark,
      }], userId, normalizedExamType).catch(error =>
        this.logger.warn(`Assessment result sync failed: ${error.message}`),
      );

      // Recompute the exam-specific count so re-saving a score is idempotent
      // and cannot alter the other exam sheet.
      await this.refreshSheetAfterSave(
        schoolId, enrollment.classId, termId, term.academicYearId, userId, normalizedExamType,
      );

      // Recompute any composite subjects that include this subject
      await this.compositeSubjectService.recomputeAllComposites(subjectId, enrollment.classId, termId, schoolId).catch(e =>
        this.logger.warn(`Composite recompute failed for ${subjectId}: ${e.message}`),
      );

      // Emit real-time event so Director and other teachers see the update instantly
      const [teacher, classObj] = await Promise.all([
        this.prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } }),
        this.prisma.class.findUnique({ where: { id: enrollment.classId }, select: { name: true } }),
      ]);
      const teacherName = teacher ? `${teacher.firstName} ${teacher.lastName}`.trim() : undefined;
      const className = classObj?.name;
      const subjectName = created.subject?.name;

      if (this.schoolEvents) {
        this.schoolEvents.emitResultsSaved(schoolId, {
          classId: enrollment.classId,
          termId,
          subjectId,
          savedBy: userId,
          count: 1,
        });
        this.schoolEvents.emitResultsLive(schoolId, {
          id: created.id,
          classId: enrollment.classId,
          termId,
          subjectId,
          score,
          savedBy: userId,
          timestamp: new Date(),
          action: 'result-saved',
          teacherName,
          className,
          subjectName,
          teacher: teacher ? { id: userId, firstName: teacher.firstName, lastName: teacher.lastName } : undefined,
          class: classObj ? { id: enrollment.classId, name: classObj.name } : undefined,
          subject: created.subject ? { id: subjectId, name: created.subject.name } : undefined,
        });
      }

      this.activityService?.publish({
        type: ActivityEventType.RESULT_SAVED,
        category: ActivityCategory.RESULTS,
        severity: ActivitySeverity.SUCCESS,
        schoolId,
        userId,
        userName: teacherName,
        title: 'Result saved',
        description: `Score saved for ${className || 'class'} - ${subjectName || 'subject'}`,
        metadata: { classId: enrollment?.classId, subjectId, termId, score, teacherName, className, subjectName },
      });

      return created;
    }

  private async syncExamResultsToAssessmentResults(
    schoolId: string,
    termId: string,
    scores: Array<{
      studentId: string;
      subjectId: string;
      termId?: string;
      classId: string;
      score: number;
      isAbsent?: boolean;
      absentCode?: string;
      grade?: string | null;
      remarks?: string | null;
    }>,
    enteredBy: string,
    examType: string,
  ): Promise<void> {
    if (!scores.length || !VALID_EXAM_TYPES.includes(examType as any)) return;

    const classIds = [...new Set(scores.map(item => item.classId).filter(Boolean))];
    const subjectIds = [...new Set(scores.map(item => item.subjectId).filter(Boolean))];
    if (!classIds.length || !subjectIds.length) return;

    const configs = await this.prisma.termAssessmentConfiguration.findMany({
      where: {
        termId,
        classId: { in: classIds },
        subjectId: { in: subjectIds },
        assessmentDef: { schoolId, active: true, examType: examType as any },
      },
      select: { classId: true, subjectId: true, assessmentDefId: true, maxScore: true },
    });
    if (!configs.length) return;

    const configMap = new Map(configs.map(config => [`${config.classId}:${config.subjectId}`, config]));
    const CHUNK_SIZE = 100;

    for (let i = 0; i < scores.length; i += CHUNK_SIZE) {
      const chunk = scores.slice(i, i + CHUNK_SIZE);
      await this.prisma.$transaction(async (tx) => {
        await Promise.all(chunk.map(async (item) => {
          const config = configMap.get(`${item.classId}:${item.subjectId}`);
          if (!config) return;

          const isAbsent = !!item.isAbsent;
          const rawScore = isAbsent ? null : item.score;
          const weightedScore = isAbsent || config.maxScore <= 0 ? null : (item.score / config.maxScore) * 100;
          const metadata = {
            examType,
            ...(isAbsent ? { absentCode: item.absentCode || 'X' } : {}),
          };

          await tx.studentAssessmentResult.upsert({
            where: {
              studentId_subjectId_termId_assessmentDefId: {
                studentId: item.studentId,
                subjectId: item.subjectId,
                termId: item.termId || termId,
                assessmentDefId: config.assessmentDefId,
              },
            },
            update: {
              classId: item.classId,
              rawScore,
              maxScore: config.maxScore,
              weightedScore,
              percentage: weightedScore,
              grade: isAbsent ? null : item.grade ?? null,
              remarks: isAbsent ? `[Absent-${item.absentCode || 'X'}]` : item.remarks ?? null,
              isAbsent,
              metadata,
              enteredBy,
              enteredAt: new Date(),
              status: 'SUBMITTED',
              syncStatus: 'SYNCED',
            },
            create: {
              studentId: item.studentId,
              subjectId: item.subjectId,
              termId: item.termId || termId,
              classId: item.classId,
              assessmentDefId: config.assessmentDefId,
              rawScore,
              maxScore: config.maxScore,
              weightedScore,
              percentage: weightedScore,
              grade: isAbsent ? null : item.grade ?? null,
              remarks: isAbsent ? `[Absent-${item.absentCode || 'X'}]` : item.remarks ?? null,
              isAbsent,
              metadata,
              enteredBy,
              enteredAt: new Date(),
              status: 'SUBMITTED',
              syncStatus: 'SYNCED',
            },
          });
        }));
      }, { maxWait: 60000, timeout: 120000 });
    }
  }

  private async autoSubmitSheet(
    schoolId: string,
    classId: string,
    termId: string,
    userId: string,
    examType = 'END_TERM',
  ): Promise<void> {
    try {
      const sheet = await this.prisma.resultSheet.findFirst({
        where: { schoolId, classId, termId, examType: normalizeExamType(examType), status: { not: 'LOCKED' } },
      });
      if (!sheet) return;

      if (sheet.status === 'SUBMITTED') return;

      const previousStatus = sheet.status;

      await this.prisma.$transaction(async (tx) => {
        await tx.resultSheet.update({
          where: { id: sheet.id },
          data: {
            status: 'SUBMITTED',
            submittedAt: new Date(),
            submittedBy: userId,
            verifiedBy: null,
            verifiedAt: null,
          },
        });
        await tx.resultAuditLog.create({
          data: {
            schoolId,
            action: 'SUBMITTED',
            entityType: 'RESULT_SHEET',
            entityId: sheet.id,
            classId,
            termId,
            performedBy: userId,
            metadata: {
              autoSubmitted: true,
              previousStatus,
              reason: `Auto-submitted: new results added while sheet was ${previousStatus}`,
            },
          },
        });
      });

      this.logger.log(`Auto-submitted result sheet ${sheet.id} for class ${classId}, term ${termId} (was ${previousStatus})`);

      if (this.schoolEvents) {
        this.schoolEvents.emitResultsLive(schoolId, {
          classId,
          termId,
          sheetId: sheet.id,
          status: 'SUBMITTED',
          action: 'auto-submitted',
          previousStatus,
          by: userId,
        });
      }
    } catch (error: any) {
      this.logger.warn(`Auto-submit failed for class ${classId}, term ${termId}: ${error.message}`);
    }
  }

  private async refreshSheetAfterSave(
    schoolId: string,
    classId: string,
    termId: string,
    academicYearId: string,
    userId: string,
    examType: string,
  ): Promise<void> {
    try {
      const sheetInfo = await this.ensureSheet(schoolId, classId, termId, academicYearId, userId, examType);
      if (!sheetInfo.sheetId) return;
      const entered = await this.prisma.computedResult.groupBy({
        by: ['studentId'],
        where: {
          schoolId,
          classId,
          termId,
          examType: normalizeExamType(examType),
          OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }],
          student: { status: 'ACTIVE' },
        },
      });
      await this.prisma.resultSheet.update({
        where: { id: sheetInfo.sheetId },
        data: { enteredCount: entered.length },
      });
      await this.autoSubmitSheet(schoolId, classId, termId, userId, examType);
    } catch (error: any) {
      this.logger.warn(`Result sheet refresh failed: ${error.message}`);
    }
  }

  private async ensureSheet(
    schoolId: string,
    classId: string,
    termId: string,
    academicYearId: string,
    userId: string,
    examType = 'END_TERM',
  ): Promise<{ sheetId: string | null; justCreated: boolean }> {
    try {
      const existing = await this.prisma.resultSheet.findFirst({
        where: { schoolId, classId, termId, examType: normalizeExamType(examType) },
        select: { id: true, totalStudents: true },
      });
      if (existing) {
        const liveTotal = await this.prisma.enrollment.count({
          where: { classId, academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
        });
        if (existing.totalStudents !== liveTotal) {
          await this.prisma.resultSheet.update({ where: { id: existing.id }, data: { totalStudents: liveTotal } });
        }
        return { sheetId: existing.id, justCreated: false };
      }

      const totalStudents = await this.prisma.enrollment.count({
        where: { classId, academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
      });
      const enteredStudents = normalizeExamType(examType) === 'END_TERM'
        ? await this.prisma.result.groupBy({
            by: ['studentId'],
            where: { schoolId, termId, student: { enrollments: { some: { classId, academicYearId, status: 'ACTIVE' } }, status: 'ACTIVE' } },
          })
        : await this.prisma.computedResult.groupBy({
            by: ['studentId'],
            where: { schoolId, classId, termId, examType: normalizeExamType(examType) },
          });

      const sheet = await this.prisma.resultSheet.create({
        data: {
          schoolId,
          classId,
          termId,
          academicYearId,
          examType: normalizeExamType(examType),
          status: 'SUBMITTED',
          totalStudents,
          enteredCount: enteredStudents.length,
          createdBy: userId,
          submittedAt: new Date(),
          submittedBy: userId,
        },
      });
      await this.prisma.resultAuditLog.create({
        data: {
          schoolId,
          action: 'SUBMITTED',
          entityType: 'RESULT_SHEET',
          entityId: sheet.id,
          classId,
          termId,
          performedBy: userId,
          metadata: { autoCreated: true, reason: 'Auto-created and submitted on result save' },
        },
      });
      this.logger.log(`Auto-created and submitted ResultSheet ${sheet.id} for class ${classId}, term ${termId}`);
      return { sheetId: sheet.id, justCreated: true };
    } catch (error: any) {
      this.logger.warn(`ensureSheet failed for class ${classId}, term ${termId}: ${error.message}`);
      return { sheetId: null, justCreated: false };
    }
  }

  async createBulk(
    teacherId: string,
    schoolId: string,
    results: Array<{
      studentId: string;
      subjectId: string;
      termId: string;
      score: number;
      isAbsent?: boolean;
      absentCode?: string | null;
      examType?: string;
    }>,
    roles: string[] = [],
    isSuperAdmin = false,
    examType?: string,
    classIdHint?: string,
  ) {
    if (results.length === 0) return { created: 0, errors: 0, details: [] };

    const normalizedExamType = normalizeExamType(examType || results[0].examType);

    const term = await this.prisma.term.findUnique({
      where: { id: results[0].termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId || term.resultsLocked) {
      throw new ForbiddenException('Results are locked or term not found');
    }

    const academicYearId = term.academicYearId;
    const firstTermId = results[0].termId;

    // ── Batch 1: Fetch all enrollments in one query ──
    const uniqueStudentIds = [...new Set(results.map(r => r.studentId))];
    const allEnrollments = await this.prisma.enrollment.findMany({
      where: {
        studentId: { in: uniqueStudentIds },
        schoolId,
        academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      select: { studentId: true, classId: true },
    });
    const enrollmentMap = new Map(allEnrollments.map(e => [e.studentId, e.classId]));

    // Trust the selected class context for this sheet. This prevents stale
    // enrollments in other classes from hijacking saves/permissions.
    if (classIdHint) {
      for (const studentId of uniqueStudentIds) {
        enrollmentMap.set(studentId, classIdHint);
      }
    }

    // Fallback for legacy/mismatched records when no class context was provided.
    const missingStudentIds = uniqueStudentIds.filter(id => !enrollmentMap.has(id));
    if (missingStudentIds.length > 0) {
      const classCounts = new Map<string, number>();
      for (const classId of enrollmentMap.values()) {
        if (classId) classCounts.set(classId, (classCounts.get(classId) || 0) + 1);
      }
      const dominantClassId = [...classCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const fallbackEnrollments = await this.prisma.enrollment.findMany({
        where: {
          studentId: { in: missingStudentIds },
          status: 'ACTIVE',
          student: { status: 'ACTIVE' },
        },
        select: { studentId: true, classId: true, schoolId: true, academicYearId: true },
        orderBy: { createdAt: 'desc' },
      });
      const pickFallback = (predicate: (e: any) => boolean) => {
        for (const enrollment of fallbackEnrollments) {
          if (!enrollmentMap.has(enrollment.studentId) && predicate(enrollment)) {
            enrollmentMap.set(enrollment.studentId, enrollment.classId);
          }
        }
      };
      if (dominantClassId) {
        pickFallback((e) => e.classId === dominantClassId && e.schoolId === schoolId && e.academicYearId === academicYearId);
        pickFallback((e) => e.classId === dominantClassId && e.schoolId === schoolId);
        pickFallback((e) => e.classId === dominantClassId);
      }
      pickFallback((e) => e.schoolId === schoolId && e.academicYearId === academicYearId);
      pickFallback((e) => e.schoolId === schoolId);
      pickFallback((e) => e.academicYearId === academicYearId);
      pickFallback(() => true);
    }

    // ── Batch 2: Pre-check permissions once for the whole score-entry batch ──
    const accessScopes: Array<{ classId: string; subjectId: string; academicYearId: string }> = [];
    const missingEnrollment: any[] = [];
    const assignmentRows = await this.prisma.studentSubject.findMany({
      where: {
        schoolId,
        isActive: true,
        studentId: { in: uniqueStudentIds },
        classId: { in: [...new Set(enrollmentMap.values())] },
        OR: [{ academicYearKey: academicYearId }, { academicYearId }],
      },
      select: { studentId: true, classId: true, subjectId: true },
      distinct: ['studentId', 'classId', 'subjectId'],
    });
    const assignedKeys = new Set(assignmentRows.map((row) => `${row.studentId}::${row.classId}::${row.subjectId}`));
    const classesWithAssignments = new Set(assignmentRows.map((row) => row.classId));
    const assignmentErrors: any[] = [];
    for (const item of results) {
      const cid = enrollmentMap.get(item.studentId);
      if (!cid) {
        missingEnrollment.push({ studentId: item.studentId, subjectId: item.subjectId, error: 'Student not enrolled in this academic year' });
        continue;
      }
      if (classesWithAssignments.has(cid) && !assignedKeys.has(`${item.studentId}::${cid}::${item.subjectId}`)) {
        assignmentErrors.push({ studentId: item.studentId, subjectId: item.subjectId, classId: cid, error: 'Student is not assigned to this subject' });
        continue;
      }
      accessScopes.push({ classId: cid, subjectId: item.subjectId, academicYearId });
    }

    const permissionErrors = await this.classAccess.checkResultsEntryAccessBatch(
      { id: teacherId, schoolId, roles, isSuperAdmin },
      accessScopes,
    );

    if (permissionErrors.length > 0 || missingEnrollment.length > 0 || assignmentErrors.length > 0) {
      const allErrors = [...missingEnrollment, ...assignmentErrors, ...permissionErrors];
      if (permissionErrors.length > 0 && missingEnrollment.length === 0) {
        throw new ForbiddenException(`Permission denied: ${permissionErrors[0].error}`);
      }
      // If some students are missing enrollments but permissions are fine, filter them out
      const unauthorizedPairs = new Set(permissionErrors.map(e => `${e.classId}::${e.subjectId}`));
      const blockedStudentIds = new Set(results
        .filter(r => {
          const cid = enrollmentMap.get(r.studentId);
          return !cid
            || assignmentErrors.some((error) => error.studentId === r.studentId && error.subjectId === r.subjectId)
            || unauthorizedPairs.has(`${cid}::${r.subjectId}`);
        })
        .map(r => r.studentId));
      if (blockedStudentIds.size > 0 && blockedStudentIds.size === uniqueStudentIds.length) {
        throw new ForbiddenException(allErrors[0].error);
      }
    }

    // ── Batch 3: Pre-fetch grading systems (one per unique classId) ──
    const uniqueClassIds = [...new Set(results.map(r => enrollmentMap.get(r.studentId)).filter(Boolean))] as string[];
    const gradingCache = new Map<string, any>();

    const classGradingSystems = await this.prisma.class.findMany({
      where: { id: { in: uniqueClassIds } },
      select: { id: true, gradingSystemId: true },
    });
    const classSystemIds = classGradingSystems
      .filter(c => c.gradingSystemId)
      .map(c => c.gradingSystemId);
    const uniqueSystemIds = [...new Set(classSystemIds)];

    if (uniqueSystemIds.length > 0) {
      const systems = await this.prisma.gradingSystem.findMany({
        where: { id: { in: uniqueSystemIds } },
        include: { gradeScales: true },
      });
      const systemMap = new Map(systems.map(s => [s.id, s]));
      for (const c of classGradingSystems) {
        if (c.gradingSystemId) gradingCache.set(c.id, systemMap.get(c.gradingSystemId));
      }
    }

    // Only query school-level grading systems when at least one class needs
    // the fallback. This avoids two fixed database reads for every small save
    // when the selected class already has its own grading system.
    let fallbackSystem: any = null;
    if (uniqueClassIds.some(classId => !gradingCache.get(classId))) {
      const schoolDefault = await this.prisma.gradingSystem.findFirst({
        where: { schoolId, isDefault: true },
        include: { gradeScales: true },
      });
      const anySchoolSystem = !schoolDefault
        ? await this.prisma.gradingSystem.findFirst({ where: { schoolId }, include: { gradeScales: true } })
        : null;
      fallbackSystem = schoolDefault || anySchoolSystem;
    }

    // Grade computation helper (pure in-memory, no DB calls)
    const computeGradeInMemory = (score: number, classId?: string): { grade: string; remark: string; points: number | null; gpa: number | null } => {
      let system: any = classId ? gradingCache.get(classId) : undefined;
      if (!system && fallbackSystem) system = fallbackSystem;
      if (!system) return { grade: 'N/A', remark: 'No grading system configured', points: null, gpa: null };

      const scale = system.gradeScales.find(
        (s: any) => score >= s.minScore && score < s.maxScore + 1,
      );
      if (!scale) return { grade: 'N/A', remark: 'Score out of range', points: null, gpa: null };
      return {
        grade: scale.grade,
        remark: scale.remark,
        points: (scale as any).points ?? null,
        gpa: (scale as any).gpa ?? null,
      };
    };

    // ── Batch 4: Execute upserts inside a transaction ──
    const created: any[] = [];
    const savedItems: any[] = [];
    const errors: any[] = [...missingEnrollment, ...assignmentErrors];
    const permBlockedPairs = new Set(permissionErrors.map(e => `${e.classId}::${e.subjectId}`));
    const assignmentBlockedKeys = new Set(assignmentErrors.map(e => `${e.studentId}::${e.subjectId}`));

    // One transaction per chunk keeps the connection pool free while still
    // committing many scores together, instead of opening a transaction per
    // individual score.
    const CHUNK_SIZE = 100;
    for (let i = 0; i < results.length; i += CHUNK_SIZE) {
      const chunk = results.slice(i, i + CHUNK_SIZE);
      const chunkResult = await this.prisma.$transaction(async (tx) => {
        return Promise.all(chunk.map(async (item) => {
          try {
            const classId = enrollmentMap.get(item.studentId);
            if (!classId) return { result: null, error: null };

            const pairKey = `${classId}::${item.subjectId}`;
            if (permBlockedPairs.has(pairKey) || assignmentBlockedKeys.has(`${item.studentId}::${item.subjectId}`)) {
              return { result: null, error: null };
            }

            // X/A absences are stored with score 0 in the legacy Result table
            // but remain explicitly flagged in ComputedResult.
            const isAbsent = !!item.isAbsent;
            const absentCode = item.absentCode ?? 'X';
            const effectiveScore = isAbsent ? 0 : item.score;
            const gradeData = isAbsent
              ? { grade: null, remark: `ABSENT (${absentCode})`, points: null, gpa: null }
              : computeGradeInMemory(item.score, classId);

            const saved = normalizedExamType === 'END_TERM'
              ? await tx.result.upsert({
                  where: {
                    studentId_subjectId_termId: {
                      studentId: item.studentId,
                      subjectId: item.subjectId,
                      termId: item.termId,
                    },
                  },
                  update: {
                    score: effectiveScore,
                    grade: gradeData.grade,
                    remark: gradeData.remark,
                    teacherId,
                  },
                  create: {
                    studentId: item.studentId,
                    subjectId: item.subjectId,
                    termId: item.termId,
                    teacherId,
                    schoolId,
                    score: effectiveScore,
                    grade: gradeData.grade,
                    remark: gradeData.remark,
                  },
                })
              : { id: `${item.studentId}:${item.subjectId}:${item.termId}:${normalizedExamType}`, studentId: item.studentId };

            await tx.computedResult.upsert({
              where: {
                studentId_subjectId_termId_examType: {
                  studentId: item.studentId,
                  subjectId: item.subjectId,
                  termId: item.termId,
                  examType: normalizedExamType,
                },
              },
              update: {
                classId,
                schoolId,
                totalRawScore: effectiveScore,
                totalWeightedScore: isAbsent ? null : item.score,
                finalPercentage: isAbsent ? null : item.score,
                finalGrade: gradeData.grade,
                finalRemark: gradeData.remark,
                points: gradeData.points,
                gpa: gradeData.gpa,
                isAbsent,
                metadata: isAbsent ? { absentCode } : {},
                status: 'COMPUTED',
                computedAt: new Date(),
              },
              create: {
                studentId: item.studentId,
                subjectId: item.subjectId,
                termId: item.termId,
                examType: normalizedExamType,
                classId: classId || '',
                schoolId,
                totalRawScore: effectiveScore,
                totalWeightedScore: isAbsent ? null : item.score,
                finalPercentage: isAbsent ? null : item.score,
                finalGrade: gradeData.grade,
                finalRemark: gradeData.remark,
                points: gradeData.points,
                gpa: gradeData.gpa,
                isAbsent,
                metadata: isAbsent ? { absentCode } : {},
                status: 'COMPUTED',
                computedAt: new Date(),
              },
            });
            return { result: saved, error: null, item, classId, gradeData };
          } catch (error: any) {
            return {
              result: null,
              error: { studentId: item.studentId, subjectId: item.subjectId, error: error.message },
            };
          }
        }));
      }, { maxWait: 30000, timeout: 60000 });

      created.push(...chunkResult.filter((entry) => entry.result).map((entry) => entry.result));
      savedItems.push(...chunkResult
        .filter((entry) => entry.result)
        .map((entry) => ({
          ...entry.item,
          classId: entry.classId,
          grade: entry.gradeData.grade,
          remarks: entry.gradeData.remark,
        })));
      errors.push(...chunkResult.filter((entry) => entry.error).map((entry) => entry.error));
    }

    // Post-save housekeeping must never hold up the save response. Sheet
    // counts, events and composite recomputes catch up asynchronously.
    if (created.length > 0) {
      void (async () => {
      const classIds = [...new Set(savedItems.map(item => item.classId).filter(Boolean))] as string[];
      const allSubjectIds = [...new Set(savedItems.map(item => item.subjectId).filter(Boolean))] as string[];

      const [teacher, ...nameRows] = await Promise.all([
        this.prisma.user.findUnique({ where: { id: teacherId }, select: { id: true, firstName: true, lastName: true } }),
        ...classIds.map(cid => this.prisma.class.findUnique({ where: { id: cid }, select: { id: true, name: true } })),
        this.prisma.subject.findMany({ where: { id: { in: allSubjectIds } }, select: { id: true, name: true } }),
      ]).catch(() => [null, ...classIds.map(() => null), []] as any);
      const subjectRows: any[] = nameRows.length > classIds.length ? nameRows[classIds.length] : [];
      const classNames = nameRows.slice(0, classIds.length);
      const classNamesMap = new Map(classNames.filter(Boolean).map((c: any) => [c.id, c.name]));
      const subjectNamesMap = new Map(subjectRows.filter(Boolean).map((s: any) => [s.id, s.name]));
      const teacherName = teacher ? `${teacher.firstName} ${teacher.lastName}`.trim() : undefined;

      // Monitoring reads assessment completion from StudentAssessmentResult, so
      // exam-type scores saved through result entry must be mirrored there first.
      try {
        await this.syncExamResultsToAssessmentResults(schoolId, firstTermId, savedItems, teacherId, normalizedExamType);
      } catch (error: any) {
        this.logger.warn(`Assessment result sync failed: ${error.message}`);
      }

      // ── Emit real-time events (fire-and-forget) ──
      if (this.schoolEvents) {
        for (const classId of classIds) {
          const classResults = savedItems.filter(item => item.classId === classId);
          const subjectIds = [...new Set(classResults.map(item => item.subjectId))];
          this.schoolEvents.emitResultsSaved(schoolId, {
            classId,
            termId: firstTermId,
            subjectId: subjectIds.length === 1 ? subjectIds[0] : undefined,
            savedBy: teacherId,
            count: classResults.length,
          });
          this.schoolEvents.emitResultsLive(schoolId, {
            id: `${classId}-${firstTermId}-${Date.now()}`,
            classId,
            termId: firstTermId,
            examType: normalizedExamType,
            subjectId: subjectIds.length === 1 ? subjectIds[0] : undefined,
            score: classResults[0]?.score ?? null,
            count: classResults.length,
            savedBy: teacherId,
            timestamp: new Date(),
            action: 'result-saved',
            teacherName,
            className: classNamesMap.get(classId),
            subjectName: subjectNamesMap.get(subjectIds[0]),
            teacher: teacher ? { id: teacher.id, firstName: teacher.firstName, lastName: teacher.lastName } : undefined,
            class: classId ? { id: classId, name: classNamesMap.get(classId) } : undefined,
          });
        }
      }

      this.activityService?.publish({
        type: ActivityEventType.RESULT_BULK_ENTERED,
        category: ActivityCategory.RESULTS,
        severity: ActivitySeverity.SUCCESS,
        schoolId,
        userId: teacherId,
        userName: teacherName,
        title: 'Results entered',
        description: `${created.length} scores entered`,
        metadata: { count: created.length, classes: classIds, termIds: [...new Set(savedItems.map(item => item.termId))], teacherName },
      });

      try {
        // Batch-fetch enrollment counts
        const enrollmentCounts = await this.prisma.enrollment.groupBy({
          by: ['classId'],
          where: {
            classId: { in: classIds },
            academicYearId,
            status: 'ACTIVE',
            student: { status: 'ACTIVE' },
          },
          _count: { id: true },
        });
        const enrollmentCountMap = new Map(enrollmentCounts.map(e => [e.classId, e._count.id]));

        // Recompute entered students instead of incrementing per score: a student
        // with several subjects must only count once, and re-saving must not
        // inflate the sheet above its enrolled size.
        const enteredRows = await this.prisma.computedResult.findMany({
          where: {
            classId: { in: classIds },
            termId: firstTermId,
            examType: normalizedExamType,
            student: { status: 'ACTIVE' },
            OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }],
          },
          select: { classId: true, studentId: true },
          distinct: ['classId', 'studentId'],
        });
        const enteredCountMap = new Map<string, number>();
        for (const row of enteredRows) {
          if (!row.classId) continue;
          enteredCountMap.set(row.classId, (enteredCountMap.get(row.classId) || 0) + 1);
        }

        for (const classId of classIds) {
          const enrolled = enrollmentCountMap.get(classId) || 0;
          const entered = enteredCountMap.get(classId) || 0;
          await this.ensureSheet(schoolId, classId, firstTermId, academicYearId, teacherId, normalizedExamType);
          await this.prisma.resultSheet.updateMany({
            where: { classId, termId: firstTermId, schoolId, examType: normalizedExamType },
            data: { totalStudents: enrolled, enteredCount: entered },
          });
          await this.autoSubmitSheet(schoolId, classId, firstTermId, teacherId, normalizedExamType);
        }

        // Recompute composite subjects for all affected class+subject combinations
        const affectedSubjects = [...new Set(allSubjectIds)];
        await Promise.all(affectedSubjects.flatMap(subjectId =>
          uniqueClassIds.map(classId =>
            this.compositeSubjectService.recomputeAllComposites(subjectId, classId, firstTermId, schoolId).catch(e =>
              this.logger.warn(`Composite recompute failed for subject ${subjectId}: ${e.message}`),
            ),
          ),
        ));
      } catch (error: any) {
        this.logger.warn(`Post-save result sync failed: ${error.message}`);
      }
      })().catch(error => this.logger.warn(`Post-save result sync failed: ${error.message}`));
    }

    return {
      created: created.length,
      errors: errors.length,
      details: errors,
    };
  }

  async update(
    id: string,
    userId: string,
    schoolId: string,
    score: number,
    roles: string[] = [],
    isSuperAdmin = false,
    examType?: string,
  ) {
    const normalizedExamType = normalizeExamType(examType);
    const result = await this.prisma.result.findUnique({
      where: { id },
      include: { term: { include: { academicYear: true } } },
    });

    if (!result || result.schoolId !== schoolId) {
      throw new NotFoundException('Result not found');
    }

    if (result.term.resultsLocked) {
      throw new ForbiddenException('Results are locked. Contact administrator.');
    }

    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId: result.studentId,
        schoolId,
        academicYearId: result.term.academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      select: { classId: true },
    });

    if (!enrollment) throw new ForbiddenException('Student is not enrolled in this academic year');

    await this.classAccess.assertCanEnterResults(
      { id: userId, schoolId, roles, isSuperAdmin },
      enrollment.classId,
      result.subjectId,
      result.term.academicYearId,
    );

    const gradeData = await this.calculateGrade(score, schoolId, enrollment?.classId);

    const updated = await this.prisma.result.update({
      where: { id },
      data: {
        score,
        grade: gradeData.grade,
        remark: gradeData.remark,
        teacherId: userId,
      },
      include: {
        student: true,
        subject: true,
      },
    });

    await this.prisma.computedResult.upsert({
      where: {
        studentId_subjectId_termId_examType: {
          studentId: result.studentId,
          subjectId: result.subjectId,
          termId: result.termId,
          examType: normalizedExamType,
        },
      },
      update: {
        totalRawScore: score,
        finalPercentage: score,
        finalGrade: gradeData.grade,
        finalRemark: gradeData.remark,
        points: gradeData.points,
        gpa: gradeData.gpa,
        status: 'COMPUTED',
        computedAt: new Date(),
      },
      create: {
        studentId: result.studentId,
        subjectId: result.subjectId,
        termId: result.termId,
        examType: normalizedExamType,
        classId: enrollment?.classId || '',
        schoolId,
        totalRawScore: score,
        finalPercentage: score,
        finalGrade: gradeData.grade,
        finalRemark: gradeData.remark,
        points: gradeData.points,
        gpa: gradeData.gpa,
        status: 'COMPUTED',
        computedAt: new Date(),
      },
    });

    await this.refreshSheetAfterSave(
      schoolId, enrollment.classId, result.termId, result.term.academicYearId, userId, normalizedExamType,
    );

    await this.syncExamResultsToAssessmentResults(schoolId, result.termId, [{
      studentId: result.studentId,
      subjectId: result.subjectId,
      termId: result.termId,
      classId: enrollment.classId,
      score,
      grade: gradeData.grade,
      remarks: gradeData.remark,
    }], userId, normalizedExamType).catch(error =>
      this.logger.warn(`Assessment result sync failed: ${error.message}`),
    );

    void this.emitLiveResult({
      schoolId,
      termId: result.termId,
      classId: enrollment.classId,
      subjectId: result.subjectId,
      studentId: result.studentId,
      score,
      userId,
      examType: normalizedExamType,
      resultId: updated.id,
    });

    return updated;
  }

  async delete(id: string, schoolId: string) {
    const result = await this.prisma.result.findUnique({
      where: { id },
      include: { term: true },
    });

    if (!result || result.schoolId !== schoolId) {
      throw new NotFoundException('Result not found');
    }

    if (result.term.resultsLocked) {
      throw new ForbiddenException('Cannot delete locked results');
    }

    await this.prisma.result.delete({ where: { id } });

    return { message: 'Result deleted successfully' };
  }

  async calculateGrade(score: number, schoolId: string, classId?: string) {
    const codeToName: Record<string, string> = {
      PRIMARY_ECZ: 'Primary Grading System',
      GRADE7_ECZ: 'ECZ Grade 7 Grading System',
      SECONDARY_ECZ: 'ECZ Secondary Grading System',
      ADVANCED_A_LEVEL: 'ECZ Secondary Grading System',
      FORMS_ECZ: 'ECZ Forms Grading System',
      COLLEGE_GPA: 'College GPA Grading System',
      UNIVERSITY_CGPA: 'University CGPA Grading System',
    };

    let gradingSystem: any;
    let resolvedVia = 'none';

    // Level 1: Check class-level grading system
    if (classId) {
      const cls = await this.prisma.class.findUnique({
        where: { id: classId },
        select: { gradingSystemId: true, name: true },
      });
      if (cls?.gradingSystemId) {
        gradingSystem = await this.prisma.gradingSystem.findUnique({
          where: { id: cls.gradingSystemId },
          include: { gradeScales: true },
        });
        if (gradingSystem) resolvedVia = `class (${cls.name})`;
      }
    }

    // Level 2: Check school's default grading system (isDefault = true)
    if (!gradingSystem) {
      gradingSystem = await this.prisma.gradingSystem.findFirst({
        where: { schoolId, isDefault: true },
        include: { gradeScales: true },
      });
      if (gradingSystem) resolvedVia = 'school default (isDefault)';
    }

    // Level 3: Check SchoolSetting.gradingSystem code mapping
    if (!gradingSystem) {
      const schoolSetting = await this.prisma.schoolSetting.findUnique({
        where: { schoolId },
      });
      const preferredName = schoolSetting?.gradingSystem
        ? codeToName[schoolSetting.gradingSystem]
        : undefined;
      gradingSystem = preferredName
        ? await this.prisma.gradingSystem.findFirst({
            where: { schoolId, name: preferredName },
            include: { gradeScales: true },
          })
        : undefined;
      if (gradingSystem) resolvedVia = `school setting (${schoolSetting?.gradingSystem})`;
    }

    // Level 4: Any grading system for the school
    if (!gradingSystem) {
      gradingSystem = await this.prisma.gradingSystem.findFirst({
        where: { schoolId },
        include: { gradeScales: true },
      });
      if (gradingSystem) resolvedVia = 'any school grading system';
    }

    if (!gradingSystem) {
      this.logger.warn(`No grading system found for school ${schoolId}, classId ${classId}`);
      return { grade: 'N/A', remark: 'No grading system configured', points: null, gpa: null };
    }

    this.logger.debug(
      `Grading resolved via "${resolvedVia}" (system: ${gradingSystem.name}), score: ${score}, schoolId: ${schoolId}, classId: ${classId}`,
    );

    const scale = gradingSystem.gradeScales.find(
      (s) => score >= s.minScore && score < s.maxScore + 1,
    );

    if (!scale) {
      this.logger.warn(
        `Score ${score} not covered by any grade scale in "${gradingSystem.name}" (${gradingSystem.gradeScales.map(s => `${s.minScore}-${s.maxScore}=${s.grade}`).join(', ')})`,
      );
      return { grade: 'N/A', remark: 'Score out of range', points: null, gpa: null };
    }

    return {
      grade: scale.grade,
      remark: scale.remark,
      points: (scale as any).points ?? null,
      gpa: (scale as any).gpa ?? null,
    };
  }

  async generateResultTemplate(
    userId: string,
    schoolId: string,
    termId: string,
    classId: string | undefined,
    roles: string[],
  ) {
    this.logger.log(`generateResultTemplate: userId=${userId}, schoolId=${schoolId}, termId=${termId}, classId=${classId}, roles=${JSON.stringify(roles)}`);

    const [school, term] = await Promise.all([
      this.prisma.school.findUnique({ where: { id: schoolId } }),
      this.prisma.term.findUnique({
        where: { id: termId },
        include: { academicYear: true },
      }),
    ]);

    if (!term) {
      throw new NotFoundException('Term not found');
    }

    if (term.resultsLocked) {
      throw new ForbiddenException('Results for this term have been finalized');
    }

    const normalizedRoles = (roles || []).map((r) => r.toUpperCase());
    const isFullAccess =
      normalizedRoles.includes('DIRECTOR') ||
      normalizedRoles.includes('DEPUTY DIRECTOR') ||
      normalizedRoles.includes('CLASS TEACHER');

    let className = '';
    let classEntity: any = null;

    if (classId) {
      classEntity = await this.prisma.class.findUnique({
        where: { id: classId },
      });
      if (!classEntity) throw new NotFoundException('Class not found');
      className = classEntity.name;
    }

    // When a class is selected, pull every subject assigned to that class so
    // non-assigned subjects can be rendered as read-only columns. Without a
    // class, fall back to the current user's own assignments.
    let assignments = await this.prisma.teachingAssignment.findMany({
      where: {
        schoolId,
        academicYearId: term.academicYearId,
        ...(classId ? { classId } : { teacherId: userId }),
      },
      include: { subject: true, class: true },
    });

    // Full-access users (Director/Class Teacher) see every subject assigned
    // for this term even when no class is selected.
    if (!classId && isFullAccess && assignments.length === 0) {
      assignments = await this.prisma.teachingAssignment.findMany({
        where: { schoolId, academicYearId: term.academicYearId },
        include: { subject: true, class: true },
      });
    }

    // Directors may not have teaching assignments at all. When a class is
    // selected and the user has full access, also include every class subject
    // and any special subjects explicitly assigned to students in the class.
    if (classId && isFullAccess) {
      const [classSubjects, studentSubjectRows] = await Promise.all([
        this.prisma.classSubject.findMany({
          where: { classId, schoolId },
          include: { subject: true, class: true },
        }),
        this.prisma.studentSubject.findMany({
          where: {
            classId,
            schoolId,
            isActive: true,
            OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }],
          },
          select: { subjectId: true },
          distinct: ['subjectId'],
        }),
      ]);
      const classSubjectIds = new Set(classSubjects.map((cs) => cs.subjectId));
      const specialSubjectIds = studentSubjectRows
        .map((row) => row.subjectId)
        .filter((id) => !classSubjectIds.has(id));
      const specialSubjects = specialSubjectIds.length > 0
        ? await this.prisma.subject.findMany({ where: { id: { in: specialSubjectIds }, schoolId } })
        : [];
      const existingIds = new Set(assignments.map((assignment) => assignment.subjectId));
      for (const cs of classSubjects) {
        if (existingIds.has(cs.subjectId)) continue;
        assignments.push({
          ...cs,
          teacherId: userId,
          academicYearId: term.academicYearId,
        } as any);
        existingIds.add(cs.subjectId);
      }
      for (const subject of specialSubjects) {
        if (existingIds.has(subject.id)) continue;
        assignments.push({
          ...subject,
          subjectId: subject.id,
          subject,
          classId,
          teacherId: userId,
          academicYearId: term.academicYearId,
        } as any);
        existingIds.add(subject.id);
      }
    }

    if (assignments.length === 0) {
      throw new ForbiddenException('No teaching assignments found');
    }

    // Deduplicate subjects while preserving first-seen order.
    const subjectById = new Map<string, { id: string; name: string; code?: string }>();
    for (const a of assignments) {
      if (!subjectById.has(a.subjectId)) {
        subjectById.set(a.subjectId, {
          id: a.subjectId,
          name: a.subject.name,
          code: a.subject.code || undefined,
        });
      }
    }

    // Subject teachers may only edit subjects from their own teaching
    // assignment; Directors and Class Teachers may edit every column.
    const editableSubjectIds = new Set<string>();
    if (isFullAccess) {
      for (const id of subjectById.keys()) editableSubjectIds.add(id);
    } else {
      for (const a of assignments) {
        if (a.teacherId === userId) editableSubjectIds.add(a.subjectId);
      }
    }

    const subjects = [...subjectById.values()].map((s) => ({
      ...s,
      editable: editableSubjectIds.has(s.id),
    }));

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        ...(classId ? { classId } : { classId: { in: [...new Set(assignments.map((a) => a.classId))] } }),
        academicYearId: term.academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      include: { student: true, class: true },
      orderBy: [
        { student: { lastName: 'asc' } },
        { student: { firstName: 'asc' } },
        { student: { id: 'asc' } },
      ],
    });

    return this.createExcelTemplate({
      school,
      term,
      classId,
      className,
      subjects,
      enrollments,
    });
  }

  private async createExcelTemplate(data: {
    school: any;
    term: any;
    classId?: string;
    className: string;
    subjects: Array<{ id: string; name: string; code?: string; editable: boolean }>;
    enrollments: any[];
  }): Promise<Buffer> {
    const { school, term, className, subjects, enrollments } = data;
    const subjectNames = subjects.map((s) => s.name);
    const totalCols = 4 + subjectNames.length;

    const brandColor = '5F4B3A';
    const darkColor = '1A1A2E';
    const secondaryBg = 'F5EFE8';
    const lightBg = 'FDFAF7';
    const whiteText = 'FFFFFF';
    const borderColor = 'D8CDBF';

    const thinBorder = {
      top: { style: 'thin' as const, color: { argb: borderColor } },
      left: { style: 'thin' as const, color: { argb: borderColor } },
      bottom: { style: 'thin' as const, color: { argb: borderColor } },
      right: { style: 'thin' as const, color: { argb: borderColor } },
    };

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SmartTech SaaS';
    workbook.created = new Date();

    const ws = workbook.addWorksheet('Results', {
      pageSetup: {
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
      },
    });

    ws.views = [{ state: 'frozen', xSplit: 4, ySplit: 7 }];

    // Column widths
    const widths = [18, 16, 16, 14, ...subjectNames.map(() => 15)];
    widths.forEach((w, i) => {
      ws.getColumn(i + 1).width = w;
    });

    // Row 1: School name banner
    ws.mergeCells(1, 1, 1, totalCols);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = school?.name || 'SCHOOL NAME';
    titleCell.font = { name: 'Calibri', size: 18, bold: true, color: { argb: whiteText } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandColor } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    titleCell.border = thinBorder;
    ws.getRow(1).height = 36;

    // Row 2: School details
    const schoolLine = [
      school?.address,
      school?.phone,
      school?.email,
      school?.motto,
    ].filter(Boolean).join('   |   ');
    if (schoolLine) {
      ws.mergeCells(2, 1, 2, totalCols);
      const subCell = ws.getCell(2, 1);
      subCell.value = schoolLine;
      subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: '6B7280' } };
      subCell.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(2).height = 20;
    }

    // Row 3: spacer
    ws.getRow(3).height = 6;

    // Row 4: Academic info block (term, year, class, assessment type)
    ws.mergeCells(4, 1, 4, totalCols);
    const infoCell = ws.getCell(4, 1);
    infoCell.value = [
      `ACADEMIC YEAR: ${term.academicYear?.name || ''}`,
      `TERM: ${term.name || ''}`,
      `CLASS: ${className || 'All Classes'}`,
      `ASSESSMENT TYPE: END OF TERM EXAM`,
    ].join('    |    ');
    infoCell.font = { name: 'Calibri', size: 12, bold: true, color: { argb: darkColor } };
    infoCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: secondaryBg } };
    infoCell.alignment = { horizontal: 'center', vertical: 'middle' };
    infoCell.border = thinBorder;
    ws.getRow(4).height = 26;

    // Row 5: Generated note
    ws.mergeCells(5, 1, 5, totalCols);
    const genCell = ws.getCell(5, 1);
    genCell.value = `Generated: ${new Date().toLocaleString()}   |   Enter scores from 0 to 100. Use X or A for absent students.`;
    genCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: '6B7280' } };
    genCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(5).height = 18;

    // Row 6: spacer
    ws.getRow(6).height = 6;

    // Row 7: Column headers (use subject shortcuts, never the numeric codes)
    const subjectLabels = subjects.map((s) => getSubjectShortcut(s.name));
    const headers = ['AdmissionNumber', 'FirstName', 'LastName', 'Class', ...subjectLabels];
    const headerRow = ws.getRow(7);
    headerRow.height = 28;
    headers.forEach((name, idx) => {
      const cell = headerRow.getCell(idx + 1);
      const isSubject = idx >= 4;
      const subjectMeta = isSubject ? subjects[idx - 4] : null;
      const isReadOnly = !!subjectMeta && !subjectMeta.editable;
      cell.value = isReadOnly ? `${name} (READ-ONLY)` : name;
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: whiteText } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isReadOnly ? '8A8578' : idx >= 4 ? brandColor : darkColor },
      };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = thinBorder;
      cell.protection = { locked: true };
    });

    // Data rows
    let rowIndex = 8;
    enrollments.forEach((e, i) => {
      const row = ws.getRow(rowIndex);
      row.height = 20;
      const studentCols = [
        e.student.admissionNumber || '',
        e.student.firstName || '',
        e.student.lastName || '',
        e.class?.name || className || '',
      ];
      studentCols.forEach((val, idx) => {
        const cell = row.getCell(idx + 1);
        cell.value = val;
        cell.font = { name: 'Calibri', size: 11, color: { argb: darkColor } };
        cell.alignment = { horizontal: idx === 0 ? 'center' : 'left', vertical: 'middle' };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i % 2 === 0 ? lightBg : secondaryBg } };
        cell.border = thinBorder;
        cell.protection = { locked: true };
      });
      subjects.forEach((subject, idx) => {
        const col = idx + 5;
        const cell = row.getCell(col);
        cell.font = { name: 'Calibri', size: 11, color: { argb: darkColor } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i % 2 === 0 ? lightBg : secondaryBg } };
        cell.border = thinBorder;
        cell.numFmt = '0.0';
        // Only subjects the current user is assigned to teach (plus full-access
        // roles) are editable; the rest stay locked/read-only.
        cell.protection = { locked: !subject.editable };
      });
      rowIndex++;
    });

    // Row after data: legend note
    ws.mergeCells(rowIndex + 1, 1, rowIndex + 1, totalCols);
    const legendCell = ws.getCell(rowIndex + 1, 1);
    legendCell.value =
      'LEGEND:  X = absent (excused)  |  A = absent (unexcused)  |  blank = not yet entered  |  Do NOT modify the AdmissionNumber, FirstName, LastName or Class columns.  Columns marked READ-ONLY are protected and cannot be edited.';
    legendCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: '6B7280' } };
    legendCell.alignment = { horizontal: 'left', vertical: 'middle' };
    ws.getRow(rowIndex + 1).height = 18;

    // Protect the worksheet so locked (read-only) cells cannot be edited.
    await ws.protect('', { selectLockedCells: true, selectUnlockedCells: true });

    // ── Instructions sheet ──
    const instructions = workbook.addWorksheet('Instructions');
    instructions.getColumn(1).width = 110;
    instructions.getCell(1, 1).value = 'HOW TO USE THIS RESULTS TEMPLATE';
    instructions.getCell(1, 1).font = { name: 'Calibri', size: 16, bold: true, color: { argb: brandColor } };
    instructions.getRow(1).height = 28;

    const steps = [
      '1. Do not change the AdmissionNumber, FirstName, LastName or Class columns. The student data is pre-filled.',
      '2. Enter each student\u2019s score (0 - 100) under the correct subject column.',
      '3. Use the letter X (excused absence) or A (unexcused absence) for students who were absent for a subject.',
      '4. Leave a cell blank if the subject has not been entered yet. Blank cells are skipped on upload.',
      '5. Scores are graded automatically using the school\u2019s grading system (grades and points are computed for you).',
      '6. Save the file, then upload it on the "Upload Results" page. Existing results are updated, new ones are added.',
      '7. After uploading, verify entries on the "Review Results" tab, then publish from the "Publish Results" tab.',
      '8. Absent students (X/A) are respected in analytics and reports - they are not counted as zero scores.',
      '9. Subject columns marked READ-ONLY are protected. You can only enter scores for subjects you are assigned to teach.',
    ];
    steps.forEach((step, i) => {
      const cell = instructions.getCell(i + 2, 1);
      cell.value = step;
      cell.font = { name: 'Calibri', size: 11, color: { argb: darkColor } };
      instructions.getRow(i + 2).height = 22;
    });

    // Subject shortcut legend (shortcuts used as column headers)
    const legendStart = steps.length + 3;
    const legendTitle = instructions.getCell(legendStart, 1);
    legendTitle.value = 'SUBJECT SHORTCUTS USED IN THIS TEMPLATE:';
    legendTitle.font = { name: 'Calibri', size: 12, bold: true, color: { argb: brandColor } };
    instructions.getRow(legendStart).height = 22;
    subjects.forEach((s, i) => {
      const cell = instructions.getCell(legendStart + 1 + i, 1);
      cell.value = `${getSubjectShortcut(s.name)}   =   ${s.name}`;
      cell.font = { name: 'Calibri', size: 11, color: { argb: darkColor } };
      instructions.getRow(legendStart + 1 + i).height = 18;
    });

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  async uploadExcelResults(
    userId: string,
    schoolId: string,
    termId: string,
    file: Express.Multer.File,
    roles: string[],
  ) {
    if (!file) {
      throw new BadRequestException('Excel file is required');
    }

    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new ForbiddenException('Invalid term');
    }

    if (term.resultsLocked) {
      throw new ForbiddenException(
        'Results are locked. Contact administrator to unlock.',
      );
    }

    const normalizedRoles = (roles || []).map((r) => r.toUpperCase());
    const isFullAccess =
      normalizedRoles.includes('DIRECTOR') ||
      normalizedRoles.includes('DEPUTY DIRECTOR') ||
      normalizedRoles.includes('CLASS TEACHER');

    const workbook = XLSX.read(file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows: any[] = XLSX.utils.sheet_to_json(sheet);

    if (rows.length === 0) {
      throw new BadRequestException('Excel file is empty');
    }

    const subjects = await this.prisma.subject.findMany({
      where: { schoolId },
    });

    // Match subject columns by shortcut, name OR code so templates using
    // shortcuts (new), full names (older) or numeric codes all upload correctly.
    const subjectMap = new Map<string, string>();
    for (const s of subjects) {
      subjectMap.set(s.name.toLowerCase(), s.id);
      subjectMap.set(getSubjectShortcut(s.name).toLowerCase(), s.id);
      if (s.code) subjectMap.set(s.code.toLowerCase(), s.id);
    }

    const affectedSubjectIds = new Set<string>();
    const affectedClassIds = new Set<string>();

    let inserted = 0;
    let updated = 0;
    let absentCount = 0;
    let errors: string[] = [];

    for (const row of rows) {
      const admissionNumber = String(row['AdmissionNumber'] || '').trim();

      if (!admissionNumber) {
        errors.push('Missing AdmissionNumber in row');
        continue;
      }

      const student = await this.prisma.student.findFirst({
        where: { admissionNumber, schoolId, status: 'ACTIVE' },
      });

      if (!student) {
        errors.push(`Student not found: ${admissionNumber}`);
        continue;
      }

      // Resolve the student's class once per row.
      const enrollment = await this.prisma.enrollment.findFirst({
        where: {
          studentId: student.id,
          academicYearId: term.academicYearId,
          status: 'ACTIVE',
          student: { status: 'ACTIVE' },
        },
        include: { class: true },
      });

      for (const column in row) {
        // Read-only columns carry a "(READ-ONLY)" suffix on the template
        // header; strip it so the subject can still be validated and rejected
        // with a clear error if a subject teacher tries to fill it in.
        const rawColLower = column.toLowerCase();
        const colLower = rawColLower.replace(/\s*\(read-only\)\s*$/, '').trim();
        if (['admissionnumber', 'firstname', 'lastname', 'class'].includes(colLower)) continue;

        const subjectId = subjectMap.get(colLower);

        if (!subjectId) continue;

        const val = row[column];
        if (val === undefined || val === '' || val === null) continue;

        // Subject-level access control: subject teachers may only enter
        // results for the subject/class they are assigned to teach.
        if (!isFullAccess) {
          const allowed = await this.prisma.teachingAssignment.findFirst({
            where: {
              teacherId: userId,
              subjectId,
              academicYearId: term.academicYearId,
              schoolId,
              ...(enrollment ? { classId: enrollment.classId } : {}),
            },
          });
          if (!allowed) {
            const subject = subjects.find((s) => s.id === subjectId);
            const context = enrollment?.class?.name
              ? ` in ${enrollment.class.name}`
              : '';
            errors.push(
              `Not allowed: you are not assigned to teach ${subject?.name || column}${context}`,
            );
            continue;
          }
        }

        const valStr = String(val).trim();
        const isAbsent = /^(X|A)$/i.test(valStr);
        const absentCode = isAbsent ? valStr.toUpperCase() : null;

        let score: number;
        if (isAbsent) {
          score = 0;
        } else {
          score = Number(val);
          if (isNaN(score) || score < 0 || score > 100) {
            errors.push(`Invalid score for ${student.admissionNumber} in ${column} (got "${valStr}")`);
            continue;
          }
        }

        let assignedTeacherId = userId;

        if (enrollment) {
          // Find teaching assignment for this subject and class
          const assignment = await this.prisma.teachingAssignment.findFirst({
            where: {
              subjectId,
              classId: enrollment.classId,
              academicYearId: term.academicYearId,
              schoolId,
            },
          });

          if (assignment) {
            assignedTeacherId = assignment.teacherId;
          }
        }

        const gradeData = isAbsent
          ? { grade: null, remark: `ABSENT (${absentCode})`, points: null, gpa: null }
          : await this.calculateGrade(score, schoolId, enrollment?.classId);

        const existing = await this.prisma.result.findFirst({
          where: { studentId: student.id, subjectId, termId, student: { status: 'ACTIVE' } },
        });

        if (existing) {
          await this.prisma.result.update({
            where: { id: existing.id },
            data: {
              score,
              grade: gradeData.grade,
              remark: gradeData.remark,
              teacherId: assignedTeacherId,
            },
          });
          updated++;
        } else {
          await this.prisma.result.create({
            data: {
              score,
              studentId: student.id,
              subjectId,
              termId,
              schoolId,
              teacherId: assignedTeacherId,
              grade: gradeData.grade,
              remark: gradeData.remark,
            },
          });
          inserted++;
        }

        // Keep ComputedResult in sync (respect X/A absent students for analytics)
        await this.prisma.computedResult.upsert({
          where: {
            studentId_subjectId_termId_examType: {
              studentId: student.id,
              subjectId,
              termId,
              examType: 'END_TERM',
            },
          },
          update: {
            totalRawScore: score,
            finalPercentage: isAbsent ? null : score,
            finalGrade: gradeData.grade,
            finalRemark: gradeData.remark,
            points: gradeData.points,
            gpa: gradeData.gpa,
            isAbsent,
            metadata: isAbsent ? { absentCode } : {},
            status: 'COMPUTED',
            computedAt: new Date(),
          },
          create: {
            studentId: student.id,
            subjectId,
            termId,
            classId: enrollment?.classId || '',
            schoolId,
            totalRawScore: score,
            finalPercentage: isAbsent ? null : score,
            finalGrade: gradeData.grade,
            finalRemark: gradeData.remark,
            points: gradeData.points,
            gpa: gradeData.gpa,
            isAbsent,
            metadata: isAbsent ? { absentCode } : {},
            status: 'COMPUTED',
            computedAt: new Date(),
          },
        });

        if (isAbsent) absentCount++;
        affectedSubjectIds.add(subjectId);
        if (enrollment?.classId) affectedClassIds.add(enrollment.classId);
      }
    }

    // Recompute composite subjects for all affected subjects in this class
    for (const subjectId of affectedSubjectIds) {
      for (const classId of affectedClassIds) {
        await this.compositeSubjectService.recomputeAllComposites(subjectId, classId, termId, schoolId).catch(e =>
          this.logger.warn(`Composite recompute failed for subject ${subjectId}: ${e.message}`),
        );
      }
    }

    return {
      message: 'Results uploaded successfully',
      rowsProcessed: rows.length,
      resultsInserted: inserted,
      resultsUpdated: updated,
      resultsAbsent: absentCount,
      errors: errors.length > 0 ? errors : undefined,
    };
  }

  async recalculateGrades(
    teacherId: string,
    schoolId: string,
    classId: string,
    termId: string,
  ) {
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new ForbiddenException('Invalid term');
    }

    if (term.resultsLocked) {
      throw new ForbiddenException('Results are locked. Contact administrator.');
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        classId,
        academicYearId: term.academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
    });

    const studentIds = enrollments.map((e) => e.studentId);

    const results = await this.prisma.result.findMany({
      where: {
        studentId: { in: studentIds },
        termId,
        schoolId,
        student: { status: 'ACTIVE' },
      },
    });

    const computedResults = await this.prisma.computedResult.findMany({
      where: {
        studentId: { in: studentIds },
        termId,
        schoolId,
      },
      select: { studentId: true, subjectId: true, isAbsent: true },
    });
    const absentKeys = new Set(
      computedResults.filter((c) => c.isAbsent).map((c) => `${c.studentId}|${c.subjectId}`),
    );

    let updated = 0;

    for (const result of results) {
      const isAbsent = absentKeys.has(`${result.studentId}|${result.subjectId}`);
      const gradeData = isAbsent
        ? { grade: null, remark: 'ABSENT', points: null, gpa: null }
        : await this.calculateGrade(result.score, schoolId, classId);

      await this.prisma.result.update({
        where: { id: result.id },
        data: {
          grade: gradeData.grade,
          remark: gradeData.remark,
          teacherId,
        },
      });

      // Keep ComputedResult in sync so points/grades stay consistent for
      // reports and the Results Management (Central Hub) workflow.
      await this.prisma.computedResult.upsert({
        where: {
          studentId_subjectId_termId_examType: {
            studentId: result.studentId,
            subjectId: result.subjectId,
            termId,
            examType: 'END_TERM',
          },
        },
        update: {
          totalRawScore: result.score,
          finalPercentage: isAbsent ? null : result.score,
          finalGrade: gradeData.grade,
          finalRemark: gradeData.remark,
          points: gradeData.points,
          gpa: gradeData.gpa,
          status: 'COMPUTED',
          computedAt: new Date(),
        },
        create: {
          studentId: result.studentId,
          subjectId: result.subjectId,
          termId,
          classId,
          schoolId,
          totalRawScore: result.score,
          finalPercentage: isAbsent ? null : result.score,
          finalGrade: gradeData.grade,
          finalRemark: gradeData.remark,
          points: gradeData.points,
          gpa: gradeData.gpa,
          isAbsent,
          status: 'COMPUTED',
          computedAt: new Date(),
        },
      });

      updated++;
    }

    return {
      message: 'Grades recalculated successfully',
      resultsUpdated: updated,
    };
  }

  async recalculatePoints(
    teacherId: string,
    schoolId: string,
    classId: string,
    termId: string,
  ) {
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new ForbiddenException('Invalid term');
    }

    if (term.resultsLocked) {
      throw new ForbiddenException('Results are locked. Contact administrator.');
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        classId,
        academicYearId: term.academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
    });

    const studentIds = enrollments.map((e) => e.studentId);

    const results = await this.prisma.result.findMany({
      where: {
        studentId: { in: studentIds },
        termId,
        schoolId,
        student: { status: 'ACTIVE' },
      },
    });

    const computedResults = await this.prisma.computedResult.findMany({
      where: {
        studentId: { in: studentIds },
        termId,
        schoolId,
      },
      select: { studentId: true, subjectId: true, isAbsent: true },
    });
    const absentKeys = new Set(
      computedResults.filter((c) => c.isAbsent).map((c) => `${c.studentId}|${c.subjectId}`),
    );

    let updated = 0;

    for (const result of results) {
      const isAbsent = absentKeys.has(`${result.studentId}|${result.subjectId}`);
      const gradeData = isAbsent
        ? { grade: null, remark: 'ABSENT', points: null, gpa: null }
        : await this.calculateGrade(result.score, schoolId, classId);

      await this.prisma.computedResult.upsert({
        where: {
          studentId_subjectId_termId_examType: {
            studentId: result.studentId,
            subjectId: result.subjectId,
            termId,
            examType: 'END_TERM',
          },
        },
        update: {
          totalRawScore: result.score,
          finalPercentage: isAbsent ? null : result.score,
          finalGrade: gradeData.grade,
          finalRemark: gradeData.remark,
          points: gradeData.points,
          gpa: gradeData.gpa,
          status: 'COMPUTED',
          computedAt: new Date(),
        },
        create: {
          studentId: result.studentId,
          subjectId: result.subjectId,
          termId,
          classId,
          schoolId,
          totalRawScore: result.score,
          finalPercentage: isAbsent ? null : result.score,
          finalGrade: gradeData.grade,
          finalRemark: gradeData.remark,
          points: gradeData.points,
          gpa: gradeData.gpa,
          isAbsent,
          status: 'COMPUTED',
          computedAt: new Date(),
        },
      });

      updated++;
    }

    return {
      message: 'Points recalculated successfully',
      resultsUpdated: updated,
    };
  }
}
