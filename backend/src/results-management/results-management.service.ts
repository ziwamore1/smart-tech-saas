import { Injectable, NotFoundException, BadRequestException, Logger, Inject, Optional, forwardRef } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { mapBounded } from '../common/utils/concurrency.util';
import { GradingEngineService } from '../grading-engine/grading-engine.service';
import { RankingService } from '../ranking-service/ranking.service';
import { ResultAnalyticsService } from '../result-analytics/result-analytics.service';
import { ReportCardEngineService } from '../report-card-engine/report-card-engine.service';
import { AssessmentEngineService } from '../assessment-engine/assessment-engine.service';
import { ResultsSmsService } from '../results-sms/results-sms.service';
import { SchoolEventsGateway } from '../common/school-events.gateway';
import { PushNotificationService } from '../push-notification/push-notification.service';
import { CompositeSubjectService } from '../composite-subject/composite-subject.service';
import { Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { normalizeExamType } from '../common/utils/exam-type.util';

type AnalysisBand = {
  labels: string[];
  points: number[];
  description: string;
};

function normaliseGrade(value: string | null | undefined): string {
  return String(value || '').trim().toUpperCase();
}

function analysisBands(systemName: string): { quality: AnalysisBand; quantity: AnalysisBand } {
  const name = systemName.toLowerCase();
  if (name.includes('grade 7')) {
    return {
      quality: { labels: ['ONE', 'TWO', 'THREE'], points: [1, 2, 3], description: 'Grades One to Three' },
      quantity: { labels: ['ONE', 'TWO', 'THREE', 'FOUR'], points: [1, 2, 3, 4], description: 'Grades One to Four' },
    };
  }
  if (name.includes('secondary')) {
    return {
      quality: { labels: ['1', '2', '3', '4', '5', '6'], points: [1, 2, 3, 4, 5, 6], description: 'Grades/Points 1 to 6' },
      quantity: { labels: ['1', '2', '3', '4', '5', '6', '7', '8'], points: [1, 2, 3, 4, 5, 6, 7, 8], description: 'Grades/Points 1 to 8' },
    };
  }
  if (name.includes('forms')) {
    return {
      quality: { labels: ['1', '2', '3'], points: [1, 2, 3], description: 'Grades/Points 1 to 3' },
      quantity: { labels: ['1', '2', '3', '4'], points: [1, 2, 3, 4], description: 'Grades/Points 1 to 4' },
    };
  }
  if (name.includes('university')) {
    return {
      quality: { labels: ['A+', 'A', 'B+', 'B'], points: [4.5, 4, 3.5, 3], description: 'A+ to B (CGPA quality band)' },
      quantity: { labels: ['A+', 'A', 'B+', 'B', 'C+', 'C'], points: [4.5, 4, 3.5, 3, 2.5, 2], description: 'A+ to C (CGPA quantity band)' },
    };
  }
  if (name.includes('college')) {
    return {
      quality: { labels: ['A', 'B'], points: [4, 3], description: 'Grades A to B' },
      quantity: { labels: ['A', 'B', 'C'], points: [4, 3, 2], description: 'Grades A to C' },
    };
  }
  return {
    quality: { labels: ['A', 'B', 'C', 'D'], points: [5, 4, 3, 2], description: 'Grades/Points A=5 to D=2' },
    quantity: { labels: ['A', 'B', 'C', 'D', 'E'], points: [5, 4, 3, 2, 1], description: 'Grades/Points A=5 to E=1' },
  };
}

function bandIncludes(band: AnalysisBand, grade: string | null, points: number | null): boolean {
  const gradeMatch = grade ? band.labels.includes(normaliseGrade(grade)) : false;
  const pointMatch = points != null && band.points.some(point => Math.abs(point - points) < 0.01);
  return gradeMatch || pointMatch;
}

function percentageScale(percentage: number | null, scales: any[]): any | null {
  if (percentage == null) return null;
  return scales.find(scale => percentage >= scale.minScore && percentage <= scale.maxScore) || null;
}

@Injectable()
export class ResultsManagementService {
  private readonly logger = new Logger(ResultsManagementService.name);

  constructor(
    private prisma: PrismaService,
    private gradingEngine: GradingEngineService,
    private rankingService: RankingService,
    private resultAnalytics: ResultAnalyticsService,
    private reportCardEngine: ReportCardEngineService,
    private assessmentEngine: AssessmentEngineService,
    private compositeSubjectService: CompositeSubjectService,
    @Optional() @Inject(forwardRef(() => ResultsSmsService))
    private resultsSmsService?: ResultsSmsService,
    private schoolEvents?: SchoolEventsGateway,
    private pushNotification?: PushNotificationService,
  ) {}

  /**
   * Result subjects are the class's offered subjects plus any subjects
   * explicitly assigned to students in that class (special/cross-class
   * optional subjects). Keeping this in one place ensures entry sheets,
   * verification, ranks, mark schedules, and reports agree.
   */
  private async getResultSubjectOptions(
    classId: string,
    schoolId?: string,
    academicYearId?: string | null,
  ): Promise<Array<{ subjectId: string; subject: { id: string; name: string; code: string | null }; isSpecial: boolean; isCompulsory: boolean }>> {
    const yearWhere = academicYearId
      ? { OR: [{ academicYearKey: academicYearId }, { academicYearId }] }
      : {};
    const [classSubjects, studentAssignments] = await Promise.all([
      this.prisma.classSubject.findMany({
        where: { classId },
        include: { subject: { select: { id: true, name: true, code: true } } },
        orderBy: { subject: { name: 'asc' } },
      }),
      this.prisma.studentSubject.findMany({
        where: {
          classId,
          isActive: true,
          ...(schoolId ? { schoolId } : {}),
          ...yearWhere,
        },
        select: { subjectId: true },
        distinct: ['subjectId'],
      }),
    ]);

    const options = new Map<string, { subjectId: string; subject: { id: string; name: string; code: string | null }; isSpecial: boolean; isCompulsory: boolean }>();
    for (const cs of classSubjects) {
      if (!cs.subject) continue;
      options.set(cs.subjectId, { subjectId: cs.subjectId, subject: cs.subject, isSpecial: false, isCompulsory: cs.isCore === true });
    }
    const assignedIds = new Set(studentAssignments.map(({ subjectId }) => subjectId));
    const specialIds = Array.from(assignedIds).filter((id) => !options.has(id));
    if (specialIds.length > 0) {
      const specialSubjects = await this.prisma.subject.findMany({
        where: { id: { in: specialIds }, ...(schoolId ? { schoolId } : {}) },
        select: { id: true, name: true, code: true },
      });
      for (const subject of specialSubjects) {
        options.set(subject.id, { subjectId: subject.id, subject, isSpecial: true, isCompulsory: false });
      }
    }
    return Array.from(options.values()).sort((a, b) =>
      (a.subject.name || '').localeCompare(b.subject.name || ''),
    );
  }

  async getExamTypes() {
    return this.prisma.examTypeDefinition.findMany({
      orderBy: [{ isSystem: 'desc' }, { label: 'asc' }],
      select: { value: true, label: true, isSystem: true },
    });
  }

  async createExamType(value: string, label?: string) {
    const cleanedLabel = String(label || value || '').trim();
    const cleanedValue = String(value || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    if (!cleanedValue || !cleanedLabel) {
      throw new BadRequestException('Exam type name is required');
    }

    return this.prisma.examTypeDefinition.upsert({
      where: { value: cleanedValue },
      create: { value: cleanedValue, label: cleanedLabel, isSystem: false },
      update: { label: cleanedLabel },
      select: { value: true, label: true, isSystem: true },
    });
  }

  async recalculateSheetCounts(sheetId: string): Promise<{ totalStudents: number; enteredCount: number }> {
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id: sheetId },
      select: { classId: true, termId: true, schoolId: true, academicYearId: true, examType: true, id: true },
    });
    if (!sheet) return { totalStudents: 0, enteredCount: 0 };

    const term = await this.prisma.term.findUnique({ where: { id: sheet.termId }, select: { academicYearId: true } });
    const ayId = term?.academicYearId || sheet.academicYearId;
    if (!ayId) return { totalStudents: 0, enteredCount: 0 };

    const [totalStudents, enteredResults] = await Promise.all([
      this.prisma.enrollment.count({
        where: { classId: sheet.classId, academicYearId: ayId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
      }),
      this.prisma.computedResult.groupBy({
        by: ['studentId'],
        where: {
          schoolId: sheet.schoolId,
          classId: sheet.classId,
          termId: sheet.termId,
          examType: sheet.examType,
          OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }],
          student: { status: 'ACTIVE' },
        },
      }),
    ]);
    const enteredCount = enteredResults.length;

    await this.prisma.resultSheet.update({
      where: { id: sheetId },
      data: { totalStudents, enteredCount },
    });

    return { totalStudents, enteredCount };
  }

  private computingKeys = new Set<string>();

  private ensureComputedResults(classId: string, termId: string, schoolId: string, examType = 'END_TERM'): void {
    const key = `${classId}:${termId}:${schoolId}:${examType}`;
    if (this.computingKeys.has(key)) return;
    this.computingKeys.add(key);

    const activeWhere: Prisma.ComputedResultWhereInput = { classId, termId, schoolId, examType, status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] }, student: { status: 'ACTIVE' } };

    Promise.all([
      this.prisma.computedResult.count({ where: activeWhere }),
      this.prisma.computedResult.findFirst({
        where: { ...activeWhere, finalPercentage: null, totalRawScore: null, isAbsent: false },
        select: { id: true },
      }),
    ]).then(([count, missingScoreRow]) => {
      if (count > 0 && !missingScoreRow) { this.computingKeys.delete(key); return; }
      return this.getResultSubjectOptions(classId, schoolId);
    }).then(subjectOptions => {
      if (!subjectOptions || subjectOptions.length === 0) { this.computingKeys.delete(key); return; }
      this.logger.log(`Auto-computing results for class ${classId}, term ${termId} (${subjectOptions.length} subjects)`);
      return Promise.allSettled(
        subjectOptions.map(option =>
          this.gradingEngine.computeAllClassResults(classId, option.subjectId, termId, schoolId, examType, false)
            .catch(err => this.logger.warn(`Auto-compute failed for subject ${option.subjectId}: ${err.message}`))
        ),
      );
    }).then(() => {
      this.computingKeys.delete(key);
      this.logger.log(`Auto-compute complete for class ${classId}, term ${termId}`);
    }).catch(err => {
      this.computingKeys.delete(key);
      this.logger.warn(`Auto-compute failed: ${err.message}`);
    });
  }

  async getResultSheets(
    schoolId: string,
    filters: { status?: string; classId?: string; termId?: string; academicYearId?: string; examType?: string },
  ) {
    const targetTermId = filters.termId;
    const examType = normalizeExamType(filters.examType);

    // An unfiltered request means "all exam types". Do not manufacture an
    // empty END_TERM sheet in that case, or it can hide an existing Mid-Term
    // sheet when the client takes the first returned sheet.
    if (!filters.classId && filters.examType) {
      const currentYear = await this.prisma.academicYear.findFirst({
        where: { schoolId, isCurrent: true },
      });

      if (currentYear) {
        let termId = targetTermId;
        if (!termId) {
          const currentTerm = await this.prisma.term.findFirst({
            where: { academicYearId: currentYear.id, isCurrent: true },
          });
          if (currentTerm) termId = currentTerm.id;
        }

        if (termId) {
          const existingSheets = await this.prisma.resultSheet.findMany({
            where: { schoolId, termId, examType },
            select: { classId: true },
          });
          const existingClassIds = new Set(existingSheets.map((s) => s.classId));

          const activeClasses = await this.prisma.class.findMany({
            where: { schoolId },
            select: { id: true },
          });

          for (const cls of activeClasses) {
            if (!existingClassIds.has(cls.id)) {
              const totalStudents = await this.prisma.enrollment.count({
                where: { classId: cls.id, academicYearId: currentYear.id, status: 'ACTIVE', student: { status: 'ACTIVE' } },
              });
              const enteredStudents = await this.prisma.computedResult.groupBy({
                by: ['studentId'],
                where: { schoolId, classId: cls.id, termId, examType, OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }], student: { status: 'ACTIVE' } },
              });
              await this.prisma.resultSheet.create({
                data: {
                  schoolId,
                  classId: cls.id,
                  termId,
                  academicYearId: currentYear.id,
                  examType,
                  createdBy: 'SYSTEM',
                  totalStudents,
                  enteredCount: enteredStudents.length,
                },
              });
            }
          }
        }
      }
    }

    const where: any = { schoolId };
    if (filters.status) where.status = filters.status;
    if (filters.classId) where.classId = filters.classId;
    if (filters.termId) where.termId = filters.termId;
    if (filters.academicYearId) where.term = { academicYearId: filters.academicYearId };
    if (filters.examType) where.examType = normalizeExamType(filters.examType);

    let sheets = await this.prisma.resultSheet.findMany({
      where,
      include: {
        class: { select: { id: true, name: true, classTeacher: { select: { firstName: true, lastName: true } } } },
        term: { select: { id: true, name: true, academicYear: { select: { id: true, name: true } } } },
        school: { select: { id: true, name: true, address: true, phone: true, email: true } },
      },
      orderBy: [{ term: { startDate: 'desc' } }, { class: { name: 'asc' } }],
    });

    // Recalculate live counts for each sheet to fix stale 0s
    for (const sheet of sheets) {
      const termRecord = sheet.term as any;
      const ayId = termRecord?.academicYear?.id || sheet.academicYearId;
      if (!ayId) continue;

      const activeEnrollments = await this.prisma.enrollment.findMany({
        where: { classId: sheet.classId, academicYearId: ayId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
        select: { studentId: true },
      });
      const liveTotal = activeEnrollments.length;
      const liveEntered = await this.prisma.computedResult.groupBy({
        by: ['studentId'],
        where: { schoolId, classId: sheet.classId, termId: sheet.termId, examType: normalizeExamType(sheet.examType), OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }], student: { status: 'ACTIVE' } },
      });
      const liveEnteredCount = liveEntered.length;

      if ((sheet as any).totalStudents !== liveTotal || (sheet as any).enteredCount !== liveEnteredCount) {
        await this.prisma.resultSheet.update({
          where: { id: sheet.id },
          data: { totalStudents: liveTotal, enteredCount: liveEnteredCount },
        });
        (sheet as any).totalStudents = liveTotal;
        (sheet as any).enteredCount = liveEnteredCount;
      }
    }

    // Auto-create sheet if none exists for the requested class+term
    if (sheets.length === 0 && filters.classId && targetTermId && filters.examType) {
      const term = await this.prisma.term.findUnique({
        where: { id: targetTermId },
        include: { academicYear: { select: { id: true } } },
      });
      if (term && term.academicYear && (!filters.academicYearId || term.academicYear.id === filters.academicYearId)) {
        const totalStudents = await this.prisma.enrollment.count({
          where: { classId: filters.classId, academicYearId: term.academicYear.id, status: 'ACTIVE', student: { status: 'ACTIVE' } },
        });
        const enteredStudents = await this.prisma.computedResult.groupBy({
          by: ['studentId'],
          where: { schoolId, classId: filters.classId, termId: targetTermId, examType, OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }], student: { status: 'ACTIVE' } },
        });
        const newSheet = await this.prisma.resultSheet.create({
          data: {
            schoolId,
            classId: filters.classId,
            termId: targetTermId,
            academicYearId: term.academicYear.id,
            examType,
            createdBy: 'SYSTEM',
            totalStudents,
            enteredCount: enteredStudents.length,
          },
          include: {
            class: { select: { id: true, name: true, classTeacher: { select: { firstName: true, lastName: true } } } },
            term: { select: { id: true, name: true, academicYear: { select: { name: true } } } },
            school: { select: { id: true, name: true, address: true, phone: true, email: true } },
          },
        });
        sheets = [newSheet];
      }
    }

    return sheets;
  }

  async getResultSheet(id: string) {
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id },
      include: {
        class: {
          include: {
            levelType: { select: { id: true, name: true } },
            classTeacher: { select: { id: true, firstName: true, lastName: true } },
          },
        },
        term: { include: { academicYear: { select: { id: true, name: true } } } },
      },
    });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    const counts = await this.recalculateSheetCounts(sheet.id);

    const auditLogs = await this.prisma.resultAuditLog.findMany({
      where: { entityType: 'RESULT_SHEET', entityId: id },
      orderBy: { createdAt: 'asc' },
    });

    return { ...sheet, totalStudents: counts.totalStudents, enteredCount: counts.enteredCount, statusTimeline: auditLogs };
  }

  async getSheetStudents(sheetId: string) {
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id: sheetId },
      select: { classId: true, termId: true, schoolId: true, academicYearId: true, examType: true },
    });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    // Older sheets may not have retained academicYearId. Resolve it from the
    // term before querying enrollments so the sheet does not appear empty.
    const term = await this.prisma.term.findUnique({
      where: { id: sheet.termId },
      select: { academicYearId: true },
    });
    // The term is authoritative. Some imported sheets carry an outdated
    // academicYearId even though their term belongs to the current year.
    const academicYearId = term?.academicYearId || sheet.academicYearId;
    const enrollmentWhere: any = {
      classId: sheet.classId,
      status: 'ACTIVE',
      student: { status: 'ACTIVE' },
    };
    if (academicYearId) {
      enrollmentWhere.academicYearId = academicYearId;
    } else {
      enrollmentWhere.academicYear = { terms: { some: { id: sheet.termId } } };
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: enrollmentWhere,
      select: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            gender: true,
          },
        },
      },
      orderBy: [
        { student: { lastName: 'asc' } },
        { student: { firstName: 'asc' } },
        { student: { id: 'asc' } },
      ],
    });

    let students = enrollments.map((e) => e.student);

    // Fallback for legacy/migrated data: use the students referenced by the
    // sheet's computed rows before consulting the legacy Result table. This is
    // essential for Mid-Term, which is stored only in ComputedResult.
    if (students.length === 0) {
      const computedStudentIds = await this.prisma.computedResult.findMany({
        where: {
          classId: sheet.classId,
          termId: sheet.termId,
          schoolId: sheet.schoolId,
          examType: sheet.examType,
          student: { status: 'ACTIVE' },
        },
        select: { studentId: true },
        distinct: ['studentId'],
      });
      const ids = computedStudentIds.map((row) => row.studentId);
      if (ids.length > 0) {
        students = await this.prisma.student.findMany({
          where: { id: { in: ids }, status: 'ACTIVE' },
          select: { id: true, firstName: true, lastName: true, admissionNumber: true, gender: true },
          orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
        });
      }
    }

    // Final legacy fallback: End-Term scores historically lived in Result and
    // may predate their ComputedResult mirror.
    if (students.length === 0 && sheet.examType === 'END_TERM') {
      const resultsWithStudents = await this.prisma.result.findMany({
        where: { termId: sheet.termId, schoolId: sheet.schoolId, student: { status: 'ACTIVE' } },
        select: { student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, gender: true } } },
        distinct: ['studentId'],
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }, { student: { id: 'asc' } }],
      });
      students = resultsWithStudents.map((r) => r.student).filter(Boolean);
    }

    const resultSubjectOptions = await this.getResultSubjectOptions(
      sheet.classId,
      sheet.schoolId,
      academicYearId,
    );
    const specialSubjectIds = new Set(
      resultSubjectOptions.filter((option) => option.isSpecial).map((option) => option.subjectId),
    );
    const explicitAssignments = students.length > 0
      ? await this.prisma.studentSubject.findMany({
          where: {
            classId: sheet.classId,
            schoolId: sheet.schoolId,
            isActive: true,
            studentId: { in: students.map((student) => student.id) },
            ...(academicYearId ? { OR: [{ academicYearKey: academicYearId }, { academicYearId }] } : {}),
          },
          select: { studentId: true, subjectId: true },
          distinct: ['studentId', 'subjectId'],
        })
      : [];
    const assignedSubjectsByStudent = new Map<string, string[]>();
    const specialSubjectsByStudent = new Map<string, string[]>();
    for (const assignment of explicitAssignments) {
      if (!assignedSubjectsByStudent.has(assignment.studentId)) {
        assignedSubjectsByStudent.set(assignment.studentId, []);
      }
      assignedSubjectsByStudent.get(assignment.studentId)!.push(assignment.subjectId);
      if (specialSubjectIds.has(assignment.subjectId)) {
        if (!specialSubjectsByStudent.has(assignment.studentId)) {
          specialSubjectsByStudent.set(assignment.studentId, []);
        }
        specialSubjectsByStudent.get(assignment.studentId)!.push(assignment.subjectId);
      }
    }

    let computedResults: any[] = await this.prisma.computedResult.findMany({
      where: {
        studentId: { in: students.map((s) => s.id) },
        termId: sheet.termId,
        classId: sheet.classId,
        examType: sheet.examType,
        student: { status: 'ACTIVE' },
      },
      include: {
        subject: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ studentId: 'asc' }, { subject: { name: 'asc' } }],
    });

    if (students.length > 0) {
      const foundKeys = new Set(computedResults.map((r) => `${r.studentId}:${r.subjectId}`));
      const shouldFetchFallback = computedResults.length === 0 || computedResults.some((r) => r.classId !== sheet.classId) || foundKeys.size === 0;
      // Always merge missing student/subject rows from classId-less records.
      // This covers legacy rows saved under a mismatched classId.
      const fallback = await this.prisma.computedResult.findMany({
        where: {
          studentId: { in: students.map((s) => s.id) },
          termId: sheet.termId,
          examType: sheet.examType,
          student: { status: 'ACTIVE' },
        },
        include: {
          subject: { select: { id: true, name: true, code: true } },
        },
        orderBy: [{ studentId: 'asc' }, { subject: { name: 'asc' } }],
      });
      for (const row of fallback) {
        const key = `${row.studentId}:${row.subjectId}`;
        if (!foundKeys.has(key)) {
          computedResults.push(row);
          foundKeys.add(key);
        }
      }
      if (shouldFetchFallback && computedResults.length === 0) {
        // no-op; fallback already attempted
      }
    }

    // Keep old End-Term data visible if its computed mirror was never created.
    // Do not use this fallback for Mid-Term because legacy Result has no exam
    // type and could incorrectly leak End-Term scores into that sheet.
    if (sheet.examType === 'END_TERM' && students.length > 0) {
      const studentIds = students.map((s) => s.id);
      const [legacyResults, midTermRows, genuineEndTermRows] = await Promise.all([
        this.prisma.result.findMany({
          where: { studentId: { in: studentIds }, termId: sheet.termId, schoolId: sheet.schoolId },
          include: { subject: { select: { id: true, name: true, code: true } } },
        }),
        this.prisma.computedResult.findMany({
          where: {
            classId: sheet.classId,
            termId: sheet.termId,
            studentId: { in: studentIds },
            examType: 'MID_TERM',
            isAbsent: false,
            OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }],
          },
          select: { studentId: true, subjectId: true, finalPercentage: true, totalRawScore: true },
        }),
        this.prisma.studentAssessmentResult.findMany({
          where: {
            classId: sheet.classId,
            termId: sheet.termId,
            studentId: { in: studentIds },
            assessmentDef: { examType: 'END_TERM' },
            OR: [{ rawScore: { not: null } }, { isAbsent: true }],
          },
          select: { studentId: true, subjectId: true },
        }),
      ]);
      // Only rows with an actual value may block the legacy fallback. An empty
      // placeholder row must not hide a saved legacy End-of-Term score.
      const existingKeys = new Set(
        computedResults
          .filter((r) => r.finalPercentage != null || r.totalRawScore != null || r.isAbsent)
          .map((r) => `${r.studentId}:${r.subjectId}`),
      );
      const genuineEndTermKeys = new Set(genuineEndTermRows.map((r) => `${r.studentId}:${r.subjectId}`));
      const midTermValueKeys = new Set(midTermRows.map((r) =>
        `${r.studentId}:${r.subjectId}:${r.finalPercentage ?? r.totalRawScore}`,
      ));
      computedResults.push(...legacyResults
        .filter((r) => {
          const key = `${r.studentId}:${r.subjectId}`;
          // Absence is a status rather than an exam-specific score. A mid-term
          // absence must not hide an end-term absence with the same code, and
          // the absence does not need a component row to be genuine.
          if (/ABSENT/i.test(r.remark || '')) return !existingKeys.has(key);
          return !existingKeys.has(key)
            && !genuineEndTermKeys.has(key)
            && !midTermValueKeys.has(`${key}:${r.score}`);
        })
        .map((r) => {
          const legacyAbsent = /ABSENT/i.test(r.remark || '');
          const absentCode = String(r.remark?.match(/\(([XA])\)/i)?.[1] || 'X').toUpperCase();
          return {
            id: r.id,
            studentId: r.studentId,
            subjectId: r.subjectId,
            termId: r.termId,
            examType: 'END_TERM',
            totalRawScore: legacyAbsent ? 0 : r.score,
            finalPercentage: legacyAbsent ? null : r.score,
            finalGrade: r.grade,
            finalRemark: r.remark,
            totalWeightedScore: legacyAbsent ? null : r.score,
            points: null,
            isAbsent: legacyAbsent,
            metadata: legacyAbsent ? { absentCode: absentCode === 'A' ? 'A' : 'X' } : {},
            subject: r.subject,
          };
        }));
    }

    // Clean up phantom ComputedResult records that have null finalPercentage
    // and no raw scores. These were created by earlier syncComputedResult runs
    // that found no component data but still upserted a PENDING record.
    // Absent records are legitimate — they carry the ABSENT flag instead of a score.
    const phantomIds = computedResults
      .filter(cr => cr.finalPercentage == null && cr.totalRawScore == null && !cr.isAbsent)
      .map(cr => cr.id);
    if (phantomIds.length > 0) {
      this.prisma.computedResult.deleteMany({ where: { id: { in: phantomIds } } }).catch(() => {});
    }

    return {
      students: students.map((student) => {
        const allCrResults = computedResults
          .filter((r) => r.studentId === student.id && (r.finalPercentage != null || r.totalRawScore != null || r.isAbsent))
          .map((cr) => {
            const metadataAbsentCode = (cr.metadata as any)?.absentCode;
            const absentCode = String(metadataAbsentCode || cr.finalRemark?.match(/\(([XA])\)/i)?.[1] || 'X').toUpperCase();
            return {
              ...cr,
              score: cr.isAbsent ? null : (cr.finalPercentage ?? cr.totalRawScore ?? null),
              grade: cr.finalGrade ?? null,
              remark: cr.finalRemark ?? null,
              absentCode: cr.isAbsent ? (absentCode === 'A' ? 'A' : 'X') : null,
            };
          });
        const assignedSubjectIds = assignedSubjectsByStudent.get(student.id) || [];
        const crResults = explicitAssignments.length > 0
          ? allCrResults.filter((result) => assignedSubjectIds.includes(result.subjectId))
          : allCrResults;
        return {
          ...student,
          results: crResults,
          assignedSubjectIds: assignedSubjectsByStudent.get(student.id) || [],
          hasExplicitSubjectAssignment: assignedSubjectsByStudent.has(student.id),
          hasClassExplicitSubjectAssignments: explicitAssignments.length > 0,
          specialSubjectIds: specialSubjectsByStudent.get(student.id) || [],
        };

      }),
    };
  }

  async getSheetSubjects(sheetId: string) {
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id: sheetId },
      select: { classId: true, termId: true, schoolId: true, examType: true },
    });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    const term = await this.prisma.term.findUnique({
      where: { id: sheet.termId },
      select: { academicYearId: true },
    });
    const academicYearId = term?.academicYearId;
    const subjectOptions = await this.getResultSubjectOptions(sheet.classId, sheet.schoolId, academicYearId);
    const assignedRows = await this.prisma.studentSubject.findMany({
      where: {
        classId: sheet.classId,
        schoolId: sheet.schoolId,
        isActive: true,
        ...(academicYearId ? { OR: [{ academicYearKey: academicYearId }, { academicYearId }] } : {}),
      },
      select: { subjectId: true, studentId: true },
      distinct: ['subjectId', 'studentId'],
    });
    const assignedStudentsBySubject = new Map<string, Set<string>>();
    for (const assignment of assignedRows) {
      if (!assignedStudentsBySubject.has(assignment.subjectId)) {
        assignedStudentsBySubject.set(assignment.subjectId, new Set());
      }
      assignedStudentsBySubject.get(assignment.subjectId)!.add(assignment.studentId);
    }
    const hasExplicitAssignments = assignedRows.length > 0;

    const enrolledCount = await this.prisma.enrollment.count({
      where: { classId: sheet.classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
    });

    const subjectsWithStatus = await Promise.all(
      subjectOptions.map(async (cs) => {
        const configs = await this.prisma.termAssessmentConfiguration.findMany({
          where: {
            classId: sheet.classId,
            subjectId: cs.subjectId,
            termId: sheet.termId,
          },
        });

        const expectedStudentIds = cs.isCompulsory || !hasExplicitAssignments
          ? null
          : Array.from(assignedStudentsBySubject.get(cs.subjectId) ?? []);

        if (configs.length === 0) {
          return {
            ...cs.subject,
            isSpecial: cs.isSpecial,
            isCompulsory: cs.isCompulsory,
            entryStatus: 'NOT_CONFIGURED',
            entryProgress: 0,
          };
        }

        const enteredScores = await this.prisma.studentAssessmentResult.count({
          where: {
            classId: sheet.classId,
            subjectId: cs.subjectId,
            termId: sheet.termId,
            rawScore: { not: null },
            student: { status: 'ACTIVE' },
            ...(expectedStudentIds ? { studentId: { in: expectedStudentIds } } : {}),
          },
        });

        const expectedStudents = expectedStudentIds ? expectedStudentIds.length : enrolledCount;
        const totalExpected = expectedStudents * configs.length;
        const entryProgress = totalExpected > 0
          ? Math.round((enteredScores / totalExpected) * 100)
          : (expectedStudentIds ? 100 : 0);

        let entryStatus = 'NOT_STARTED';
        if (totalExpected > 0 && entryProgress >= 100) {
          entryStatus = 'COMPLETE';
        } else if (totalExpected === 0 && expectedStudentIds) {
          entryStatus = 'COMPLETE';
        } else if (enteredScores > 0) {
          entryStatus = 'IN_PROGRESS';
        }

        return {
          ...cs.subject,
          isSpecial: cs.isSpecial,
          isCompulsory: cs.isCompulsory,
          entryStatus,
          entryProgress,
          totalConfigs: configs.length,
          configurations: configs.map((c) => ({
            assessmentDefId: c.assessmentDefId,
            maxScore: c.maxScore,
            weightPercentage: c.weightPercentage,
            mandatory: c.mandatory,
          })),
        };
      }),
    );

    return subjectsWithStatus;
  }

  async submitSheet(id: string, userId: string) {
    const sheet = await this.prisma.resultSheet.findUnique({ where: { id } });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    if (sheet.status !== 'DRAFT') {
      throw new BadRequestException('Only draft sheets can be submitted');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.resultSheet.update({
        where: { id },
        data: {
          status: 'SUBMITTED',
          submittedAt: new Date(),
          submittedBy: userId,
        },
      });

      await tx.resultAuditLog.create({
        data: {
          schoolId: sheet.schoolId,
          action: 'SUBMITTED',
          entityType: 'RESULT_SHEET',
          entityId: id,
          classId: sheet.classId,
          termId: sheet.termId,
          performedBy: userId,
        },
      });

      return updated;
    });
  }

  async verifySheet(id: string, userId: string) {
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id },
      include: { class: { select: { id: true, name: true } } },
    });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    if (sheet.status !== 'SUBMITTED') {
      throw new BadRequestException('Only submitted sheets can be verified');
    }

    const subjectOptions = await this.getResultSubjectOptions(
      sheet.classId,
      sheet.schoolId,
      sheet.academicYearId,
    );

    const computationResults = await mapBounded(subjectOptions, async (cs) => {
      try {
        const result = await this.gradingEngine.computeAllClassResults(
          sheet.classId,
          cs.subjectId,
          sheet.termId,
          sheet.schoolId,
          normalizeExamType(sheet.examType),
          false,
        );
        return { subjectId: cs.subjectId, ...result };
      } catch (error: any) {
        this.logger.error(`Verification compute failed for subject ${cs.subjectId}: ${error.message}`);
        return { subjectId: cs.subjectId, computed: 0, failed: 0, error: error.message };
      }
    }, 4);

    // Recompute all composite subjects for this class/term
    const compositeResults = await this.compositeSubjectService.recomputeAllCompositesForClass(sheet.classId, sheet.termId, sheet.schoolId).catch(e => {
      this.logger.warn(`Composite recompute failed during verify: ${e.message}`);
      return [];
    });

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.resultSheet.update({
        where: { id },
        data: {
          status: 'VERIFIED',
          verifiedBy: userId,
          verifiedAt: new Date(),
        },
      });

      await tx.computedResult.updateMany({
        where: {
          classId: sheet.classId,
          termId: sheet.termId,
          schoolId: sheet.schoolId,
          student: { status: 'ACTIVE' },
        },
        data: { status: 'VERIFIED' },
      });

      await tx.resultAuditLog.create({
        data: {
          schoolId: sheet.schoolId,
          action: 'VERIFIED',
          entityType: 'RESULT_SHEET',
          entityId: id,
          classId: sheet.classId,
          termId: sheet.termId,
          performedBy: userId,
        },
      });

      const computationSummary = {
        computed: computationResults.reduce((sum: number, r: any) => sum + (r.computed ?? 0), 0),
        failed: computationResults.reduce((sum: number, r: any) => sum + (r.failed ?? 0), 0),
        bySubject: computationResults.map((r: any) => ({ subjectId: r.subjectId, computed: r.computed, failed: r.failed, error: r.error })),
        compositesComputed: compositeResults.length,
      };

      return {
        ...updated,
        computationResults: computationSummary,
      };
    });
  }

  private async triggerAutoSms(schoolId: string, classId: string, termId: string, userId: string) {
    if (!this.resultsSmsService) return;
    try {
      const result = await this.resultsSmsService.autoSendOnPublish(schoolId, classId, termId, userId);
      if (result) {
        this.logger.log(`[Auto SMS] batch=${result.batchId} status=${result.status} sent=${result.sent} failed=${result.failed} total=${result.total}`);
      }
    } catch (error: any) {
      this.logger.error(`[Auto SMS] Failed: ${error.message}`);
    }
  }

  async publishSheet(id: string, userId: string) {
    const sheet = await this.prisma.resultSheet.findUnique({ where: { id } });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    if (sheet.status !== 'VERIFIED') {
      throw new BadRequestException('Only verified sheets can be published');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.resultSheet.update({
        where: { id },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(),
        },
      });

      await tx.resultPublication.upsert({
        where: {
          classId_termId: {
            classId: sheet.classId,
            termId: sheet.termId,
          },
        },
        update: {
          published: true,
          publishedAt: new Date(),
        },
        create: {
          classId: sheet.classId,
          termId: sheet.termId,
          schoolId: sheet.schoolId,
          published: true,
          publishedAt: new Date(),
        },
      });

      await tx.computedResult.updateMany({
        where: {
          classId: sheet.classId,
          termId: sheet.termId,
          schoolId: sheet.schoolId,
          student: { status: 'ACTIVE' },
        },
        data: { status: 'PUBLISHED' },
      });

      await tx.resultAuditLog.create({
        data: {
          schoolId: sheet.schoolId,
          action: 'PUBLISHED',
          entityType: 'RESULT_SHEET',
          entityId: id,
          classId: sheet.classId,
          termId: sheet.termId,
          performedBy: userId,
        },
      });

      return updated;
    });

    this.triggerAutoSms(sheet.schoolId, sheet.classId, sheet.termId, userId);

    if (this.schoolEvents) {
      this.schoolEvents.emitResultsPublished(sheet.schoolId, {
        classId: sheet.classId,
        termId: sheet.termId,
        publishedBy: userId,
      });
    }

    if (this.pushNotification) {
      void (async () => {
        try {
          const [termInfo, classInfo, enrollments] = await Promise.all([
            this.prisma.term.findUnique({ where: { id: sheet.termId }, select: { name: true, academicYearId: true } }),
            this.prisma.class.findUnique({ where: { id: sheet.classId }, select: { name: true } }),
            this.prisma.enrollment.findMany({
              where: {
                classId: sheet.classId,
                status: 'ACTIVE',
              },
              include: {
                student: {
                  include: {
                    user: { select: { id: true } },
                    parents: { include: { parent: { select: { email: true } } } },
                  },
                },
              },
            }),
          ]);
          const termName = termInfo?.name || '';
          const className = classInfo?.name || '';
          const baseData = { type: 'result_published', classId: sheet.classId, termId: sheet.termId };

          const parentTargets: { userId: string; childName: string; studentId: string }[] = [];
          for (const enrollment of enrollments) {
            const student = enrollment.student;
            // Some legacy student records have the User -> Student foreign key
            // but the inverse relation is not populated consistently. Resolve
            // by studentId as a fallback so student accounts are not skipped.
            const studentUserId = student?.user?.id || (await this.prisma.user.findUnique({
              where: { studentId: student.id },
              select: { id: true },
            }))?.id;
            if (studentUserId) {
              await this.pushNotification.sendToUser(studentUserId, {
                title: 'Results Published',
                body: `Your results for ${className}${termName ? ' - ' + termName : ''} are now available.`,
                data: baseData,
              });
            }
            for (const link of student?.parents || []) {
              if (link.parent?.email) {
                const parentUser = await this.prisma.user.findFirst({
                  where: { email: link.parent.email },
                  select: { id: true },
                });
                if (parentUser) {
                  parentTargets.push({
                    userId: parentUser.id,
                    childName: `${student.firstName} ${student.lastName}`,
                    studentId: student.id,
                  });
                }
              }
            }
          }

          for (const target of parentTargets) {
            await this.pushNotification.sendToUser(target.userId, {
              title: `${target.childName}'s Results Published`,
              body: `Results for ${className}${termName ? ' - ' + termName : ''} are now available.`,
              data: { ...baseData, studentId: target.studentId },
            });
          }

          await this.pushNotification.sendByRole(
            'Director',
            {
              title: 'Results Published',
              body: `Results for ${className}${termName ? ' - ' + termName : ''} were published.`,
              data: baseData,
            },
            sheet.schoolId,
          );
        } catch (error: any) {
          this.logger.error(`[Results Published Notification] Failed: ${error.message}`);
        }
      })();
    }

    return result;
  }

  async lockSheet(id: string, userId: string) {
    const sheet = await this.prisma.resultSheet.findUnique({ where: { id } });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    if (sheet.status !== 'PUBLISHED') {
      throw new BadRequestException('Only published sheets can be locked');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.resultSheet.update({
        where: { id },
        data: {
          status: 'LOCKED',
          lockedAt: new Date(),
          lockedBy: userId,
        },
      });

      await tx.computedResult.updateMany({
        where: {
          classId: sheet.classId,
          termId: sheet.termId,
          schoolId: sheet.schoolId,
          student: { status: 'ACTIVE' },
        },
        data: { status: 'LOCKED' },
      });

      await tx.resultAuditLog.create({
        data: {
          schoolId: sheet.schoolId,
          action: 'LOCKED',
          entityType: 'RESULT_SHEET',
          entityId: id,
          classId: sheet.classId,
          termId: sheet.termId,
          performedBy: userId,
        },
      });

      return updated;
    });
  }

  async unlockSheet(id: string, userId: string) {
    const sheet = await this.prisma.resultSheet.findUnique({ where: { id } });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    if (sheet.status !== 'LOCKED') {
      throw new BadRequestException('Only locked sheets can be unlocked');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.resultSheet.update({
        where: { id },
        data: {
          status: 'PUBLISHED',
          lockedAt: null,
          lockedBy: null,
        },
      });

      await tx.computedResult.updateMany({
        where: {
          classId: sheet.classId,
          termId: sheet.termId,
          schoolId: sheet.schoolId,
          student: { status: 'ACTIVE' },
        },
        data: { status: 'PUBLISHED' },
      });

      await tx.resultAuditLog.create({
        data: {
          schoolId: sheet.schoolId,
          action: 'UNLOCKED',
          entityType: 'RESULT_SHEET',
          entityId: id,
          classId: sheet.classId,
          termId: sheet.termId,
          performedBy: userId,
        },
      });

      return updated;
    });
  }

  async getRankings(sheetId: string, type: string = 'class') {
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id: sheetId },
      select: { classId: true, termId: true, schoolId: true, examType: true, academicYearId: true },
    });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    this.ensureComputedResults(sheet.classId, sheet.termId, sheet.schoolId, sheet.examType);

    if (type === 'subject') {
      const subjectOptions = await this.getResultSubjectOptions(
        sheet.classId,
        sheet.schoolId,
        sheet.academicYearId,
      );

      const subjectRankings = [];
      for (const cs of subjectOptions) {
        try {
          const rankings = await this.rankingService.computeSubjectRankings(
            cs.subjectId,
            sheet.termId,
            sheet.classId,
            sheet.schoolId,
            sheet.examType,
          );
          subjectRankings.push({ subjectId: cs.subjectId, rankings });
        } catch (error) {
          this.logger.warn(`Failed to compute subject rankings for ${cs.subjectId}: ${error.message}`);
        }
      }
      return subjectRankings;
    }

    if (type === 'gender') {
      let computedResults = await this.prisma.computedResult.findMany({
        where: {
          classId: sheet.classId,
          termId: sheet.termId,
          schoolId: sheet.schoolId,
          examType: sheet.examType,
          status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
          student: { status: 'ACTIVE' },
        },
        select: {
          studentId: true,
          finalPercentage: true,
          totalRawScore: true,
          student: {
            select: { id: true, firstName: true, lastName: true, admissionNumber: true, gender: true },
          },
        },
      });

      if (computedResults.length === 0) {
        return { male: [], female: [] };
      }

      const groupByGender = (genderFilter: string[]) => {
        const filtered = computedResults.filter((r) =>
          genderFilter.includes((r.student.gender || '').trim().toUpperCase()),
        );
        const studentAverages = filtered.reduce(
          (acc, r) => {
            if (!acc[r.studentId]) {
              acc[r.studentId] = {
                studentId: r.studentId,
                firstName: r.student.firstName,
                lastName: r.student.lastName,
                studentName: `${r.student.firstName} ${r.student.lastName}`,
                admissionNumber: r.student.admissionNumber,
                totalPercentage: 0,
                count: 0,
              };
            }
            const score = r.finalPercentage ?? r.totalRawScore;
            if (score == null) return acc;
            acc[r.studentId].totalPercentage += score;
            acc[r.studentId].count += 1;
            return acc;
          },
          {} as Record<string, any>,
        );

        return Object.values(studentAverages)
          .map((s: any) => ({
            ...s,
            averagePercentage: s.count > 0 ? parseFloat((s.totalPercentage / s.count).toFixed(2)) : 0,
          }))
          .sort((a: any, b: any) => b.averagePercentage - a.averagePercentage)
          .map((s: any, i: number) => ({ rank: i + 1, ...s }));
      };

      return {
        male: groupByGender(['MALE', 'M']),
        female: groupByGender(['FEMALE', 'F']),
      };
    }

    const rawRankings = await this.rankingService.computeClassRankings(sheet.classId, sheet.termId, sheet.schoolId, sheet.examType);
    const rankingsList = Array.isArray(rawRankings) ? rawRankings : [];
    return {
      students: rankingsList.map((r: any) => ({
        studentId: r.studentId,
        firstName: r.firstName || (r.studentName ? r.studentName.split(' ')[0] : ''),
        lastName: r.lastName || (r.studentName ? r.studentName.split(' ').slice(1).join(' ') : ''),
        admissionNumber: r.admissionNumber || '',
        gender: r.gender || null,
        percentage: r.average ?? r.percentage ?? r.totalPercentage ?? null,
        totalPercentage: r.average ?? r.percentage ?? r.totalPercentage ?? null,
        average: r.average ?? r.percentage ?? r.totalPercentage ?? null,
        grade: r.grade || null,
        rank: r.rank ?? null,
        totalPoints: r.totalPoints ?? 0,
      })),
    };
  }

  /** Director-facing certificate candidates. The limit is supplied by the caller,
   * so awards are never silently restricted to a hard-coded class size. */
  async getTopPerformers(sheetId: string, options: { category?: string; subjectId?: string; limit?: number; includeUnranked?: boolean } = {}) {
    const limit = Math.max(1, Math.min(Number(options.limit) || 10, 500));
    const category = options.category || 'OVERALL_AVERAGE';
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id: sheetId },
      select: { classId: true, termId: true, schoolId: true, examType: true },
    });
    if (!sheet) throw new NotFoundException('Result sheet not found');
    await this.ensureComputedResults(sheet.classId, sheet.termId, sheet.schoolId, sheet.examType);

    if (category === 'SUBJECT_PERCENTAGE') {
      if (!options.subjectId) throw new BadRequestException('subjectId is required for subject performers');
      const rows = await this.rankingService.computeSubjectRankings(options.subjectId, sheet.termId, sheet.classId, sheet.schoolId, sheet.examType);
      const [subject, term] = await Promise.all([
        this.prisma.subject.findUnique({ where: { id: options.subjectId }, select: { id: true, name: true, code: true, category: true } }),
        this.prisma.term.findUnique({ where: { id: sheet.termId }, select: { academicYearId: true } }),
      ]);
      const assignment = term?.academicYearId ? await this.prisma.teachingAssignment.findFirst({
        where: { classId: sheet.classId, subjectId: options.subjectId, schoolId: sheet.schoolId, academicYearId: term.academicYearId },
        orderBy: { id: 'asc' },
        select: { teacher: { select: { firstName: true, lastName: true, teacher: { select: { department: true, departmentRel: { select: { name: true, code: true } } } } } } },
      }) : null;
      const department = assignment?.teacher?.teacher?.departmentRel?.name || assignment?.teacher?.teacher?.department || subject?.category || null;
      const assignedTeacher = assignment?.teacher ? `${assignment.teacher.firstName || ''} ${assignment.teacher.lastName || ''}`.trim() : null;
       const performers = options.includeUnranked ? rows.slice(0, limit) : rows.filter((row: any) => row.subjectRank != null).slice(0, limit);
       return { category, subject, department: department ? { name: department } : null, assignedTeacher, limit, performers };
    }

    const rankings = await this.rankingService.computeClassRankings(sheet.classId, sheet.termId, sheet.schoolId, sheet.examType);
    const sorted = [...(Array.isArray(rankings) ? rankings : [])].sort((a: any, b: any) =>
      category === 'BEST_SIX_POINTS'
        ? (a.totalPoints ?? Number.MAX_SAFE_INTEGER) - (b.totalPoints ?? Number.MAX_SAFE_INTEGER)
        : (b.average ?? b.percentage ?? 0) - (a.average ?? a.percentage ?? 0),
    );
    return { category, limit, performers: sorted.slice(0, limit).map((row: any, index) => ({ ...row, rank: index + 1 })) };
  }

  async getAnalysis(sheetId: string) {
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id: sheetId },
      select: { classId: true, termId: true, schoolId: true, examType: true },
    });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    this.ensureComputedResults(sheet.classId, sheet.termId, sheet.schoolId, sheet.examType);

    const classRecord = await this.prisma.class.findUnique({
      where: { id: sheet.classId },
      select: {
        id: true,
        name: true,
        gradingSystem: { select: { id: true, name: true, gradeScales: true } },
      },
    });
    const configuredSystem = classRecord?.gradingSystem || await this.prisma.gradingSystem.findFirst({
      where: { schoolId: sheet.schoolId, isDefault: true },
      select: { id: true, name: true, gradeScales: true },
    });
    const systemName = configuredSystem?.name || 'Primary Grading System';
    const scales = configuredSystem?.gradeScales || [];
    const bands = analysisBands(systemName);
    const gradingProfile = {
      systemId: configuredSystem?.id || null,
      systemName,
      source: classRecord?.gradingSystem ? 'CLASS' : configuredSystem ? 'SCHOOL_DEFAULT' : 'FALLBACK',
      quality: bands.quality,
      quantity: bands.quantity,
    };

    const emptyAnalysis = {
      totalStudents: 0,
      passRate: 0,
      averagePercentage: 0,
      distinctionRate: 0,
      atRiskCount: 0,
      gradeDistribution: {},
      subjectAnalysis: [],
      students: [],
      atRiskStudents: [],
      gradingProfile,
      quality: { passed: 0, total: 0, rate: 0, failed: 0, label: bands.quality.description },
      quantity: { passed: 0, total: 0, rate: 0, failed: 0, label: bands.quantity.description },
      qualityStudentRate: 0,
      quantityStudentRate: 0,
    };

    const computedResults = await this.prisma.computedResult.findMany({
      where: {
        classId: sheet.classId,
        termId: sheet.termId,
        schoolId: sheet.schoolId,
        examType: sheet.examType,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
      select: {
        studentId: true,
        subjectId: true,
        finalPercentage: true,
        finalGrade: true,
        finalRemark: true,
        points: true,
        totalRawScore: true,
        isAbsent: true,
        student: {
          select: { id: true, firstName: true, lastName: true, admissionNumber: true, gender: true },
        },
        subject: {
          select: { id: true, name: true },
        },
      },
    });

    if (computedResults.length === 0) {
      this.logger.warn(`No computed results for class ${sheet.classId}, term ${sheet.termId}`);
      return emptyAnalysis;
    }

    const records = computedResults.map(cr => {
      const effectivePercentage = cr.finalPercentage ?? cr.totalRawScore;

      const scale = percentageScale(effectivePercentage, scales);
      const grade = scale?.grade || cr.finalGrade || null;
      const points = scale?.points ?? cr.points ?? null;
      return {
        ...cr,
        effectivePercentage,
        grade,
        points,
        qualityPassed: !cr.isAbsent && bandIncludes(bands.quality, grade, points),
        quantityPassed: !cr.isAbsent && bandIncludes(bands.quantity, grade, points),
      };
    });

    const studentAverages = new Map<string, any>();
    for (const cr of records) {
      const existing = studentAverages.get(cr.studentId) || {
        studentId: cr.studentId,
        firstName: cr.student.firstName,
        lastName: cr.student.lastName,
        admissionNumber: cr.student.admissionNumber,
        gender: (cr.student as any).gender ?? null,
        totalPercentage: 0,
        count: 0,
        qualityPassed: 0,
        quantityPassed: 0,
        gradedCount: 0,
        qualitySubjects: 0,
        quantitySubjects: 0,
      };
      if (cr.effectivePercentage != null && !cr.isAbsent) {
        existing.totalPercentage += cr.effectivePercentage;
        existing.count += 1;
        existing.gradedCount += 1;
        existing.qualityPassed += cr.qualityPassed ? 1 : 0;
        existing.quantityPassed += cr.quantityPassed ? 1 : 0;
      }
      studentAverages.set(cr.studentId, existing);
    }

    const students = Array.from(studentAverages.values()).map(s => ({
      studentId: s.studentId,
      firstName: s.firstName,
      lastName: s.lastName,
      admissionNumber: s.admissionNumber,
      gender: s.gender,
      percentage: s.count > 0 ? parseFloat((s.totalPercentage / s.count).toFixed(2)) : 0,
      grade: percentageScale(s.count > 0 ? s.totalPercentage / s.count : null, scales)?.grade || null,
      qualitySubjects: s.qualityPassed,
      quantitySubjects: s.quantityPassed,
      subjectCount: s.gradedCount,
      qualityPassed: s.gradedCount > 0 && s.qualityPassed === s.gradedCount,
      quantityPassed: s.gradedCount > 0 && s.quantityPassed === s.gradedCount,
    }));

    const validRecords = records.filter(r => r.effectivePercentage != null && !r.isAbsent);
    const overallScores = validRecords.map(r => r.effectivePercentage as number);
    const totalStudents = studentAverages.size;
    const overallAvg = overallScores.length > 0 ? overallScores.reduce((a, b) => a + b, 0) / overallScores.length : 0;
    const qualityPassed = validRecords.filter(r => r.qualityPassed).length;
    const quantityPassed = validRecords.filter(r => r.quantityPassed).length;
    const qualityStudentCount = students.filter(s => s.qualityPassed).length;
    const quantityStudentCount = students.filter(s => s.quantityPassed).length;
    const qualityRate = validRecords.length > 0 ? parseFloat(((qualityPassed / validRecords.length) * 100).toFixed(2)) : 0;
    const quantityRate = validRecords.length > 0 ? parseFloat(((quantityPassed / validRecords.length) * 100).toFixed(2)) : 0;
    const qualityStudentRate = totalStudents > 0 ? parseFloat(((qualityStudentCount / totalStudents) * 100).toFixed(2)) : 0;
    const quantityStudentRate = totalStudents > 0 ? parseFloat(((quantityStudentCount / totalStudents) * 100).toFixed(2)) : 0;

    const gradeDistribution: Record<string, number> = {};
    students.forEach(student => {
      const grade = student.grade || 'Unknown';
      gradeDistribution[grade] = (gradeDistribution[grade] || 0) + 1;
    });

    const subjectAnalytics = records.reduce((acc: Record<string, any>, result) => {
      if (!acc[result.subjectId]) {
        acc[result.subjectId] = { subjectId: result.subjectId, subjectName: result.subject.name, records: [] };
      }
      acc[result.subjectId].records.push(result);
      return acc;
    }, {});

    const subjectAnalysis = Object.values(subjectAnalytics).map((subject: any) => {
      const subjectRecords = subject.records.filter((r: any) => r.effectivePercentage != null && !r.isAbsent);
      const scores = subjectRecords.map((r: any) => r.effectivePercentage).sort((a: number, b: number) => a - b);
      const total = scores.length;
      const sum = scores.reduce((a: number, b: number) => a + b, 0);
      const avg = total > 0 ? sum / total : 0;
      const min = scores[0] ?? 0;
      const max = scores[total - 1] ?? 0;
      const qualityCount = subjectRecords.filter((r: any) => r.qualityPassed).length;
      const quantityCount = subjectRecords.filter((r: any) => r.quantityPassed).length;
      const passRate = total > 0 ? (quantityCount / total) * 100 : 0;
      const qualityRate = total > 0 ? (qualityCount / total) * 100 : 0;
      return {
        subjectId: subject.subjectId,
        subjectName: subject.subjectName,
        totalStudents: total,
        average: parseFloat(avg.toFixed(2)),
        highest: parseFloat(max.toFixed(2)),
        lowest: parseFloat(min.toFixed(2)),
        passRate: parseFloat(passRate.toFixed(2)),
        distinctionRate: parseFloat(qualityRate.toFixed(2)),
        qualityPassRate: parseFloat(qualityRate.toFixed(2)),
        quantityPassRate: parseFloat(passRate.toFixed(2)),
        qualityPassed: qualityCount,
        quantityPassed: quantityCount,
        gradedCount: total,
      };
    });

    const atRiskStudents = students.filter(s => !s.quantityPassed).sort((a, b) => a.percentage - b.percentage);

    // Gender-based stats
    const isMale = (g: string | null) => g && ['MALE', 'M'].includes(g.trim().toUpperCase());
    const isFemale = (g: string | null) => g && ['FEMALE', 'F'].includes(g.trim().toUpperCase());
    const maleStudents = students.filter(s => isMale(s.gender));
    const femaleStudents = students.filter(s => isFemale(s.gender));
    const malePassCount = maleStudents.filter(s => s.quantityPassed).length;
    const femalePassCount = femaleStudents.filter(s => s.quantityPassed).length;
    const malePassRate = maleStudents.length > 0 ? parseFloat(((malePassCount / maleStudents.length) * 100).toFixed(2)) : 0;
    const femalePassRate = femaleStudents.length > 0 ? parseFloat(((femalePassCount / femaleStudents.length) * 100).toFixed(2)) : 0;
    const maleAverage = maleStudents.length > 0 ? parseFloat((maleStudents.reduce((sum, s) => sum + s.percentage, 0) / maleStudents.length).toFixed(2)) : 0;
    const femaleAverage = femaleStudents.length > 0 ? parseFloat((femaleStudents.reduce((sum, s) => sum + s.percentage, 0) / femaleStudents.length).toFixed(2)) : 0;

    // Gender-based subject stats
    const subjectGenderAnalysis = Object.values(subjectAnalytics).map((subject: any) => {
      const maleScores: number[] = [];
      const femaleScores: number[] = [];
      records
        .filter(r => r.subjectId === subject.subjectId)
        .forEach(r => {
          const score = r.effectivePercentage ?? 0;
          const gender = (r.student as any).gender;
          const gNorm = gender ? gender.trim().toUpperCase() : '';
          if (gNorm === 'MALE' || gNorm === 'M') maleScores.push(score);
          else if (gNorm === 'FEMALE' || gNorm === 'F') femaleScores.push(score);
        });
      return {
        subjectId: subject.subjectId,
        subjectName: subject.subjectName,
        maleCount: maleScores.length,
        femaleCount: femaleScores.length,
        maleAverage: maleScores.length > 0 ? parseFloat((maleScores.reduce((a, b) => a + b, 0) / maleScores.length).toFixed(2)) : 0,
        femaleAverage: femaleScores.length > 0 ? parseFloat((femaleScores.reduce((a, b) => a + b, 0) / femaleScores.length).toFixed(2)) : 0,
           malePassRate: maleScores.length > 0 ? parseFloat(((subject.records.filter((r: any) => r.qualityPassed && ['MALE', 'M'].includes(String(r.student.gender || '').toUpperCase())).length / maleScores.length) * 100).toFixed(2)) : 0,
           femalePassRate: femaleScores.length > 0 ? parseFloat(((subject.records.filter((r: any) => r.qualityPassed && ['FEMALE', 'F'].includes(String(r.student.gender || '').toUpperCase())).length / femaleScores.length) * 100).toFixed(2)) : 0,
           maleQualityPassRate: maleScores.length > 0 ? parseFloat(((subject.records.filter((r: any) => r.qualityPassed && ['MALE', 'M'].includes(String(r.student.gender || '').toUpperCase())).length / maleScores.length) * 100).toFixed(2)) : 0,
           femaleQualityPassRate: femaleScores.length > 0 ? parseFloat(((subject.records.filter((r: any) => r.qualityPassed && ['FEMALE', 'F'].includes(String(r.student.gender || '').toUpperCase())).length / femaleScores.length) * 100).toFixed(2)) : 0,
        };
      });

    return {
      totalStudents,
       passRate: quantityRate,
       averagePercentage: parseFloat(overallAvg.toFixed(2)),
       distinctionRate: qualityRate,
      atRiskCount: atRiskStudents.length,
      gradeDistribution,
      subjectAnalysis,
      students,
      atRiskStudents,
      genderStats: {
        maleCount: maleStudents.length,
        femaleCount: femaleStudents.length,
        malePassRate,
        femalePassRate,
        maleAverage,
        femaleAverage,
      },
       subjectGenderAnalysis,
       gradingProfile,
       quality: { passed: qualityPassed, total: validRecords.length, rate: qualityRate, failed: validRecords.length - qualityPassed, label: bands.quality.description },
       quantity: { passed: quantityPassed, total: validRecords.length, rate: quantityRate, failed: validRecords.length - quantityPassed, label: bands.quantity.description },
       qualityStudentRate,
       quantityStudentRate,
     };
  }

  async getAuditLogs(
    schoolId: string,
    filters: { entityType?: string; entityId?: string; action?: string },
  ) {
    const where: any = { schoolId };
    if (filters.entityType) where.entityType = filters.entityType;
    if (filters.entityId) where.entityId = filters.entityId;
    if (filters.action) where.action = filters.action;

    return this.prisma.resultAuditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async getMarkSchedule(sheetId: string) {
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id: sheetId },
      select: { classId: true, termId: true, schoolId: true, academicYearId: true, examType: true },
    });

    if (!sheet) {
      throw new NotFoundException('Result sheet not found');
    }

    const subjectOptions = await this.getResultSubjectOptions(
      sheet.classId,
      sheet.schoolId,
      sheet.academicYearId,
    );

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        classId: sheet.classId,
        academicYearId: sheet.academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      select: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            gender: true,
          },
        },
      },
      orderBy: [
        { student: { lastName: 'asc' } },
        { student: { firstName: 'asc' } },
        { student: { id: 'asc' } },
      ],
    });

    const students = enrollments.map((e) => e.student);
    const studentIds = students.map((s) => s.id);

    let computedResults = await this.prisma.computedResult.findMany({
      where: {
        classId: sheet.classId,
        termId: sheet.termId,
        studentId: { in: studentIds },
        examType: sheet.examType,
        student: { status: 'ACTIVE' },
      },
    });

    if (computedResults.length === 0 && studentIds.length > 0) {
      computedResults = await this.prisma.computedResult.findMany({
        where: {
          termId: sheet.termId,
          studentId: { in: studentIds },
          examType: sheet.examType,
          student: { status: 'ACTIVE' },
        },
      });
    }

    const assignedRows = studentIds.length > 0
      ? await this.prisma.studentSubject.findMany({
          where: {
            classId: sheet.classId,
            schoolId: sheet.schoolId,
            isActive: true,
            studentId: { in: studentIds },
            OR: [{ academicYearKey: sheet.academicYearId }, { academicYearId: sheet.academicYearId }],
          },
          select: { studentId: true, subjectId: true },
          distinct: ['studentId', 'subjectId'],
        })
      : [];
    const hasExplicitAssignments = assignedRows.length > 0;
    const assignedSubjectsByStudent = new Map<string, Set<string>>();
    for (const assignment of assignedRows) {
      if (!assignedSubjectsByStudent.has(assignment.studentId)) {
        assignedSubjectsByStudent.set(assignment.studentId, new Set());
      }
      assignedSubjectsByStudent.get(assignment.studentId)!.add(assignment.subjectId);
    }

    const schedule = students.map((student) => {
      const studentSubjects = assignedSubjectsByStudent.get(student.id) ?? new Set<string>();
      const subjects = subjectOptions
        .filter((cs) => !hasExplicitAssignments || cs.isCompulsory || studentSubjects.has(cs.subjectId))
        .map((cs) => {
        const cr = computedResults.find(
          (r) => r.studentId === student.id && r.subjectId === cs.subjectId,
        );
        const finalPercentage = cr?.finalPercentage ?? cr?.totalRawScore ?? null;
        const points = cr?.points ?? (finalPercentage != null
          ? finalPercentage >= 75 ? 1
            : finalPercentage >= 65 ? 2
            : finalPercentage >= 50 ? 3
            : finalPercentage >= 40 ? 4
            : 5
          : null);
        const grade = cr?.finalGrade ?? (finalPercentage != null
          ? finalPercentage >= 75 ? 'A'
            : finalPercentage >= 65 ? 'B'
            : finalPercentage >= 50 ? 'C'
            : finalPercentage >= 40 ? 'D'
            : 'E'
          : null);
        return {
          subjectId: cs.subjectId,
          subjectName: cs.subject.name,
          subjectCode: cs.subject.code,
          totalRawScore: cr?.totalRawScore ?? null,
          totalWeightedScore: cr?.totalWeightedScore ?? null,
          finalPercentage,
          finalGrade: grade,
          finalRemark: cr?.finalRemark ?? null,
          points,
          gpa: cr?.gpa ?? null,
          classRank: cr?.classRank ?? null,
          subjectRank: cr?.subjectRank ?? null,
        };
      });

      const validSubjects = subjects.filter((s) => s.finalPercentage !== null);
      const totalPercentage = validSubjects.reduce((sum, s) => sum + s.finalPercentage!, 0);
      const average = validSubjects.length > 0
        ? parseFloat((totalPercentage / validSubjects.length).toFixed(2))
        : null;

      const sortedPoints = validSubjects
        .filter((s) => s.points != null)
        .sort((a, b) => (a.points ?? 99) - (b.points ?? 99));
      const bestSix = sortedPoints.slice(0, 6);
      const totalPoints = bestSix.length > 0
        ? bestSix.reduce((sum, s) => sum + (s.points ?? 0), 0)
        : 0;

      let grade: string | null = null;
      if (average != null) {
        if (average >= 75) grade = 'A';
        else if (average >= 65) grade = 'B';
        else if (average >= 50) grade = 'C';
        else if (average >= 40) grade = 'D';
        else grade = 'E';
      }

      return {
        student: {
          id: student.id,
          firstName: student.firstName,
          lastName: student.lastName,
          admissionNumber: student.admissionNumber,
          gender: student.gender,
        },
        subjects,
        average,
        grade,
        totalSubjects: validSubjects.length,
        totalPoints,
      };
    }).sort((a, b) => {
      // Class Teacher's mark schedule: rank and position by average score,
      // highest to lowest; learners with no average are listed last.
      if (a.average === null && b.average === null) return 0;
      if (a.average === null) return 1;
      if (b.average === null) return -1;
      if (b.average !== a.average) return b.average - a.average;
      return a.totalPoints - b.totalPoints;
    }).map((entry, index) => ({ ...entry, rank: index + 1 }));

    const className = await this.prisma.class.findUnique({
      where: { id: sheet.classId },
      select: { name: true },
    });

    const school = await this.prisma.school.findUnique({
      where: { id: sheet.schoolId },
      select: { name: true, address: true, phone: true, email: true },
    });

    return {
      sheetId,
      classId: sheet.classId,
      className: className?.name,
      termId: sheet.termId,
      schoolName: school?.name || '',
      schoolAddress: school?.address || '',
      schoolPhone: school?.phone || '',
      schoolEmail: school?.email || '',
      subjects: subjectOptions.map((cs) => ({
        id: cs.subjectId,
        name: cs.subject.name,
        code: cs.subject.code,
        isSpecial: cs.isSpecial,
      })),
      students: schedule,
    };
  }

  async generateMarkScheduleHtml(sheetId: string, schoolId: string): Promise<string> {
    const sheet = await this.prisma.resultSheet.findUnique({
      where: { id: sheetId },
      include: {
        class: { include: { classTeacher: { select: { firstName: true, lastName: true } } } },
        term: { include: { academicYear: { select: { name: true } } } },
      },
    });
    if (!sheet) throw new NotFoundException('Result sheet not found');

    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    const schedule = await this.getMarkSchedule(sheetId);

    const subjects = schedule.subjects || [];
    const students = schedule.students || [];

    const passThreshold = 50;

    const rows = students.map((s: any) => {
      const subjectCells = subjects.map((sub: any) => {
        const subResult = s.subjects?.find((sr: any) => sr.subjectId === sub.id);
        const pct = subResult?.finalPercentage ?? subResult?.totalRawScore ?? null;
        const passed = pct != null && pct >= passThreshold;
        const grade = subResult?.finalGrade || '-';
        const points = subResult?.points != null ? subResult.points : '-';
        return `<td style="text-align:center;padding:6px 8px;border:1px solid #c4b5a3;${pct == null ? 'background:#fffbeb;' : !passed ? 'background:#fef2f2;' : ''}">
          ${pct != null ? `<div style="font-weight:700;font-size:13px;color:${passed ? '#047857' : '#b91c1c'}">${pct.toFixed(1)}%</div>
          <div style="font-size:12px;color:#374151">${grade} | ${points} pts</div>` : '<span style="color:#9ca3af">-</span>'}
        </td>`;
      });

      const validSubjects = (s.subjects || []).map((sr: any) => ({
        ...sr,
        score: sr.finalPercentage ?? sr.totalRawScore ?? null,
      })).filter((sr: any) => sr.score != null);
      const avg = validSubjects.length > 0
        ? validSubjects.reduce((sum: number, sr: any) => sum + sr.score, 0) / validSubjects.length
        : null;

      return `<tr>
        <td style="text-align:center;padding:6px 12px;border:1px solid #c4b5a3;font-weight:700;color:#3d2f24">${s.rank || '-'}</td>
        <td style="padding:6px 12px;border:1px solid #c4b5a3;font-weight:700">${s.student?.lastName || ''}, ${s.student?.firstName || ''}</td>
        <td style="padding:6px 12px;border:1px solid #c4b5a3;color:#374151;font-size:12px">${s.student?.admissionNumber || '-'}</td>
        <td style="padding:6px 12px;border:1px solid #c4b5a3;color:#374151;font-size:12px">${s.student?.gender || '-'}</td>
        ${subjectCells.join('')}
        <td style="text-align:center;padding:6px 12px;border:1px solid #c4b5a3;font-weight:700;${avg != null && avg >= passThreshold ? 'color:#047857' : avg != null ? 'color:#b91c1c' : 'color:#9ca3af'}">
          ${avg != null ? `${avg.toFixed(1)}%` : '-'}
        </td>
        <td style="text-align:center;padding:6px 12px;border:1px solid #c4b5a3;font-weight:700">${s.totalPoints ?? 0}</td>
      </tr>`;
    }).join('');

    const subjectHeaders = subjects.map((sub: any) =>
      `<th style="text-align:center;padding:10px 8px;background:#4b3b2e;color:white;font-size:12px;font-weight:700;text-transform:uppercase;border:1px solid #2f241b;min-width:80px">${sub.name}</th>`
    ).join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Mark Schedule - ${sheet.class?.name || ''}</title>
  <style>
    @page { margin: 20mm; size: A4 landscape; }
    * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; }
    body { margin: 0; padding: 20px; color: #111827; font-size: 13px; }
    .header { text-align: center; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 3px solid #4b3b2e; }
    .header h1 { margin: 0; font-size: 22px; color: #4b3b2e; }
    .header .school-name { font-size: 18px; font-weight: 700; }
    .header .details { font-size: 14px; color: #374151; margin-top: 6px; font-weight: 600; }
    .header .details span { margin: 0 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { background: #4b3b2e; color: white; padding: 10px 12px; text-align: left; font-size: 12px; font-weight: 700; text-transform: uppercase; border: 1px solid #2f241b; position: sticky; top: 0; }
    td { padding: 8px 12px; border: 1px solid #c4b5a3; }
    tr:nth-child(even) { background: #f5efe8; }
    tr:hover { background: #ede3d8; }
    .signatures { margin-top: 40px; display: flex; justify-content: space-between; }
    .signatures .sig { text-align: center; }
    .signatures .sig .line { width: 200px; border-top: 1px solid #111827; margin-top: 40px; padding-top: 8px; font-size: 13px; color: #374151; font-weight: 600; }
    .print-btn { position: fixed; top: 20px; right: 20px; padding: 10px 24px; background: #4b3b2e; color: white; border: none; border-radius: 8px; cursor: pointer; font-size: 14px; z-index: 100; }
    @media print { .print-btn { display: none; } body { padding: 0; } }
    .footer { text-align: center; margin-top: 20px; font-size: 12px; color: #4b5563; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 700; }
    .badge-pass { background: #d1fae5; color: #047857; }
    .badge-fail { background: #fee2e2; color: #b91c1c; }
  </style>
</head>
<body>
  <button class="print-btn" onclick="window.print()"><i class="fa fa-print"></i> Print / PDF</button>

  <div class="header">
    <div class="school-name">${school?.name || 'School Name'}</div>
    <div class="details">
      <span>Academic Year: ${sheet.term?.academicYear?.name || ''}</span>
      <span>Term: ${sheet.term?.name || ''}</span>
      <span>Class: ${sheet.class?.name || ''}</span>
      <span>Exam: ${sheet.examType || 'END_TERM'}</span>
      <span>Generated: ${new Date().toLocaleDateString()}</span>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="min-width:40px;position:sticky;left:0;z-index:2">Rank</th>
        <th style="min-width:160px">Student Name</th>
        <th style="min-width:100px">Admission No.</th>
        <th style="min-width:60px">Gender</th>
        ${subjectHeaders}
        <th style="min-width:70px">Average</th>
        <th style="min-width:60px">Total Pts</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>

  <div class="signatures">
    <div class="sig">
      <div class="line">Class Teacher: ${sheet.class?.classTeacher ? `${sheet.class.classTeacher.firstName} ${sheet.class.classTeacher.lastName}` : '________________'}</div>
    </div>
    <div class="sig">
      <div class="line">Director: ${school?.name ? `${school.name} Director` : '________________'}</div>
    </div>
  </div>

  <div class="footer">
    <p>Smart Tech SaaS - Results Management System | Confidential</p>
  </div>

  <script>
    window.onload = function() { if (window.location.search.includes('print=true')) window.print(); };
  </script>
</body>
</html>`;

    return html;
  }

  async generateMarkSchedulePdf(sheetId: string, schoolId: string): Promise<Buffer> {
    const html = await this.generateMarkScheduleHtml(sheetId, schoolId);
    try {
      const puppeteer = require('puppeteer');
      const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'networkidle0' });
      const pdf = await page.pdf({
        format: 'A4',
        landscape: true,
        printBackground: true,
        margin: { top: '15mm', right: '15mm', bottom: '15mm', left: '15mm' },
      });
      await browser.close();
      return Buffer.from(pdf);
    } catch {
      // Fallback: return HTML as buffer if puppeteer not available
      return Buffer.from(html, 'utf-8');
    }
  }

  async previewExcelUpload(
    schoolId: string,
    termId: string,
    classId: string,
    file: Express.Multer.File,
  ) {
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new BadRequestException('Invalid term');
    }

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
    const subjectMap = new Map(
      subjects.map((s) => [s.name.toLowerCase(), { id: s.id, name: s.name }]),
    );

    const students = await this.prisma.student.findMany({
      where: { schoolId, status: 'ACTIVE' },
      select: { id: true, admissionNumber: true, firstName: true, lastName: true },
    });
    const studentMap = new Map(
      students.map((s) => [s.admissionNumber?.toLowerCase(), s]),
    );

    const entries: any[] = [];
    const errors: any[] = [];
    let rowNum = 0;

    for (const row of rows) {
      rowNum++;
      const admissionNumber = String(row['AdmissionNumber'] || '').trim();
      if (!admissionNumber) {
        errors.push({ row: rowNum, message: 'Missing AdmissionNumber' });
        continue;
      }

      const student = studentMap.get(admissionNumber.toLowerCase());
      if (!student) {
        errors.push({ row: rowNum, message: `Student not found: ${admissionNumber}` });
        continue;
      }

      const entry: any = {
        rowNumber: rowNum,
        admissionNumber,
        firstName: row['FirstName'] || student.firstName,
        lastName: row['LastName'] || student.lastName,
        studentId: student.id,
        scores: {},
      };

      for (const column in row) {
        const colLower = column.toLowerCase();
        if (['admissionnumber', 'firstname', 'lastname', 'class'].includes(colLower)) continue;

        const subject = subjectMap.get(colLower);
        if (!subject) {
          errors.push({ row: rowNum, message: `Unknown column: ${column}` });
          continue;
        }

        const val = row[column];
        const score = Number(val);
        if (val !== undefined && val !== '' && val !== null) {
          if (isNaN(score) || score < 0 || score > 100) {
            errors.push({ row: rowNum, message: `Invalid score '${val}' in ${column} (must be 0-100)` });
          } else {
            entry.scores[subject.id] = { subjectName: subject.name, score };
          }
        }
      }
      entries.push(entry);
    }

    return { entries, errors, totalRows: rows.length, validRows: entries.length };
  }

  async importExcelResults(
    userId: string,
    schoolId: string,
    termId: string,
    classId: string,
    examType: string,
    file: Express.Multer.File,
  ) {
    const normalisedExamType = normalizeExamType(examType);
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new BadRequestException('Invalid term');
    }

    const lockedSheet = await this.prisma.resultSheet.findFirst({
      where: {
        schoolId,
        classId,
        termId,
        examType: normalisedExamType,
        status: { in: ['PUBLISHED', 'LOCKED'] },
      },
      select: { status: true },
    });
    if (lockedSheet) {
      throw new BadRequestException(`This result sheet is ${String(lockedSheet.status).toLowerCase()} and cannot be edited`);
    }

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
    const subjectMap = new Map(
      subjects.map((s) => [s.name.toLowerCase(), s.id]),
    );

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: string[] = [];

    // Get or create the result sheet
    const currentAcYear = term.academicYearId;
    let resultSheet = await this.prisma.resultSheet.findFirst({
      where: { classId, termId, examType: normalisedExamType },
    });

    if (!resultSheet) {
      const enrollmentCount = await this.prisma.enrollment.count({
        where: { classId, academicYearId: currentAcYear, status: 'ACTIVE', student: { status: 'ACTIVE' } },
      });
      resultSheet = await this.prisma.resultSheet.create({
        data: {
          schoolId,
          classId,
          termId,
          academicYearId: currentAcYear,
          examType: normalisedExamType,
          createdBy: userId,
          totalStudents: enrollmentCount,
        },
      });
    }

    const admissionNumbers = [...new Set(rows.map((row) => String(row['AdmissionNumber'] || '').trim()).filter(Boolean))];
    const students = await this.prisma.student.findMany({
      where: { admissionNumber: { in: admissionNumbers }, schoolId, status: 'ACTIVE' },
      select: { id: true, admissionNumber: true },
    });
    const studentMap = new Map(students.map((student) => [student.admissionNumber, student]));
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId: { in: students.map((student) => student.id) }, academicYearId: currentAcYear, status: 'ACTIVE' },
      select: { studentId: true, classId: true },
    });
    const enrollmentMap = new Map(enrollments.map((enrollment) => [enrollment.studentId, enrollment]));
    const subjectIds = [...new Set(subjectMap.values())];
    const existingResults = await this.prisma.result.findMany({
      where: { studentId: { in: students.map((student) => student.id) }, subjectId: { in: subjectIds }, termId },
      select: { id: true, studentId: true, subjectId: true },
    });
    const existingMap = new Map(existingResults.map((result) => [`${result.studentId}:${result.subjectId}`, result]));

    const rowStats = await mapBounded(rows, async (row) => {
      let rowCreated = 0;
      let rowUpdated = 0;
      let rowSkipped = 0;
      const rowErrors: string[] = [];
      const admissionNumber = String(row['AdmissionNumber'] || '').trim();
      if (!admissionNumber) return { rowCreated, rowUpdated, rowSkipped: 1, rowErrors };

      const student = studentMap.get(admissionNumber);
      if (!student) return { rowCreated, rowUpdated, rowSkipped: 1, rowErrors: [`Student not found: ${admissionNumber}`] };
      const enrollment = enrollmentMap.get(student.id);

      for (const column in row) {
        const colLower = column.toLowerCase();
        if (['admissionnumber', 'firstname', 'lastname', 'class'].includes(colLower)) continue;
        const subjectId = subjectMap.get(colLower);
        const val = row[column];
        if (!subjectId || val === undefined || val === '' || val === null) continue;
        const score = Number(val);
        if (isNaN(score) || score < 0 || score > 100) {
          rowErrors.push(`Invalid score for ${admissionNumber} in ${column}`);
          continue;
        }
        const gradeResult = await this.gradingEngine.computeGradeFull(
          score, enrollment?.classId || classId, subjectId, termId, schoolId,
        );
        if (normalisedExamType === 'END_TERM') {
          await this.prisma.result.upsert({
            where: { studentId_subjectId_termId: { studentId: student.id, subjectId, termId } },
            update: { score, grade: gradeResult.grade, remark: gradeResult.remark, teacherId: userId },
            create: { studentId: student.id, subjectId, termId, schoolId, teacherId: userId, score, grade: gradeResult.grade, remark: gradeResult.remark },
          });
        }
        await this.prisma.computedResult.upsert({
          where: {
            studentId_subjectId_termId_examType: {
              studentId: student.id,
              subjectId,
              termId,
              examType: normalisedExamType,
            },
          },
          update: {
            classId: enrollment?.classId || classId,
            schoolId,
            totalRawScore: score,
            totalWeightedScore: score,
            finalPercentage: score,
            finalGrade: gradeResult.grade,
            finalRemark: gradeResult.remark,
            points: gradeResult.points ?? null,
            gpa: gradeResult.gpa ?? null,
            isAbsent: false,
            status: 'COMPUTED',
            computedAt: new Date(),
          },
          create: {
            studentId: student.id,
            subjectId,
            termId,
            examType: normalisedExamType,
            classId: enrollment?.classId || classId,
            schoolId,
            totalRawScore: score,
            totalWeightedScore: score,
            finalPercentage: score,
            finalGrade: gradeResult.grade,
            finalRemark: gradeResult.remark,
            points: gradeResult.points ?? null,
            gpa: gradeResult.gpa ?? null,
            isAbsent: false,
            status: 'COMPUTED',
            computedAt: new Date(),
          },
        });
        if (existingMap.has(`${student.id}:${subjectId}`)) rowUpdated++;
        else rowCreated++;
      }
      return { rowCreated, rowUpdated, rowSkipped, rowErrors };
    });
    for (const stats of rowStats) {
      created += stats.rowCreated;
      updated += stats.rowUpdated;
      skipped += stats.rowSkipped;
      errors.push(...stats.rowErrors);
    }

    this.ensureComputedResults(classId, termId, schoolId, resultSheet.examType);

    // Audit log
    await this.prisma.resultAuditLog.create({
      data: {
        schoolId,
        action: 'IMPORTED',
        entityType: 'RESULT_SHEET',
        entityId: resultSheet.id,
        classId,
        termId,
        performedBy: userId,
        metadata: { created, updated, skipped, errors: errors.length },
      },
    });

    return {
      created,
      updated,
      skipped,
      errors: errors.length > 0 ? errors : undefined,
      totalRows: rows.length,
    };
  }

  async createOrGetSheet(data: {
    schoolId: string;
    classId: string;
    termId: string;
    academicYearId: string;
    examType?: string;
    title?: string;
    description?: string;
    createdBy: string;
  }) {
    const examType = normalizeExamType(data.examType);
    const term = await this.prisma.term.findUnique({
      where: { id: data.termId },
      select: {
        id: true,
        academicYearId: true,
        academicYear: { select: { schoolId: true } },
      },
    });
    if (!term) throw new NotFoundException('Term not found');
    if (term.academicYear.schoolId !== data.schoolId) {
      throw new BadRequestException('Selected term does not belong to this school');
    }
    if (data.academicYearId && data.academicYearId !== term.academicYearId) {
      throw new BadRequestException('Selected academic year does not match the selected term');
    }
    const academicYearId = term.academicYearId;

    const existing = await this.prisma.resultSheet.findUnique({
      where: {
        classId_termId_examType: {
          classId: data.classId,
          termId: data.termId,
          examType,
        },
      },
    });

    if (existing) {
      const counts = await this.recalculateSheetCounts(existing.id);
      return { ...existing, totalStudents: counts.totalStudents, enteredCount: counts.enteredCount };
    }

    const totalStudents = await this.prisma.enrollment.count({
      where: {
        classId: data.classId,
        academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
    });

    const enteredStudents = await this.prisma.computedResult.groupBy({
      by: ['studentId'],
      where: {
        schoolId: data.schoolId,
        classId: data.classId,
        termId: data.termId,
        examType,
        OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }],
        student: { status: 'ACTIVE' },
      },
    });

    return this.prisma.resultSheet.create({
      data: {
        schoolId: data.schoolId,
        classId: data.classId,
        termId: data.termId,
        academicYearId,
        examType,
        title: data.title,
        description: data.description,
        createdBy: data.createdBy,
        totalStudents,
        enteredCount: enteredStudents.length,
      },
      include: {
        class: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
      },
    });
  }

  private async resolveWrongResultCleanup(schoolId: string, data: {
    academicYearId: string;
    termId: string;
    classId: string;
    examType: string;
  }) {
    if (!data.academicYearId || !data.termId || !data.classId || !data.examType) {
      throw new BadRequestException('Academic year, term, class, and exam type are required');
    }

    const examType = normalizeExamType(data.examType);
    const term = await this.prisma.term.findUnique({
      where: { id: data.termId },
      include: { academicYear: true },
    });
    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new BadRequestException('Selected term does not belong to this school');
    }
    if (term.academicYearId !== data.academicYearId) {
      throw new BadRequestException('Selected academic year does not match the selected term');
    }
    if (term.academicYear.isCurrent || term.isCurrent) {
      throw new BadRequestException('Cleanup is restricted to a non-current academic year and term');
    }

    const classRecord = await this.prisma.class.findUnique({
      where: { id: data.classId },
      select: { id: true, name: true, schoolId: true },
    });
    if (!classRecord || classRecord.schoolId !== schoolId) {
      throw new BadRequestException('Selected class does not belong to this school');
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        schoolId,
        classId: data.classId,
        academicYearId: data.academicYearId,
        status: 'ACTIVE',
      },
      select: { studentId: true },
    });
    const studentIds = enrollments.map(enrollment => enrollment.studentId);
    const computedWhere: any = {
      schoolId,
      classId: data.classId,
      termId: data.termId,
      examType,
    };
    const legacyResultWhere: any = {
      schoolId,
      termId: data.termId,
      studentId: { in: studentIds },
    };
    const assessmentWhere: any = {
      classId: data.classId,
      termId: data.termId,
      assessmentDef: examType === 'END_TERM'
        ? { OR: [{ examType }, { examType: null }] }
        : { examType },
    };
    const sheet = await this.prisma.resultSheet.findFirst({
      where: {
        schoolId,
        classId: data.classId,
        termId: data.termId,
        examType,
      },
      select: { id: true, status: true, title: true },
    });

    return {
      schoolId,
      academicYearId: data.academicYearId,
      academicYearName: term.academicYear.name,
      termId: data.termId,
      termName: term.name,
      classId: data.classId,
      className: classRecord.name,
      examType,
      studentIds,
      sheet,
      computedWhere,
      legacyResultWhere,
      assessmentWhere,
    };
  }

  private async getWrongResultCleanupCounts(scope: Awaited<ReturnType<ResultsManagementService['resolveWrongResultCleanup']>>, prisma: PrismaService | any = this.prisma) {
    const [computedResults, legacyResults, assessmentResults, termSummaries, publications] = await Promise.all([
      prisma.computedResult.count({ where: scope.computedWhere }),
      scope.examType === 'END_TERM' ? prisma.result.count({ where: scope.legacyResultWhere }) : 0,
      prisma.studentAssessmentResult.count({ where: scope.assessmentWhere }),
      scope.examType === 'END_TERM'
        ? prisma.termSummary.count({ where: { schoolId: scope.schoolId, classId: scope.classId, termId: scope.termId } })
        : 0,
      scope.examType === 'END_TERM'
        ? prisma.resultPublication.count({ where: { schoolId: scope.schoolId, classId: scope.classId, termId: scope.termId } })
        : 0,
    ]);
    return { computedResults, legacyResults, assessmentResults, termSummaries, publications };
  }

  async previewWrongResultCleanup(schoolId: string, data: { academicYearId: string; termId: string; classId: string; examType: string }) {
    const scope = await this.resolveWrongResultCleanup(schoolId, data);
    const counts = await this.getWrongResultCleanupCounts(scope);
    return {
      scope: {
        academicYearId: scope.academicYearId,
        academicYearName: scope.academicYearName,
        termId: scope.termId,
        termName: scope.termName,
        classId: scope.classId,
        className: scope.className,
        examType: scope.examType,
        enrolledStudents: scope.studentIds.length,
        sheet: scope.sheet,
      },
      counts,
    };
  }

  async cleanupWrongResultSheet(
    schoolId: string,
    userId: string,
    data: { academicYearId: string; termId: string; classId: string; examType: string; confirm?: boolean },
  ) {
    if (data.confirm !== true) {
      throw new BadRequestException('Explicit confirmation is required before deleting wrong-year results');
    }

    const scope = await this.resolveWrongResultCleanup(schoolId, data);
    const counts = await this.getWrongResultCleanupCounts(scope);
    const result = await this.prisma.$transaction(async tx => {
      const computedResults = await tx.computedResult.deleteMany({ where: scope.computedWhere });
      const legacyResults = scope.examType === 'END_TERM'
        ? await tx.result.deleteMany({ where: scope.legacyResultWhere })
        : { count: 0 };
      const assessmentResults = await tx.studentAssessmentResult.deleteMany({ where: scope.assessmentWhere });
      const termSummaries = scope.examType === 'END_TERM'
        ? await tx.termSummary.deleteMany({
          where: { schoolId, classId: scope.classId, termId: scope.termId },
        })
        : { count: 0 };
      const publications = scope.examType === 'END_TERM'
        ? await tx.resultPublication.deleteMany({
          where: { schoolId, classId: scope.classId, termId: scope.termId },
        })
        : { count: 0 };
      const sheets = await tx.resultSheet.deleteMany({
        where: { schoolId, classId: scope.classId, termId: scope.termId, examType: scope.examType },
      });

      await tx.resultAuditLog.create({
        data: {
          schoolId,
          action: 'CLEANED_UP',
          entityType: 'RESULT_SHEET',
          entityId: scope.sheet?.id || `${scope.classId}:${scope.termId}:${scope.examType}`,
          classId: scope.classId,
          termId: scope.termId,
          performedBy: userId,
          metadata: {
            reason: 'Wrong academic-year result entry cleanup',
            academicYearId: scope.academicYearId,
            examType: scope.examType,
            computedResults: computedResults.count,
            legacyResults: legacyResults.count,
            assessmentResults: assessmentResults.count,
            termSummaries: termSummaries.count,
            publications: publications.count,
            sheets: sheets.count,
          },
        },
      });

      return {
        deleted: {
          computedResults: computedResults.count,
          legacyResults: legacyResults.count,
          assessmentResults: assessmentResults.count,
          termSummaries: termSummaries.count,
          publications: publications.count,
          sheets: sheets.count,
        },
      };
    });

    return {
      ...result,
      scope: {
        academicYearId: scope.academicYearId,
        academicYearName: scope.academicYearName,
        termId: scope.termId,
        termName: scope.termName,
        classId: scope.classId,
        className: scope.className,
        examType: scope.examType,
      },
      previewed: counts,
    };
  }

  async backfillAllSheetCounts(schoolId: string): Promise<{ updated: number; alreadyCorrect: number; sheets: any[] }> {
    const sheets = await this.prisma.resultSheet.findMany({
      where: { schoolId },
      select: { id: true, classId: true, termId: true, academicYearId: true, totalStudents: true, enteredCount: true },
    });

    let updated = 0;
    let alreadyCorrect = 0;
    const results: any[] = [];

    for (const sheet of sheets) {
      const counts = await this.recalculateSheetCounts(sheet.id);
      const wasCorrect = sheet.totalStudents === counts.totalStudents && sheet.enteredCount === counts.enteredCount;
      if (wasCorrect) {
        alreadyCorrect++;
      } else {
        updated++;
      }
      results.push({
        sheetId: sheet.id,
        classId: sheet.classId,
        termId: sheet.termId,
        previousTotal: sheet.totalStudents,
        newTotal: counts.totalStudents,
        previousEntered: sheet.enteredCount,
        newEntered: counts.enteredCount,
        wasCorrect,
      });
    }

    this.logger.log(`Backfill complete: ${updated} updated, ${alreadyCorrect} already correct out of ${sheets.length} sheets for school ${schoolId}`);
    return { updated, alreadyCorrect, sheets: results };
  }
}
