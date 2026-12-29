import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CompositeSubjectService } from '../composite-subject/composite-subject.service';
import { GradingEngineService } from '../grading-engine/grading-engine.service';
import { StudentSubjectService } from '../student-subject/student-subject.service';
import { normalizeExamType } from '../common/utils/exam-type.util';
import {
  checkEczEligibility,
  detectEczGradingSystem,
  detectEczGradingSystemFromScales,
  EczGradingSystem,
  ECZ_MAX_BEST_SIX_POINTS,
  ECZ_MIN_BEST_SIX_POINTS,
} from '../ecz-eligibility/ecz-eligibility.util';

@Injectable()
export class ReportCardEngineService {
  private readonly logger = new Logger(ReportCardEngineService.name);

  constructor(
    private prisma: PrismaService,
    private compositeSubjectService: CompositeSubjectService,
    private gradingEngine: GradingEngineService,
    private studentSubjectService: StudentSubjectService,
  ) {}

  async generateReportCardData(
    studentId: string,
    termId: string,
    schoolId: string,
    examType?: string,
  ) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: {
        enrollments: {
          where: { status: 'ACTIVE' },
          include: {
            class: {
              select: {
                id: true,
                name: true,
                gradingSystemId: true,
                levelType: {
                  select: { name: true },
                },
                includeDigitalStamp: true,
                includeDigitalSignature: true,
                classTeacher: {
                  select: { id: true, firstName: true, lastName: true },
                },
              },
            },
            academicYear: true,
          },
        },
      },
    });

    if (!student) {
      throw new NotFoundException('Student not found');
    }

    const enrollment = student.enrollments.find(e => true);
    if (!enrollment) {
      throw new NotFoundException('No active enrollment found');
    }

    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

let resultSheet = examType
      ? await this.prisma.resultSheet.findFirst({
          where: { schoolId, classId: enrollment.classId, termId, examType },
          orderBy: { updatedAt: 'desc' },
          select: { examType: true },
        })
      : null;

    if (!resultSheet && !examType) {
      resultSheet = await this.prisma.resultSheet.findFirst({
        where: { schoolId, classId: enrollment.classId, termId, examType: 'END_TERM' },
        orderBy: { updatedAt: 'desc' },
        select: { examType: true },
      });
    }

    if (!resultSheet && !examType) {
      resultSheet = await this.prisma.resultSheet.findFirst({
        where: { schoolId, classId: enrollment.classId, termId },
        orderBy: { updatedAt: 'desc' },
        select: { examType: true },
      });
    }

    const selectedExamType = normalizeExamType(examType || resultSheet?.examType);

    const computedResults = await this.prisma.computedResult.findMany({
      where: {
        studentId,
        termId,
        classId: enrollment.classId,
        examType: selectedExamType,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
      include: {
        subject: true,
      },
      orderBy: [
        { subject: { name: 'asc' } },
      ],
    });

    const allAssessmentResults = await this.prisma.studentAssessmentResult.findMany({
      where: {
        studentId,
        termId,
        classId: enrollment.classId,
        status: { not: 'DRAFT' },
      },
      include: {
        assessmentDef: true,
        subject: true,
      },
      orderBy: [
        { subject: { name: 'asc' } },
        { assessmentDef: { sortOrder: 'asc' } },
      ],
    });
    const assessmentResults = allAssessmentResults.filter(result => normalizeExamType(result.assessmentDef.examType) === selectedExamType);

    // Filter by student's assigned subjects
    const validSubjectIds = await this.studentSubjectService.getClassSubjectsForStudent(studentId, enrollment.classId);
    const filteredComputedResults = computedResults.filter(r => validSubjectIds.includes(r.subjectId));
    const filteredAssessmentResults = assessmentResults.filter(r => validSubjectIds.includes(r.subjectId));

    // End-of-Term report cards should also reflect the learner's Mid-Term
    // performance, even when Mid-Term marks live in separate ComputedResult
    // rows rather than assessment components.
    const midTermComputedResults = selectedExamType === 'END_TERM'
      ? await this.prisma.computedResult.findMany({
          where: {
            studentId,
            termId,
            classId: enrollment.classId,
            examType: 'MID_TERM',
            status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
            student: { status: 'ACTIVE' },
          },
          include: { subject: true },
        })
      : [];
    const filteredMidTermResults = midTermComputedResults.filter(r => validSubjectIds.includes(r.subjectId));
    const midTermResultMap = new Map(filteredMidTermResults.map(r => [r.subjectId, r]));
    const assessmentConfigurations = await this.prisma.termAssessmentConfiguration.findMany({
      where: { classId: enrollment.classId, termId, subjectId: { in: validSubjectIds } },
      include: { assessmentDef: { select: { id: true, name: true, code: true, examType: true } } },
    });
    const configurationByDefinition = new Map(assessmentConfigurations.map(configuration => [configuration.assessmentDefId, configuration]));

    // Fallback: read from Result table for subjects where ComputedResult has NULL scores.
    // Legacy Result rows have no exam type and represent End-Term only.
    const legacyResults = selectedExamType === 'END_TERM'
      ? await this.prisma.result.findMany({
          where: {
            studentId,
            termId,
            schoolId,
            student: { status: 'ACTIVE' },
          },
          include: { subject: true },
        })
      : [];
    const legacyResultMap = new Map<string, typeof legacyResults[0]>();
    for (const r of legacyResults) {
      if (!validSubjectIds.includes(r.subjectId)) continue;
      legacyResultMap.set(r.subjectId, r);
    }

    const subjectBreakdown: any[] = [];
    for (const result of filteredComputedResults) {
      const assessments = filteredAssessmentResults
        .filter(a => a.subjectId === result.subjectId)
        .map(a => ({
          name: a.assessmentDef.name,
          code: a.assessmentDef.code,
          rawScore: a.rawScore,
          maxScore: a.maxScore,
          percentage: a.percentage,
          grade: a.grade,
          isAbsent: a.isAbsent,
          absentCode: a.isAbsent
            ? String((a.metadata as any)?.absentCode || a.remarks?.match(/\[Absent-([XA])\]/i)?.[1] || 'X').toUpperCase()
            : null,
          }));
      const assessmentComponents = allAssessmentResults
        .filter(a => a.subjectId === result.subjectId)
        .map(a => {
          const configuration = configurationByDefinition.get(a.assessmentDefId);
          const percentage = a.isAbsent ? null : a.percentage ?? (a.maxScore ? ((a.rawScore ?? 0) / a.maxScore) * 100 : null);
          const examType = normalizeExamType(a.assessmentDef.examType);
          return {
            name: a.assessmentDef.name,
            code: a.assessmentDef.code,
            examType,
            rawScore: a.rawScore,
            maxScore: a.maxScore,
            percentage: percentage == null ? null : parseFloat(Number(percentage).toFixed(2)),
            isAbsent: a.isAbsent,
            absentCode: a.isAbsent
              ? String((a.metadata as any)?.absentCode || a.remarks?.match(/\[Absent-([XA])\]/i)?.[1] || 'X').toUpperCase()
              : null,
            weightPercentage: configuration?.weightPercentage ?? null,
            weightedContribution: percentage != null && configuration?.weightPercentage != null
              ? parseFloat(((percentage * configuration.weightPercentage) / 100).toFixed(2))
              : null,
          };
        });
      const subjectConfigurations = assessmentConfigurations.filter(configuration => configuration.subjectId === result.subjectId);
      const configuredExamTypes = new Set(subjectConfigurations.map(configuration => normalizeExamType(configuration.assessmentDef.examType)));
      const totalConfiguredWeight = subjectConfigurations.reduce((sum, configuration) => sum + (configuration.weightPercentage ?? 0), 0);
      const hasCrossExamWeighting = configuredExamTypes.has('MID_TERM') && configuredExamTypes.has('END_TERM') && totalConfiguredWeight === 100;
      const weightingLabel = hasCrossExamWeighting
        ? subjectConfigurations
          .filter(configuration => ['MID_TERM', 'END_TERM'].includes(normalizeExamType(configuration.assessmentDef.examType)))
          .map(configuration => `${normalizeExamType(configuration.assessmentDef.examType) === 'MID_TERM' ? 'Mid' : 'End'} ${configuration.weightPercentage ?? 0}%`)
          .join(' + ')
        : null;
      const periodScore = (examType: string) => {
        const scores = assessmentComponents.filter(component => component.examType === examType && component.percentage != null).map(component => component.percentage as number);
        return scores.length ? parseFloat((scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(2)) : null;
      };

      // If ComputedResult has NULL scores, fall back to Result table
      const isAbsent = result.isAbsent === true;
      const absentCode = String((result.metadata as any)?.absentCode || result.finalRemark?.match(/\(([XA])\)/i)?.[1] || 'X').toUpperCase();
      let totalRawScore = isAbsent ? null : result.totalRawScore;
      let finalPercentage = isAbsent ? null : result.finalPercentage ?? result.totalRawScore;
      let finalGrade = isAbsent ? null : result.finalGrade;
      let finalRemark = isAbsent ? `ABSENT (${absentCode})` : result.finalRemark;
      let points = isAbsent ? null : result.points;
      let gpa = isAbsent ? null : result.gpa;

      if (!isAbsent && finalPercentage == null) {
        const legacy = legacyResultMap.get(result.subjectId);
        if (legacy && legacy.score != null) {
          totalRawScore = legacy.score;
          finalPercentage = legacy.score;
          finalGrade = legacy.grade ?? null;
          finalRemark = legacy.remark ?? null;
        }
      }

      // Fallback: the computed row can carry a raw score but no final
      // percentage (e.g. marks entered for assessments that had no matching
      // weighting config, so the compute pipeline never produced a percentage).
      // Derive an equal-weight percentage from the assessment results — the
      // same formula the assessment engine uses when no config exists — so a
      // scored subject is never shown as all-dashes (%/Grade/Pts/Remark).
      if (!isAbsent && finalPercentage == null) {
        const scoredAssessments = assessments.filter(a => a.rawScore != null);
        if (scoredAssessments.length > 0) {
          const rawTotal = scoredAssessments.reduce((sum, a) => sum + (a.rawScore ?? 0), 0);
          const maxTotal = scoredAssessments.reduce((sum, a) => sum + (a.maxScore ?? 100), 0);
          if (maxTotal > 0) {
            finalPercentage = parseFloat(((rawTotal / maxTotal) * 100).toFixed(2));
          }
        }
      }

      // Guard against a legacy data inconsistency where an overall score was
      // recorded in the Result/weighted tables but no component (assessment)
      // rows exist, leaving totalRawScore at 0 while finalPercentage is valid.
      // This happens for the earliest-enrolled students whose results were
      // entered before per-assessment entry existed. Surface the real score
      // instead of a misleading zero in the report's Score column.
      if (!isAbsent && totalRawScore === 0 && finalPercentage != null && finalPercentage > 0) {
        const legacy = legacyResultMap.get(result.subjectId);
        totalRawScore = legacy?.score != null ? legacy.score : finalPercentage;
      }

      // Compute points from grading engine if not available
      if (!isAbsent && points == null && finalPercentage != null) {
        try {
          const gradeResult = await this.gradingEngine.computeGradeFull(
            finalPercentage, enrollment.classId, result.subjectId, termId, schoolId,
          );
          points = gradeResult.points ?? null;
          gpa = gradeResult.gpa ?? null;
          if (!finalGrade && gradeResult.grade) finalGrade = gradeResult.grade;
          if (!finalRemark && gradeResult.remark) finalRemark = gradeResult.remark;
        } catch {
          // Grading engine failed, use inline fallback
          if (finalPercentage >= 75) { points = 1; finalGrade = finalGrade ?? 'A'; }
          else if (finalPercentage >= 65) { points = 2; finalGrade = finalGrade ?? 'B'; }
          else if (finalPercentage >= 50) { points = 3; finalGrade = finalGrade ?? 'C'; }
          else if (finalPercentage >= 40) { points = 4; finalGrade = finalGrade ?? 'D'; }
          else { points = 5; finalGrade = finalGrade ?? 'E'; }
        }
      }

      const midTermResult = midTermResultMap.get(result.subjectId);
      const computedMidTermPercentage = midTermResult && !midTermResult.isAbsent
        ? (midTermResult.finalPercentage ?? midTermResult.totalRawScore ?? null)
        : null;
      const midTermPercentage = periodScore('MID_TERM')
        ?? computedMidTermPercentage
        ?? (selectedExamType === 'MID_TERM' && !isAbsent ? finalPercentage : null);
      const endTermPercentage = periodScore('END_TERM')
        ?? (selectedExamType === 'END_TERM' && !isAbsent ? finalPercentage : null);

      subjectBreakdown.push({
        subjectId: result.subjectId,
        subjectName: result.subject.name,
        subjectCode: result.subject.code,
        totalRawScore,
        totalWeightedScore: result.totalWeightedScore,
        // The visible "Score" must be the final computed score (percentage),
        // NOT the raw component sum (e.g. Mid-Term 50 + End-of-Term 56 = 106),
        // which is meaningless when components have different max/weight.
        score: finalPercentage ?? totalRawScore,
        finalPercentage,
        finalGrade,
        finalRemark,
        points,
        gpa,
        isAbsent,
        absentCode: isAbsent ? (absentCode === 'A' ? 'A' : 'X') : null,
        classRank: result.classRank,
        subjectRank: result.subjectRank,
        assessments,
        assessmentComponents,
        midTermPercentage,
        endTermPercentage,
        midTermGrade: midTermResult?.finalGrade ?? null,
        midTermIsAbsent: midTermResult?.isAbsent === true,
        hasCrossExamWeighting,
        weightingLabel,
      });
    }

    // Fallback: include subjects present only in the Result table (e.g. Excel-imported results)
    const coveredSubjectIds = new Set(subjectBreakdown.map((s) => s.subjectId));
    for (const legacy of legacyResults) {
      if (legacy.score == null || coveredSubjectIds.has(legacy.subjectId)) continue;

      let legacyGrade = legacy.grade ?? null;
      let legacyRemark = legacy.remark ?? null;
      let legacyPoints: number | null = null;
      let legacyGpa: number | null = null;

      try {
        const gradeResult = await this.gradingEngine.computeGradeFull(
          legacy.score, enrollment.classId, legacy.subjectId, termId, schoolId,
        );
        legacyPoints = gradeResult.points ?? null;
        legacyGpa = gradeResult.gpa ?? null;
        if (!legacyGrade && gradeResult.grade) legacyGrade = gradeResult.grade;
        if (!legacyRemark && gradeResult.remark) legacyRemark = gradeResult.remark;
      } catch {
        if (legacy.score >= 75) { legacyPoints = 1; legacyGrade = legacyGrade ?? 'A'; }
        else if (legacy.score >= 65) { legacyPoints = 2; legacyGrade = legacyGrade ?? 'B'; }
        else if (legacy.score >= 50) { legacyPoints = 3; legacyGrade = legacyGrade ?? 'C'; }
        else if (legacy.score >= 40) { legacyPoints = 4; legacyGrade = legacyGrade ?? 'D'; }
        else { legacyPoints = 5; legacyGrade = legacyGrade ?? 'E'; }
      }

      const legacyMidTermResult = midTermResultMap.get(legacy.subjectId);
      const legacyMidTermPercentage = legacyMidTermResult && !legacyMidTermResult.isAbsent
        ? (legacyMidTermResult.finalPercentage ?? legacyMidTermResult.totalRawScore ?? null)
        : null;

      subjectBreakdown.push({
        subjectId: legacy.subjectId,
        subjectName: legacy.subject.name,
        subjectCode: legacy.subject.code,
        totalRawScore: legacy.score,
        totalWeightedScore: legacy.score,
        score: legacy.score,
        finalPercentage: legacy.score,
        finalGrade: legacyGrade,
        finalRemark: legacyRemark,
        points: legacyPoints,
        gpa: legacyGpa,
        classRank: null,
        subjectRank: null,
        assessments: [],
        assessmentComponents: [],
        midTermPercentage: legacyMidTermPercentage,
        endTermPercentage: legacy.score,
        midTermGrade: legacyMidTermResult?.finalGrade ?? null,
        midTermIsAbsent: legacyMidTermResult?.isAbsent === true,
        hasCrossExamWeighting: false,
        weightingLabel: null,
      });
    }

    // Apply composite subject transformations
    const processedBreakdown = await this.applyCompositeTransform(
      subjectBreakdown, studentId, termId, enrollment.classId, schoolId,
    );

    // --- Compute class rank on-the-fly from all students' average percentages ---
    // Class-scoped: only students currently enrolled in this class count toward
    // the rank and class size. Legacy Result rows have no classId, so without
    // this membership filter the denominator can balloon to the WHOLE SCHOOL
    // (e.g. "338 / 638" for a class of fewer than 80 learners).
    const classMembers = await this.prisma.enrollment.findMany({
      where: {
        classId: enrollment.classId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      select: { studentId: true },
    });
    const classMemberIds = classMembers.map(m => m.studentId);
    const classStudentIds = new Set(classMemberIds);
    const assignedSubjectMap = await this.studentSubjectService.getClassSubjectsForStudents(
      classMemberIds,
      enrollment.classId,
    );
    const isAssignedSubject = (studentId: string, subjectId: string) =>
      assignedSubjectMap.get(studentId)?.includes(subjectId) ?? true;

    let allStudentResults = await this.prisma.computedResult.findMany({
      where: {
        termId,
        classId: enrollment.classId,
        examType: selectedExamType,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
      select: { studentId: true, subjectId: true, finalPercentage: true, totalRawScore: true },
    });
    allStudentResults = allStudentResults.filter((result) => isAssignedSubject(result.studentId, result.subjectId));
    // Legacy Result rows do not carry an exam type and represent End-Term only.
    const allLegacyResults = selectedExamType === 'END_TERM'
      ? await this.prisma.result.findMany({
          where: {
            termId,
            schoolId,
            student: { status: 'ACTIVE' },
            studentId: { in: classMemberIds },
          },
          select: { studentId: true, subjectId: true, score: true },
        })
      : [];
    const allLegacyMap = new Map<string, number[]>();
    for (const lr of allLegacyResults) {
      if (lr.score != null && classStudentIds.has(lr.studentId) && isAssignedSubject(lr.studentId, lr.subjectId)) {
        const arr = allLegacyMap.get(lr.studentId) ?? [];
        arr.push(lr.score);
        allLegacyMap.set(lr.studentId, arr);
      }
    }

    // Compute per-student average across all subjects
    const studentAvgMap = new Map<string, { total: number; count: number }>();
    for (const sr of allStudentResults) {
      const key = sr.studentId;
      const existing = studentAvgMap.get(key) ?? { total: 0, count: 0 };
      const score = sr.finalPercentage ?? sr.totalRawScore;
      if (score != null) {
        existing.total += score;
        existing.count += 1;
      }
      studentAvgMap.set(key, existing);
    }
    // Fill in NULL scores from legacy for students missing data
    for (const [sid, scores] of allLegacyMap.entries()) {
      const existing = studentAvgMap.get(sid) ?? { total: 0, count: 0 };
      if (existing.count === 0 && scores.length > 0) {
        existing.total = scores.reduce((a, b) => a + b, 0);
        existing.count = scores.length;
        studentAvgMap.set(sid, existing);
      }
    }

    const rankedStudents = Array.from(studentAvgMap.entries())
      .map(([sid, data]) => ({
        studentId: sid,
        average: data.count > 0 ? data.total / data.count : 0,
      }))
      .filter(s => classStudentIds.has(s.studentId))
      .sort((a, b) => b.average - a.average);

    let computedClassRank: number | null = null;
    let computedClassSize = rankedStudents.length;
    let lastRankAvg: number | null = null;
    let lastRank = 0;
    for (let i = 0; i < rankedStudents.length; i++) {
      const s = rankedStudents[i];
      if (lastRankAvg === null || Math.abs(s.average - lastRankAvg) > 0.001) {
        lastRank = i + 1;
        lastRankAvg = s.average;
      }
      if (s.studentId === studentId) {
        computedClassRank = lastRank;
        break;
      }
    }
    // Percentile (1-100)
    const computedPercentile = computedClassRank != null && computedClassSize > 0
      ? Math.round(((computedClassSize - computedClassRank) / computedClassSize) * 100)
      : null;

    // Subject rank (tie-aware) within the class, computed on the fly so the
    // report's Rank column is never empty when rankings haven't been persisted.
    const subjectScoreMap = new Map<string, { studentId: string; finalPercentage: number }[]>();
    for (const sr of allStudentResults) {
      if (sr.finalPercentage == null) continue;
      const rows = subjectScoreMap.get(sr.subjectId) ?? [];
      rows.push({ studentId: sr.studentId, finalPercentage: sr.finalPercentage });
      subjectScoreMap.set(sr.subjectId, rows);
    }
    const subjectRankMap = new Map<string, Map<string, number>>();
    for (const [subjectId, rows] of subjectScoreMap) {
      rows.sort((a, b) => b.finalPercentage - a.finalPercentage);
      const perStudent = new Map<string, number>();
      let lastRank = 0;
      let lastPct: number | null = null;
      for (let i = 0; i < rows.length; i++) {
        if (lastPct === null || Math.abs(rows[i].finalPercentage - lastPct) > 0.001) {
          lastRank = i + 1;
          lastPct = rows[i].finalPercentage;
        }
        perStudent.set(rows[i].studentId, lastRank);
      }
      subjectRankMap.set(subjectId, perStudent);
    }

    // Composite subjects never appear in computedResult rows, so ranks for them
    // must be derived from their component scores across the whole class. This
    // keeps the Rank column populated for every composite subject in every class.
    const compositeRankMap = await this.computeCompositeRankMap(
      termId, enrollment.classId, schoolId, classStudentIds, allStudentResults,
    );
    for (const [compositeId, perStudent] of compositeRankMap) {
      subjectRankMap.set(compositeId, perStudent);
    }

    // Read TermSummary if available (may have additional data). TermSummary is
    // stored per term without an exam type, so only trust it for End-Term.
    const termSummary = await this.prisma.termSummary.findFirst({
      where: { studentId, termId },
    });
    const effectiveTermSummary = selectedExamType === 'END_TERM' ? termSummary : null;

    const attendance = await this.prisma.attendance.findMany({
      where: {
        studentId,
        date: {
          gte: term.startDate,
          lte: term.endDate,
        },
      },
    });

    const attendanceRate = attendance.length > 0
      ? (attendance.filter(a => a.status === 'PRESENT' || a.status === 'LATE').length / attendance.length) * 100
      : null;

    // Load curriculum rules for best-subject selection
    const schoolCurriculum = await this.prisma.schoolCurriculum.findFirst({
      where: { schoolId },
      include: {
        curriculumVersion: {
          include: {
            bestSubjectRules: true,
          },
        },
      },
    });

    const bestSubjectRule = schoolCurriculum?.curriculumVersion?.bestSubjectRules?.[0] ?? null;

    const mustIncludeIds = new Set((bestSubjectRule?.mustIncludeSubjectIds as string[]) ?? []);
    const excludeIds = new Set((bestSubjectRule?.excludeSubjectIds as string[]) ?? []);
    const priorityGroupIds = (bestSubjectRule?.priorityGroupIds as string[]) ?? [];
    const bestCount = bestSubjectRule?.count ?? 6;

    // Load performance categories for this curriculum (fallback: all categories for school, then built-in defaults)
    let performanceCategories = await this.prisma.performanceCategory.findMany({
      where: {
        curriculumVersionId: schoolCurriculum?.curriculumVersionId ?? undefined,
      },
      orderBy: { minScore: 'desc' },
    });
    if (performanceCategories.length === 0) {
      performanceCategories = await this.prisma.performanceCategory.findMany({
        where: { schoolId },
        orderBy: { minScore: 'desc' },
      });
    }
    // Built-in default categories when DB has none
    const defaultCategories = [
      { minScore: 80, maxScore: 100, label: 'Excellent', color: '#10b981' },
      { minScore: 70, maxScore: 79.99, label: 'Very Good', color: '#22c55e' },
      { minScore: 60, maxScore: 69.99, label: 'Good', color: '#3b82f6' },
      { minScore: 50, maxScore: 59.99, label: 'Average', color: '#f59e0b' },
      { minScore: 40, maxScore: 49.99, label: 'Below Average', color: '#f97316' },
      { minScore: 0, maxScore: 39.99, label: 'Poor', color: '#ef4444' },
    ];
    const effectiveCategories = performanceCategories.length > 0
      ? performanceCategories
      : defaultCategories;

    // Enrich subject breakdown with performance category
    const enrichedBreakdown = processedBreakdown.map(s => {
      const pct = s.finalPercentage ?? 0;
      const cat = effectiveCategories.find(
        c => pct >= (c.minScore ?? 0) && (c.maxScore == null || pct <= c.maxScore),
      ) ?? effectiveCategories.find(c => c.minScore == null && c.maxScore == null);
      return { ...s, performanceCategory: cat ? { label: cat.label, color: cat.color } : null };
    });

    // Recompute subject ranks for the selected exam type so stale persisted ranks
    // from older mixed-exam calculations can never leak into the report card.
    const breakdownWithRanks = enrichedBreakdown.map(s => {
      if (s.finalPercentage == null) return s;
      const rank = subjectRankMap.get(s.subjectId)?.get(studentId);
      return rank != null ? { ...s, subjectRank: rank } : s;
    });

    // --- Real strengths/weaknesses from subject breakdown ---
    const sortedSubjects = [...enrichedBreakdown]
      .filter(s => s.finalPercentage != null)
      .sort((a, b) => (b.finalPercentage ?? 0) - (a.finalPercentage ?? 0));
    const topSubjects = sortedSubjects.slice(0, 3);
    const bottomSubjects = sortedSubjects.slice(-3).reverse();

    // --- Overall average from subject breakdown ---
    const subjectsWithScores = enrichedBreakdown.filter(s => s.finalPercentage != null);
    const computedOverallPct = subjectsWithScores.length > 0
      ? parseFloat((subjectsWithScores.reduce((sum, s) => sum + (s.finalPercentage ?? 0), 0) / subjectsWithScores.length).toFixed(2))
      : null;

    const overallPct = effectiveTermSummary?.overallPercentage ?? computedOverallPct;

    // --- Compute real parent analytics ---
    const strengths = topSubjects.map(s => `${s.subjectName} (${s.finalPercentage}% - ${s.finalGrade ?? 'N/A'})`);
    const weaknesses = bottomSubjects.map(s => `${s.subjectName} (${s.finalPercentage}% - ${s.finalGrade ?? 'N/A'})`);

    // Generate real insights based on actual performance
    const passedCount = subjectsWithScores.filter(s => (s.finalPercentage ?? 0) >= 50).length;
    const failedCount = subjectsWithScores.length - passedCount;
    const highestSubject = topSubjects[0];
    const lowestSubject = bottomSubjects[0];
    const avgScore = overallPct ?? 0;

    const insightsList: string[] = [];
    if (highestSubject) {
      insightsList.push(`${student.firstName} performed best in ${highestSubject.subjectName} with ${highestSubject.finalPercentage}% (${highestSubject.finalGrade}).`);
    }
    if (lowestSubject && lowestSubject.subjectId !== highestSubject?.subjectId) {
      insightsList.push(`${lowestSubject.subjectName} is the weakest area at ${lowestSubject.finalPercentage}% (${lowestSubject.finalGrade}). Focus should be placed on improving this subject.`);
    }
    if (failedCount > 0) {
      insightsList.push(`${failedCount} of ${subjectsWithScores.length} subject(s) scored below 50%. Additional attention is needed in ${bottomSubjects.map(s => s.subjectName).join(', ')}.`);
    }
    if (avgScore >= 75) {
      insightsList.push(`Overall performance is excellent with an average of ${avgScore}%. Continue the good work.`);
    } else if (avgScore >= 60) {
      insightsList.push(`Overall performance is good with an average of ${avgScore}%. With more effort, results can improve further.`);
    } else if (avgScore >= 50) {
      insightsList.push(`Overall average is ${avgScore}%. More study time and focused preparation are recommended.`);
    } else {
      insightsList.push(`Overall average is ${avgScore}%. Serious academic improvement is needed across multiple subjects.`);
    }

    const computedStrengths = effectiveTermSummary?.strengths ?? (strengths.length > 0 ? strengths : null);
    const computedWeaknesses = effectiveTermSummary?.weaknesses ?? (weaknesses.length > 0 ? weaknesses : null);
    const computedInsights = effectiveTermSummary?.aiInsights ?? (insightsList.length > 0 ? insightsList : null);

    const getPerformanceCategory = (percentage: number | null) => {
      if (percentage == null) return null;
      const cat = effectiveCategories.find(
        c => percentage >= (c.minScore ?? 0) && (c.maxScore == null || percentage <= c.maxScore),
      );
      return cat ? { label: cat.label, color: cat.color } : null;
    };

    // Curriculum-aware best subjects:
    // 1. Must include mustIncludeSubjects (English, Math)
    // 2. Exclude excludeSubjects (SP1, SP2)
    // 3. Prefer subjects from priority groups
    // 4. Select up to bestCount
    let pool = [...enrichedBreakdown].filter(s => s.points !== null && !excludeIds.has(s.subjectId));

    const compulsory: typeof enrichedBreakdown = [];
    const remaining: typeof enrichedBreakdown = [];

    for (const s of pool) {
      if (mustIncludeIds.has(s.subjectId)) {
        compulsory.push(s);
      } else {
        remaining.push(s);
      }
    }

    // Sort remaining by points ascending (lower = better), then by priority group
    remaining.sort((a, b) => {
      const aPrio = priorityGroupIds.length > 0 && a.subjectId ? 0 : 1;
      const bPrio = priorityGroupIds.length > 0 && b.subjectId ? 0 : 1;
      if (aPrio !== bPrio) return aPrio - bPrio;
      return (a.points ?? 99) - (b.points ?? 99);
    });

    const bestSubjects = [...compulsory, ...remaining].slice(0, bestCount);

    const rawTotalPoints = bestSubjects.reduce((sum, s) => sum + (s.points ?? 0), 0);
    const totalPoints = bestSubjects.length > 0 ? Math.max(ECZ_MIN_BEST_SIX_POINTS, rawTotalPoints) : 0;

    // ECZ university / school-certificate eligibility over all graded subjects.
    // Prefer the class's actual grade scale (5-point competency = Forms, 9-point = Grades)
    // and fall back to level/class names.
    const eczGradingSystem =
      (await this.resolveEczGradingSystem(enrollment.class)) ??
      (detectEczGradingSystem(enrollment.class.levelType?.name ?? enrollment.class.name ?? null) as EczGradingSystem);
    const eligibility = checkEczEligibility(
      enrichedBreakdown.map((s: any) => ({
        name: s.subjectName,
        score: s.finalPercentage,
        grade: s.finalGrade,
        points: s.points,
      })),
      eczGradingSystem,
    );

    // Load division rules for classification
    const divisionRules = await this.prisma.divisionRule.findMany({
      where: {
        curriculumVersionId: schoolCurriculum?.curriculumVersionId ?? undefined,
        examStructureId: null,
      },
      orderBy: { maxScore: 'desc' },
    });

    const division = overallPct != null
      ? divisionRules.find(r => r.minScore <= overallPct && r.maxScore >= overallPct) ?? null
      : null;

    return {
      student: {
        id: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        admissionNumber: student.admissionNumber,
        gender: student.gender,
        dateOfBirth: student.dateOfBirth,
        photoUrl: student.photoUrl,
      },
      class: {
        id: enrollment.classId,
        name: enrollment.class.name,
        level: enrollment.class.levelType?.name,
        classTeacherId: enrollment.class.classTeacher?.id ?? null,
        classTeacherName: enrollment.class.classTeacher
          ? `${enrollment.class.classTeacher.firstName} ${enrollment.class.classTeacher.lastName}`.trim()
          : null,
        includeDigitalStamp: enrollment.class.includeDigitalStamp ?? null,
        includeDigitalSignature: enrollment.class.includeDigitalSignature ?? null,
      },
      academicYear: {
        id: enrollment.academicYearId,
        name: enrollment.academicYear.name,
      },
      term: {
        id: termId,
        name: term.name,
        startDate: term.startDate,
        endDate: term.endDate,
      },
      examType: selectedExamType,
      subjectBreakdown: breakdownWithRanks,
      bestSubjects,
      totalPoints,
      bestSix: eligibility.bestSix.map((s) => ({
        subjectName: s.name,
        finalPercentage: s.score,
        finalGrade: s.grade,
        points: s.points,
      })),
      bestSixTotal: eligibility.bestSixTotal,
      universityEligible: eligibility.universityEligible,
      certificateAwarded: eligibility.certificateAwarded,
      eligibilityStatus: eligibility.status,
      eligibility: {
        bestSix: eligibility.bestSix.map((s) => ({
          subjectName: s.name,
          finalPercentage: s.score,
          finalGrade: s.grade,
          points: s.points,
          remark: s.remark,
        })),
        bestSixTotal: eligibility.bestSixTotal,
        universityEligible: eligibility.universityEligible,
        certificateAwarded: eligibility.certificateAwarded,
        status: eligibility.status,
        certificateName: eligibility.certificateName,
        gradingSystem: eligibility.gradingSystem,
        maxBestSixPoints: ECZ_MAX_BEST_SIX_POINTS[eligibility.gradingSystem],
        englishPassed: eligibility.englishPassed,
        mathPassed: eligibility.mathPassed,
        sciencePassed: eligibility.sciencePassed,
        englishSubject: eligibility.englishSubject
          ? { subjectName: eligibility.englishSubject.name, finalPercentage: eligibility.englishSubject.score, finalGrade: eligibility.englishSubject.grade, points: eligibility.englishSubject.points }
          : null,
        mathSubject: eligibility.mathSubject
          ? { subjectName: eligibility.mathSubject.name, finalPercentage: eligibility.mathSubject.score, finalGrade: eligibility.mathSubject.grade, points: eligibility.mathSubject.points }
          : null,
        scienceSubject: eligibility.scienceSubject
          ? { subjectName: eligibility.scienceSubject.name, finalPercentage: eligibility.scienceSubject.score, finalGrade: eligibility.scienceSubject.grade, points: eligibility.scienceSubject.points }
          : null,
        hasFailingSubject: eligibility.hasFailingSubject,
        failingSubjects: eligibility.failingSubjects,
        details: eligibility.details,
      },
      bestSubjectsAverage: bestSubjects.length > 0
        ? parseFloat((bestSubjects.reduce((sum, s) => sum + (s.finalPercentage ?? 0), 0) / bestSubjects.length).toFixed(2))
        : null,
      division: division ? {
        code: division.code,
        division: division.division,
        label: division.label,
        color: division.color,
      } : null,
      performanceCategory: getPerformanceCategory(overallPct),
      termSummary: {
        overallPercentage: effectiveTermSummary?.overallPercentage ?? computedOverallPct,
        overallGrade: effectiveTermSummary?.overallGrade ?? null,
        overallRemark: effectiveTermSummary?.overallRemark ?? null,
        gpa: effectiveTermSummary?.gpa ?? null,
        totalPoints: effectiveTermSummary?.totalPoints ?? totalPoints,
        classRank: computedClassRank ?? effectiveTermSummary?.classRank ?? null,
        classSize: computedClassSize ?? effectiveTermSummary?.classSize ?? null,
        percentile: computedPercentile ?? effectiveTermSummary?.percentile ?? null,
        strengths: computedStrengths,
        weaknesses: computedWeaknesses,
        teacherRemarks: effectiveTermSummary?.teacherRemarks ?? null,
        aiInsights: computedInsights,
      },
      attendance: {
        totalDays: attendance.length,
        presentDays: attendance.filter(a => a.status === 'PRESENT').length,
        absentDays: attendance.filter(a => a.status === 'ABSENT').length,
        lateDays: attendance.filter(a => a.status === 'LATE').length,
        attendanceRate: attendanceRate ? parseFloat(attendanceRate.toFixed(2)) : null,
      },
      curriculum: {
        version: schoolCurriculum?.curriculumVersion?.name ?? null,
        bestSubjectRule: bestSubjectRule ? { name: bestSubjectRule.name, count: bestSubjectRule.count } : null,
      },
      assessmentSummary: (() => {
        const hasWeightedExamComponents = breakdownWithRanks.some(subject => subject.hasCrossExamWeighting);
        const midTermRows = selectedExamType === 'END_TERM'
          ? breakdownWithRanks.filter(subject => subject.midTermPercentage != null || subject.midTermIsAbsent === true)
          : [];
        const comparisons = midTermRows.map(subject => {
          const midTermPercentage = subject.midTermPercentage ?? null;
          const endTermPercentage = subject.endTermPercentage ?? null;
          const change = midTermPercentage != null && endTermPercentage != null
            ? parseFloat((endTermPercentage - midTermPercentage).toFixed(2))
            : null;
          return {
            subjectId: subject.subjectId,
            subjectName: subject.subjectName,
            midTermPercentage,
            endTermPercentage,
            midTermGrade: subject.midTermGrade ?? null,
            endTermGrade: subject.finalGrade ?? null,
            midTermIsAbsent: subject.midTermIsAbsent === true,
            endTermIsAbsent: subject.isAbsent === true,
            midTermBarWidth: midTermPercentage != null ? Math.max(0, Math.min(100, midTermPercentage)) : 0,
            endTermBarWidth: endTermPercentage != null ? Math.max(0, Math.min(100, endTermPercentage)) : 0,
            change,
            changeDisplay: change == null ? '—' : `${change > 0 ? '+' : ''}${change}%`,
            trendClass: change == null || change === 0 ? 'trend-same' : change > 0 ? 'trend-up' : 'trend-down',
            trendSymbol: change == null || change === 0 ? '—' : change > 0 ? '▲' : '▼',
          };
        });
        const averageOf = (values: Array<number | null>) => {
          const valid = values.filter((value): value is number => value != null);
          return valid.length
            ? parseFloat((valid.reduce((sum, value) => sum + value, 0) / valid.length).toFixed(2))
            : null;
        };
        const midTermAverage = averageOf(comparisons.map(comparison => comparison.midTermPercentage));
        const endTermAverage = averageOf(comparisons.map(comparison => comparison.endTermPercentage));
        const overallChange = midTermAverage != null && endTermAverage != null
          ? parseFloat((endTermAverage - midTermAverage).toFixed(2))
          : null;
        return {
          hasWeightedExamComponents,
          hasPeriodComparison: comparisons.length > 0,
          comparisons,
          periodAverages: {
            midTermPercentage: midTermAverage,
            endTermPercentage: endTermAverage,
            change: overallChange,
            changeDisplay: overallChange == null ? '—' : `${overallChange > 0 ? '+' : ''}${overallChange}%`,
            trendClass: overallChange == null || overallChange === 0 ? 'trend-same' : overallChange > 0 ? 'trend-up' : 'trend-down',
            trendSymbol: overallChange == null || overallChange === 0 ? '—' : overallChange > 0 ? '▲' : '▼',
          },
        };
      })(),
      generatedAt: new Date(),
    };
  }

  // Resolve the ECZ grading system from the class's actual grade scale (if any).
  // Returns null when the scale is not an unambiguous ECZ 1-9 / 1-5 point scale.
  private async resolveEczGradingSystem(cls: { id?: string; gradingSystemId?: string | null }): Promise<EczGradingSystem | null> {
    if (!cls?.gradingSystemId) return null;
    const gradingSystem = await this.prisma.gradingSystem.findUnique({
      where: { id: cls.gradingSystemId },
      select: { gradeScales: { select: { grade: true, points: true } } },
    });
    return detectEczGradingSystemFromScales(gradingSystem?.gradeScales);
  }

  async generateBulkReportCards(
    classId: string,
    termId: string,
    schoolId: string,
    examType?: string,
  ) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
      select: { studentId: true },
    });

    const reportCards = [];

    for (const enrollment of enrollments) {
      try {
        const data = await this.generateReportCardData(
          enrollment.studentId,
          termId,
          schoolId,
          examType,
        );
        reportCards.push(data);
      } catch (error) {
        this.logger.error(`Failed to generate report card for student ${enrollment.studentId}: ${error.message}`);
      }
    }

    this.logger.log(`Generated ${reportCards.length} report cards for class ${classId}, term ${termId}`);

    return reportCards;
  }

  async getRemarkTemplates(schoolId: string, type?: string) {
    return this.prisma.remark.findMany({
      where: {
        schoolId,
        isActive: true,
        ...(type ? { type: type as any } : {}),
      },
      include: {
        subject: { select: { id: true, name: true } },
      },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async createRemark(schoolId: string, data: {
    type: string;
    text: string;
    gradeRange?: string;
    subjectId?: string;
    sortOrder?: number;
  }) {
    return this.prisma.remark.create({
      data: {
        schoolId,
        type: data.type as any,
        text: data.text,
        gradeRange: data.gradeRange,
        subjectId: data.subjectId,
        sortOrder: data.sortOrder ?? 0,
      },
    });
  }

  async getReportCardStatus(classId: string, termId: string, schoolId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
      select: { studentId: true },
    });

    const termSummaries = await this.prisma.termSummary.findMany({
      where: {
        classId,
        termId,
        studentId: { in: enrollments.map(e => e.studentId) },
      },
    });

    const computedResults = await this.prisma.computedResult.findMany({
      where: {
        classId,
        termId,
        studentId: { in: enrollments.map(e => e.studentId) },
        student: { status: 'ACTIVE' },
      },
    });

    const totalStudents = enrollments.length;
    const studentsWithSummary = new Set(termSummaries.map(t => t.studentId)).size;
    const studentsWithResults = new Set(computedResults.map(c => c.studentId)).size;

    return {
      classId,
      termId,
      totalStudents,
      studentsWithResults,
      studentsWithSummary,
      completionRate: totalStudents > 0 ? (studentsWithSummary / totalStudents) * 100 : 0,
      readyForPublication: studentsWithSummary === totalStudents,
    };
  }

  private async applyCompositeTransform(
    breakdown: any[],
    studentId: string,
    termId: string,
    classId: string,
    schoolId: string,
  ) {
    const composites = await this.compositeSubjectService.getCompositeResultsForStudent(
      studentId, termId, classId, schoolId,
    );
    if (composites.length === 0) return breakdown;

    const componentSubjectIds = new Set<string>();
    for (const comp of composites) {
      for (const c of comp.components) {
        componentSubjectIds.add(c.subjectId);
      }
    }

    const filtered = breakdown.filter(s => !componentSubjectIds.has(s.subjectId));

    for (const comp of composites) {
      let points: number | null = comp.points ?? null;
      let finalRemark: string | null = comp.finalRemark ?? null;
      let gpa: number | null = null;

      if ((points == null || finalRemark == null) && comp.finalPercentage != null) {
        try {
          const gradeResult = await this.gradingEngine.computeGradeFull(
            comp.finalPercentage, classId, comp.composite.id, termId, schoolId,
          );
          if (points == null) points = gradeResult.points ?? null;
          if (finalRemark == null) finalRemark = gradeResult.remark ?? null;
          gpa = gradeResult.gpa ?? null;
        } catch {
          // fallback: use component grades if available
          const componentGrades = comp.components
            .filter((c: any) => c.grade != null)
            .map((c: any) => c.grade);
          if (componentGrades.length > 0 && finalRemark == null) {
            finalRemark = componentGrades[0];
          }
        }
      }

      filtered.push({
        subjectId: comp.composite.id,
        subjectName: comp.composite.name,
        subjectCode: comp.composite.code,
        totalRawScore: comp.finalPercentage,
        totalWeightedScore: null,
        score: comp.finalPercentage,
        finalPercentage: comp.finalPercentage,
        finalGrade: comp.finalGrade,
        finalRemark,
        points,
        gpa,
        classRank: null,
        subjectRank: null,
        assessments: [],
        isComposite: true,
        components: comp.components,
      });
    }

    return filtered;
  }

  /**
   * Compute subject-rank maps for composite subjects across the whole class.
   * Component results are read from the already-loaded class result set, so this
   * performs no extra per-student database queries and mirrors the tie-aware
   * ranking used for regular subjects. The map is keyed by composite subject ID.
   */
  private async computeCompositeRankMap(
    termId: string,
    classId: string,
    schoolId: string,
    classStudentIds: Set<string>,
    allStudentResults: { studentId: string; subjectId: string; finalPercentage: number }[],
  ): Promise<Map<string, Map<string, number>>> {
    const rankMap = new Map<string, Map<string, number>>();
    let candidates: any[];
    try {
      candidates = await this.compositeSubjectService.getCompositeCandidatesForClass(classId, termId, schoolId);
    } catch {
      return rankMap;
    }
    if (candidates.length === 0) return rankMap;

    const candidateComponents = candidates.filter((c) => (c.components?.length ?? 0) > 0);
    if (candidateComponents.length === 0) return rankMap;

    // Build component subject → composite mappings once (a component can belong
    // to multiple composites).
    const compositePerComponent = new Map<string, any[]>();
    for (const composite of candidateComponents) {
      for (const component of composite.components) {
        const list = compositePerComponent.get(component.subjectId) ?? [];
        list.push(composite);
        compositePerComponent.set(component.subjectId, list);
      }
    }

    // Per student: subjectId → finalPercentage from the class result set.
    const studentScores = new Map<string, Map<string, number>>();
    for (const sr of allStudentResults) {
      if (sr.finalPercentage == null || !classStudentIds.has(sr.studentId)) continue;
      let map = studentScores.get(sr.studentId);
      if (!map) { map = new Map(); studentScores.set(sr.studentId, map); }
      map.set(sr.subjectId, sr.finalPercentage);
    }

    const compositeScores = new Map<string, { studentId: string; percentage: number }[]>();
    for (const [studentId, subjectMap] of studentScores) {
      for (const composite of candidateComponents) {
        let totalWeighted = 0;
        let totalWeight = 0;
        for (const component of composite.components) {
          const pct = subjectMap.get(component.subjectId);
          if (pct == null) continue;
          totalWeighted += pct * (component.weight ?? 1);
          totalWeight += component.weight ?? 1;
        }
        if (totalWeight === 0) continue;
        const percentage = Math.round((totalWeighted / totalWeight) * 100) / 100;
        const rows = compositeScores.get(composite.id) ?? [];
        rows.push({ studentId, percentage });
        compositeScores.set(composite.id, rows);
      }
    }

    for (const [compositeId, rows] of compositeScores) {
      rows.sort((a, b) => b.percentage - a.percentage);
      const perStudent = new Map<string, number>();
      let lastRank = 0;
      let lastPct: number | null = null;
      for (let i = 0; i < rows.length; i++) {
        if (lastPct === null || Math.abs(rows[i].percentage - lastPct) > 0.001) {
          lastRank = i + 1;
          lastPct = rows[i].percentage;
        }
        perStudent.set(rows[i].studentId, lastRank);
      }
      rankMap.set(compositeId, perStudent);
    }

    return rankMap;
  }
  async getMidTermComparison(studentId: string, currentTermId: string, schoolId: string, examType?: string) {
    const selectedExamType = normalizeExamType(examType);
    const currentTerm = await this.prisma.term.findUnique({
      where: { id: currentTermId },
      include: { academicYear: true },
    });
    if (!currentTerm) return null;

    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: {
        enrollments: { where: { status: 'ACTIVE' }, include: { class: true } },
      },
    });
    if (!student) return null;

    const enrollment = student.enrollments[0];
    if (!enrollment) return null;

    // Find the previous term in the same academic year or the last term of the previous year
    const allTerms = await this.prisma.term.findMany({
      where: { academicYearId: currentTerm.academicYearId },
      orderBy: { startDate: 'asc' },
    });

    const currentIdx = allTerms.findIndex(t => t.id === currentTermId);
    if (currentIdx <= 0) return null; // No previous term

    const previousTerm = allTerms[currentIdx - 1];
    if (!previousTerm) return null;

    // Get previous term's term summary
    const prevSummary = await this.prisma.termSummary.findFirst({
      where: { studentId, termId: previousTerm.id },
    });
    if (!prevSummary) return null;

    // Get current term's term summary
    const currSummary = await this.prisma.termSummary.findFirst({
      where: { studentId, termId: currentTermId },
    });

    // Get subject-level comparison
    const prevResults = await this.prisma.computedResult.findMany({
      where: { studentId, termId: previousTerm.id, classId: enrollment.classId, examType: selectedExamType, status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] }, student: { status: 'ACTIVE' } },
      include: { subject: true },
    });

    const currResults = await this.prisma.computedResult.findMany({
      where: { studentId, termId: currentTermId, classId: enrollment.classId, examType: selectedExamType, status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] }, student: { status: 'ACTIVE' } },
      include: { subject: true },
    });

    const subjectComparisons = currResults.map(curr => {
      const prev = prevResults.find(p => p.subjectId === curr.subjectId);
      return {
        subjectName: curr.subject.name,
        previousPercentage: prev?.finalPercentage ?? prev?.totalRawScore ?? null,
        currentPercentage: curr.finalPercentage ?? curr.totalRawScore ?? null,
      };
    }).filter(sc => sc.previousPercentage !== null || sc.currentPercentage !== null);

    // Previous term attendance
    const prevAttendance = await this.prisma.attendance.findMany({
      where: {
        studentId,
        date: { gte: previousTerm.startDate, lte: previousTerm.endDate },
      },
    });
    const prevAttendanceRate = prevAttendance.length > 0
      ? (prevAttendance.filter(a => a.status === 'PRESENT' || a.status === 'LATE').length / prevAttendance.length) * 100
      : null;

    return {
      termName: previousTerm.name,
      overallPercentage: prevSummary.overallPercentage,
      overallGrade: prevSummary.overallGrade,
      classRank: prevSummary.classRank,
      classSize: prevSummary.classSize,
      attendanceRate: prevAttendanceRate ? parseFloat(prevAttendanceRate.toFixed(2)) : null,
      subjectComparisons,
    };
  }

  /**
   * Get class average comparison data for a student (student score vs class average per subject)
   */
  async getClassComparison(studentId: string, termId: string, classId: string, examType?: string) {
    const selectedExamType = normalizeExamType(examType);
    const studentResults = await this.prisma.computedResult.findMany({
      where: { studentId, termId, classId, examType: selectedExamType, status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] }, student: { status: 'ACTIVE' } },
      include: { subject: true },
    });

    const classResults = await this.prisma.computedResult.findMany({
      where: { termId, classId, examType: selectedExamType, status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] }, student: { status: 'ACTIVE' } },
      include: { subject: true },
    });

    // Legacy Result rows represent End-Term only.
    const allStudentIds = [...new Set(classResults.map(r => r.studentId))];
    const legacyResults = selectedExamType === 'END_TERM' && allStudentIds.length > 0
      ? await this.prisma.result.findMany({
          where: { termId, studentId: { in: allStudentIds }, student: { status: 'ACTIVE' } },
          select: { studentId: true, subjectId: true, score: true },
        })
      : [];
    const legacyScoreMap = new Map<string, number>();
    for (const lr of legacyResults) {
      if (lr.score != null) {
        legacyScoreMap.set(`${lr.studentId}_${lr.subjectId}`, lr.score);
      }
    }

    const getScore = (r: { studentId: string; subjectId: string; finalPercentage: number | null; totalRawScore?: number | null }) => {
      if (r.finalPercentage != null) return r.finalPercentage;
      if (r.totalRawScore != null) return r.totalRawScore;
      return legacyScoreMap.get(`${r.studentId}_${r.subjectId}`) ?? 0;
    };

    const comparison = studentResults.map(sr => {
      const subjectResults = classResults.filter(cr => cr.subjectId === sr.subjectId);
      const scores = subjectResults.map(r => getScore(r));
      const classAvg = scores.length > 0
        ? parseFloat((scores.reduce((sum, s) => sum + s, 0) / scores.length).toFixed(1))
        : 0;

      return {
        subjectName: sr.subject.name,
        studentScore: getScore(sr),
        classAverage: classAvg,
      };
    });

    return comparison;
  }

  /**
   * Get class-level statistics for charts
   */
  async getClassStatistics(termId: string, classId: string, schoolId?: string, examType?: string) {
    const selectedExamType = normalizeExamType(examType);
    const results = await this.prisma.computedResult.findMany({
      where: { termId, classId, examType: selectedExamType, status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] }, student: { status: 'ACTIVE' } },
    });

    if (results.length === 0) return null;

    const percentages = results.map(r => r.finalPercentage ?? r.totalRawScore ?? 0).filter(p => p > 0);
    const classAverage = percentages.length > 0
      ? parseFloat((percentages.reduce((a, b) => a + b, 0) / percentages.length).toFixed(1))
      : null;
    const highestScore = percentages.length > 0 ? Math.max(...percentages) : null;
    const lowestScore = percentages.length > 0 ? Math.min(...percentages) : null;

    // Resolve the class's grading system
    let gradingSystem: any = null;
    if (classId) {
      const cls = await this.prisma.class.findUnique({ where: { id: classId }, select: { gradingSystemId: true } });
      if (cls?.gradingSystemId) {
        gradingSystem = await this.prisma.gradingSystem.findUnique({ where: { id: cls.gradingSystemId }, include: { gradeScales: true } });
      }
    }
    if (!gradingSystem && schoolId) {
      gradingSystem = await this.prisma.gradingSystem.findFirst({
        where: { schoolId, isDefault: true },
        include: { gradeScales: true },
      });
    }
    if (!gradingSystem && schoolId) {
      gradingSystem = await this.prisma.gradingSystem.findFirst({
        where: { schoolId },
        include: { gradeScales: true },
      });
    }

    const scales = gradingSystem?.gradeScales ?? [];

    // Grade distribution for pie chart — use the actual grading system scales
    const gradeColors: Record<string, string> = {
      'A+': '#10b981', 'A': '#10b981', 'A-': '#22c55e',
      'B+': '#3b82f6', 'B': '#3b82f6', 'B-': '#60a5fa',
      'C+': '#f59e0b', 'C': '#f59e0b', 'C-': '#fbbf24',
      'D': '#f97316', 'D+': '#f97316',
      'E': '#ef4444', 'F': '#ef4444',
      'Distinction': '#10b981', 'Merit': '#3b82f6', 'Credit': '#f59e0b',
      'Pass': '#f97316', 'Fail': '#ef4444',
    };

    const grades: Record<string, { count: number; color: string }> = {};

    for (const r of results) {
      if (r.finalGrade) {
        const g = r.finalGrade;
        if (!grades[g]) grades[g] = { count: 0, color: gradeColors[g] || '#6b7280' };
        grades[g].count++;
      }
    }

    const totalGraded = Object.values(grades).reduce((sum, g) => sum + g.count, 0);
    let angleAccum = 0;
    const gradeDistribution = Object.entries(grades).map(([grade, data]) => {
      const pct = totalGraded > 0 ? Math.round((data.count / totalGraded) * 100) : 0;
      const startAngle = angleAccum;
      const sweepAngle = (data.count / Math.max(totalGraded, 1)) * 360;
      angleAccum += sweepAngle;
      return { grade, count: data.count, color: data.color, percentage: pct, startAngle: Math.round(startAngle), endAngle: Math.round(angleAccum) };
    });

    // Histogram: use grading system grade scales as buckets so bars align with graded results
    let buckets: { label: string; min: number; max: number; count: number; color: string; grade: string }[] = [];

    if (scales.length > 0) {
      // Sort scales descending by minScore so highest grade is first
      const sorted = [...scales].sort((a, b) => (b.minScore ?? 0) - (a.minScore ?? 0));
      buckets = sorted.map(s => ({
        label: s.maxScore != null ? `${s.grade} (${s.minScore ?? 0}-${s.maxScore})` : s.grade,
        min: s.minScore ?? 0,
        max: s.maxScore ?? 100,
        count: 0,
        color: gradeColors[s.grade] || s.color || '#6b7280',
        grade: s.grade,
      }));
    } else {
      // Fallback: standard ECZ secondary grading buckets
      buckets = [
        { label: 'A (80-100)', min: 80, max: 100, count: 0, color: '#10b981', grade: 'A' },
        { label: 'B (70-79)', min: 70, max: 79, count: 0, color: '#3b82f6', grade: 'B' },
        { label: 'C (60-69)', min: 60, max: 69, count: 0, color: '#f59e0b', grade: 'C' },
        { label: 'D (50-59)', min: 50, max: 59, count: 0, color: '#f97316', grade: 'D' },
        { label: 'E (40-49)', min: 40, max: 49, count: 0, color: '#fb923c', grade: 'E' },
        { label: 'F (0-39)', min: 0, max: 39, count: 0, color: '#ef4444', grade: 'F' },
      ];
    }

    for (const p of percentages) {
      const bucket = buckets.find(b => p >= b.min && p <= b.max);
      if (bucket) bucket.count++;
    }

    const maxCount = Math.max(...buckets.map(b => b.count), 1);
    const histogramData = buckets.map(b => ({
      label: b.label,
      grade: b.grade,
      count: b.count,
      color: b.color,
      barHeight: Math.max(2, Math.round((b.count / maxCount) * 55)),
    }));

    return {
      classAverage,
      highestScore,
      lowestScore,
      totalStudents: new Set(results.map(r => r.studentId)).size,
      totalResults: results.length,
      gradeDistribution,
      histogramData,
    };
  }

  /**
   * Get grading legend for the school
   */
  async getGradingLegend(schoolId: string, classId?: string) {
    let gradingSystem: any = null;

    if (classId) {
      const cls = await this.prisma.class.findUnique({ where: { id: classId }, select: { gradingSystemId: true } });
      if (cls?.gradingSystemId) {
        gradingSystem = await this.prisma.gradingSystem.findUnique({ where: { id: cls.gradingSystemId }, include: { gradeScales: true } });
      }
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

    if (!gradingSystem?.gradeScales?.length) {
      // Fallback: ECZ secondary grading
      return [
        { grade: 'A', range: '80-100', label: 'Distinction', color: '#10b981' },
        { grade: 'B', range: '70-79', label: 'Merit', color: '#3b82f6' },
        { grade: 'C', range: '60-69', label: 'Credit', color: '#f59e0b' },
        { grade: 'D', range: '50-59', label: 'Pass', color: '#f97316' },
        { grade: 'E', range: '40-49', label: 'Marginal Pass', color: '#fb923c' },
        { grade: 'F', range: '0-39', label: 'Fail', color: '#ef4444' },
      ];
    }

    const gradeColors: Record<string, string> = {
      'A+': '#10b981', 'A': '#10b981', 'A-': '#22c55e',
      'B+': '#3b82f6', 'B': '#3b82f6', 'B-': '#60a5fa',
      'C+': '#f59e0b', 'C': '#f59e0b', 'C-': '#fbbf24',
      'D': '#f97316', 'D+': '#f97316',
      'E': '#ef4444', 'F': '#ef4444',
    };

    return gradingSystem.gradeScales
      .sort((a: any, b: any) => (b.minScore ?? 0) - (a.minScore ?? 0))
      .map((scale: any) => ({
        grade: scale.grade,
        range: `${scale.minScore ?? 0}-${scale.maxScore ?? 100}`,
        label: scale.label || scale.grade,
        color: gradeColors[scale.grade] || '#6b7280',
      }));
  }
}
