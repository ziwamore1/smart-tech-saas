import { Injectable, Logger, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { ComputedResultStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StudentSubjectService } from '../student-subject/student-subject.service';
import { TeacherAnalyticsStatisticsService, TREND_SENSITIVITY } from './teacher-analytics-statistics.service';
import {
  AssignmentAnalytics,
  AssignmentRef,
  ClassGradingProfile,
  CompetencyAnalysis,
  GenderAnalysis,
  GradeDistribution,
  HistoricalPoint,
  StudentRiskSummary,
  TeacherContext,
  TeacherGradeDistributionBlock,
  TeacherReportData,
  TeacherSummary,
  TeachingLoad,
  Trend,
} from './teacher-analytics.types';

const COMPUTED_STATUSES: ComputedResultStatus[] = ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'];

/** Normalize a stored gender value to a canonical kind, mirroring the rest of the codebase. */
function genderKind(g?: string | null): 'male' | 'female' | null {
  if (!g) return null;
  const v = String(g).replace(/[\s\u00A0\u200B\u200C\u200D]+/g, '').toUpperCase();
  if (v === 'M' || v === 'M.' || v === 'MALE' || v === 'MAN' || v === 'BOY') return 'male';
  if (v === 'F' || v === 'F.' || v === 'FEMALE' || v === 'WOMAN' || v === 'GIRL') return 'female';
  return null;
}

interface GradeCountBucket {
  count: number;
  males: number;
  females: number;
  unknown: number;
}

type ComputedResultRow = {
  studentId: string;
  subjectId: string;
  finalPercentage: number | null;
  totalRawScore?: number | null;
  finalGrade: string | null;
  points: number | null;
  isAbsent: boolean;
  student?: {
    id: string;
    firstName: string;
    lastName: string;
    admissionNumber: string | null;
    gender: string | null;
    photoUrl: string | null;
    status: string;
  } | null;
};

// ---------------------------------------------------------------------------
// Grading-band helpers — mirrors results-management.service.ts behaviour so
// Forms uses 5-grade system (quality 1-3, quantity 1-4, grade 5 = fail) and
// Grades (secondary) uses 9-grade system (quality 1-6, quantity 1-8, 9 = fail).
// ---------------------------------------------------------------------------

type AnalysisBandLocal = { labels: string[]; points: number[]; description: string };

function normaliseGrade(value: string | null | undefined): string {
  return String(value || '').trim().toUpperCase();
}

function bandIncludes(band: AnalysisBandLocal, grade: string | null, points: number | null): boolean {
  const normalised = normaliseGrade(grade);
  const labelMatch = normalised && band.labels.some(l => l === normalised);
  const pointMatch = points != null && band.points.some(p => Math.abs(p - points) < 0.01);
  return labelMatch || pointMatch;
}

function analysisBands(systemName: string): { quality: AnalysisBandLocal; quantity: AnalysisBandLocal; grades: string[] } {
  const name = String(systemName || '').toLowerCase();

  if (/forms|competency/.test(name)) {
    return {
      quality: { labels: ['1', '2', '3'], points: [1, 2, 3], description: 'Grades 1 to 3 (Quality)' },
      quantity: { labels: ['1', '2', '3', '4'], points: [1, 2, 3, 4], description: 'Grades 1 to 4 (Quantity)' },
      grades: ['1', '2', '3', '4', '5'],
    };
  }
  if (/secondary|grade\s*7|grade\s*9|ecz\s*zambia|ecz_zm/.test(name)) {
    return {
      quality: { labels: ['1', '2', '3', '4', '5', '6'], points: [1, 2, 3, 4, 5, 6], description: 'Grades/Points 1 to 6 (Quality)' },
      quantity: { labels: ['1', '2', '3', '4', '5', '6', '7', '8'], points: [1, 2, 3, 4, 5, 6, 7, 8], description: 'Grades/Points 1 to 8 (Quantity)' },
      grades: ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
    };
  }
  if (/university/.test(name)) {
    return {
      quality: { labels: ['A+', 'A', 'B+', 'B'], points: [4.5, 4, 3.5, 3], description: 'A+ to B (CGPA quality band)' },
      quantity: { labels: ['A+', 'A', 'B+', 'B', 'C+', 'C'], points: [4.5, 4, 3.5, 3, 2.5, 2], description: 'A+ to C (CGPA quantity band)' },
      grades: ['A+', 'A', 'B+', 'B', 'C+', 'C', 'D', 'F'],
    };
  }
  if (/college/.test(name)) {
    return {
      quality: { labels: ['A', 'B'], points: [4, 3], description: 'Grades A to B' },
      quantity: { labels: ['A', 'B', 'C'], points: [4, 3, 2], description: 'Grades A to C' },
      grades: ['A', 'B', 'C', 'D', 'E', 'F'],
    };
  }
  if (/gpa|primary/.test(name)) {
    return {
      quality: { labels: ['A', 'B', 'C', 'D'], points: [5, 4, 3, 2], description: 'Grades A to D' },
      quantity: { labels: ['A', 'B', 'C', 'D', 'E'], points: [5, 4, 3, 2, 1], description: 'Grades A to E' },
      grades: ['A', 'B', 'C', 'D', 'E', 'F'],
    };
  }
  // default
  return {
    quality: { labels: ['A', 'B', 'C', 'D'], points: [5, 4, 3, 2], description: 'Grades A to D' },
    quantity: { labels: ['A', 'B', 'C', 'D', 'E'], points: [5, 4, 3, 2, 1], description: 'Grades A to E' },
    grades: ['A', 'B', 'C', 'D', 'E', 'F'],
  };
}

function percentageScale(percentage: number | null | undefined, scales: any[]): any | null {
  if (percentage == null) return null;
  const normalised = normaliseGrade(String(percentage));
  const isNumeric = !Number.isNaN(Number(normalised));
  if (isNumeric) {
    const val = Number(normalised);
    for (const s of scales) {
      if (val >= s.minScore && val <= s.maxScore) return s;
    }
  }
  for (const s of scales) {
    if (normaliseGrade(s.grade) === normalised) return s;
  }
  return null;
}

/**
 * Resolves the grading profile for a class. Mirrors the resolution logic in
 * results-management.service.ts getAnalysis() (class → school default → fallback).
 */
async function resolveGradingProfile(prisma: any, classId: string, schoolId: string): Promise<ClassGradingProfile> {
  const classRecord = await prisma.class.findUnique({
    where: { id: classId },
    select: { gradingSystem: { select: { id: true, name: true, gradeScales: { orderBy: { minScore: 'asc' } } } } },
  });
  const configured = classRecord?.gradingSystem || await prisma.gradingSystem.findFirst({
    where: { schoolId, isDefault: true },
    select: { id: true, name: true, gradeScales: { orderBy: { minScore: 'asc' } } },
  });
  const systemName = configured?.name || 'Primary Grading System';
  const scales = (configured?.gradeScales || []) as any[];
  const bands = analysisBands(systemName);
  const gradeBreakdown = scales.map((s: any) => ({
    grade: String(s.grade).trim(),
    remark: s.remark || '',
    minScore: s.minScore,
    maxScore: s.maxScore,
    points: s.points,
  }));
  return {
    systemId: configured?.id || null,
    systemName,
    source: classRecord?.gradingSystem ? 'CLASS' : configured ? 'SCHOOL_DEFAULT' : 'FALLBACK',
    grades: gradeBreakdown.map((s) => s.grade).length ? gradeBreakdown.map((s) => s.grade) : bands.grades,
    qualityBands: { labels: bands.quality.labels, points: bands.quality.points, description: bands.quality.description },
    quantityBands: { labels: bands.quantity.labels, points: bands.quantity.points, description: bands.quantity.description },
    gradeBreakdown,
  };
}

/**
 * Batch-resolve grading profiles for an array of class IDs (single query).
 */
async function resolveGradingProfiles(prisma: any, classIds: string[], schoolId: string): Promise<Map<string, ClassGradingProfile>> {
  const map = new Map<string, ClassGradingProfile>();
  if (classIds.length === 0) return map;
  const defaultSystem = await prisma.gradingSystem.findFirst({
    where: { schoolId, isDefault: true },
    select: { id: true, name: true, gradeScales: { orderBy: { minScore: 'asc' } } },
  }).catch(() => null) as any;
  const defaultBands = analysisBands(defaultSystem?.name || 'Primary Grading System');

  const classRecords = await prisma.class.findMany({
    where: { id: { in: classIds } },
    select: { id: true, gradingSystem: { select: { id: true, name: true, gradeScales: { orderBy: { minScore: 'asc' } } } } },
  });

  for (const cr of classRecords) {
    const configured = cr.gradingSystem || defaultSystem;
    const systemName = configured?.name || 'Primary Grading System';
    const scales = (configured?.gradeScales || []) as any[];
    const bands = analysisBands(systemName);
    const gradeBreakdown = scales.map((s: any) => ({
      grade: String(s.grade).trim(),
      remark: s.remark || '',
      minScore: s.minScore,
      maxScore: s.maxScore,
      points: s.points,
    }));
    map.set(cr.id, {
      systemId: configured?.id || null,
      systemName,
      source: cr.gradingSystem ? 'CLASS' : configured ? 'SCHOOL_DEFAULT' : 'FALLBACK',
      grades: gradeBreakdown.map((s) => s.grade).length ? gradeBreakdown.map((s) => s.grade) : bands.grades,
      qualityBands: { labels: bands.quality.labels, points: bands.quality.points, description: bands.quality.description },
      quantityBands: { labels: bands.quantity.labels, points: bands.quantity.points, description: bands.quantity.description },
      gradeBreakdown,
    });
  }
  return map;
}

/**
 * Teacher Analysis & Teaching Intelligence engine.
 *
 * The engine is scoped strictly to the authenticated teacher's OWN teaching
 * assignments for the current academic year / term. Every figure is derived
 * from the same authoritative ComputedResult + legacy Result pipeline used by
 * the Results, Report-Card and Administrator Analytics modules — this module
 * never re-calculates authoritative grades; it aggregates the authoritative
 * percentages that already exist.
 */
@Injectable()
export class TeacherAnalyticsService {
  private readonly logger = new Logger(TeacherAnalyticsService.name);

  constructor(
    private prisma: PrismaService,
    private stats: TeacherAnalyticsStatisticsService,
    private studentSubjectService: StudentSubjectService,
  ) {}

  // -------------------------------------------------------------------------
  // Context & academic cycle resolution
  // -------------------------------------------------------------------------

  private isAnalyticsLeader(reqUser: any): boolean {
    const roles = Array.isArray(reqUser.roles) ? reqUser.roles : [];
    return roles.some((role: string) =>
      ['DIRECTOR', 'DEPUTY DIRECTOR', 'HEAD TEACHER', 'HEADTEACHER', 'DEPUTY HEAD', 'DEPUTY HEAD TEACHER', 'DEPUTYHEADTEACHER', 'DEPUTY'].includes(String(role).toUpperCase()),
    );
  }

  private assertAnalyticsLeader(reqUser: any) {
    if (!this.isAnalyticsLeader(reqUser)) {
      throw new ForbiddenException('Only Directors, Head Teachers, and Deputy Head Teachers can view other teachers.');
    }
  }

  async resolveContext(reqUser: any, targetUserId = reqUser.id): Promise<TeacherContext> {
    const teacher = await this.prisma.teacher.findUnique({
      where: { userId: targetUserId },
      include: {
        user: { select: { firstName: true, lastName: true, photoUrl: true } },
        departmentRel: { select: { name: true } },
      },
    });
    if (!teacher) {
      throw new NotFoundException('Teacher profile not found for the current user');
    }
    if (targetUserId !== reqUser.id) {
      this.assertAnalyticsLeader(reqUser);
      if (reqUser.schoolId && teacher.schoolId !== reqUser.schoolId) {
        throw new ForbiddenException('You can only view teachers in your school.');
      }
    }
    const roles = Array.isArray(reqUser.roles) ? reqUser.roles : [];
    const isDirector = roles.some((r: string) =>
      ['DIRECTOR', 'HEAD TEACHER', 'DEPUTY', 'DEPUTY DIRECTOR', 'SUPERADMIN'].includes(
        String(r).toUpperCase(),
      ),
    );
    return {
      userId: targetUserId,
      schoolId: teacher.schoolId,
      teacherRecordId: teacher.id,
      teacherName: [teacher.user?.firstName, teacher.user?.lastName].filter(Boolean).join(' ').trim() || 'Teacher',
      teacherPhoto: teacher.user?.photoUrl || teacher.photoUrl || null,
      department: teacher.departmentRel?.name || teacher.department || null,
      roles,
      isDirector,
    };
  }

  async assertTeacherAccessible(reqUser: any, targetUserId: string, termId?: string) {
    this.assertAnalyticsLeader(reqUser);
    const context = await this.resolveContext(reqUser, targetUserId);
    const cycle = await this.resolveAcademicCycle(context.schoolId, termId);
    const assignments = cycle.year?.id
      ? await this.getAssignments(targetUserId, context.schoolId, cycle.year.id)
      : [];
    if (assignments.length === 0) {
      throw new ForbiddenException('The selected teacher has no teaching assignments for this academic year.');
    }
    return context;
  }

  async getAvailableTeachers(reqUser: any, termId?: string) {
    this.assertAnalyticsLeader(reqUser);
    if (!reqUser.schoolId) return [];
    const cycle = await this.resolveAcademicCycle(reqUser.schoolId, termId);
    if (!cycle.year?.id) return [];

    const assignments = await this.prisma.teachingAssignment.findMany({
      where: { schoolId: reqUser.schoolId, academicYearId: cycle.year.id },
      select: { teacherId: true },
      distinct: ['teacherId'],
    });
    const teacherIds = assignments.map((assignment) => assignment.teacherId);
    if (teacherIds.length === 0) return [];

    const users = await this.prisma.user.findMany({
      where: { id: { in: teacherIds } },
      select: { id: true, firstName: true, lastName: true, email: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    const counts = await this.prisma.teachingAssignment.groupBy({
      by: ['teacherId'],
      where: { schoolId: reqUser.schoolId, academicYearId: cycle.year.id },
      _count: { _all: true },
    });
    const countByTeacher = new Map(counts.map((row) => [row.teacherId, row._count._all]));
    return users.map((user) => ({
      id: user.id,
      name: [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email,
      email: user.email,
      assignmentCount: countByTeacher.get(user.id) || 0,
    }));
  }

  async getOverviewForTeacher(reqUser: any, targetUserId: string, termId?: string) {
    await this.assertTeacherAccessible(reqUser, targetUserId, termId);
    return this.getOverview({ ...reqUser, id: targetUserId }, termId);
  }

  async resolveAcademicCycle(schoolId: string, termId?: string) {
    const year = await this.prisma.academicYear.findFirst({
      where: { schoolId, isCurrent: true },
      orderBy: { startDate: 'desc' },
    });
    const fallbackYear =
      year ||
      (await this.prisma.academicYear.findFirst({
        where: { schoolId },
        orderBy: { startDate: 'desc' },
      }));

    let term = termId
      ? await this.prisma.term.findUnique({
          where: { id: termId },
          include: { academicYear: true },
        })
      : await this.prisma.term.findFirst({
          where: { academicYearId: fallbackYear?.id, isCurrent: true },
          include: { academicYear: true },
        });

    if (!term && fallbackYear) {
      term = await this.prisma.term.findFirst({
        where: { academicYearId: fallbackYear.id },
        orderBy: { startDate: 'desc' },
        include: { academicYear: true },
      });
    }
    if (!term) {
      term = await this.prisma.term.findFirst({
        where: { academicYear: { schoolId } },
        orderBy: { startDate: 'desc' },
        include: { academicYear: true },
      });
    }

    return { year: term?.academicYear || fallbackYear || year, term };
  }

  // -------------------------------------------------------------------------
  // Assignment resolution (authorization boundary)
  // -------------------------------------------------------------------------

  async getAssignments(userId: string, schoolId: string, academicYearId?: string): Promise<AssignmentRef[]> {
    const records = await this.prisma.teachingAssignment.findMany({
      where: {
        teacherId: userId,
        schoolId,
        ...(academicYearId ? { academicYearId } : {}),
      },
      include: {
        class: { include: { levelType: { select: { name: true } } } },
        subject: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ class: { name: 'asc' } }, { subject: { name: 'asc' } }],
    });
    return records.map((a) => ({
      id: a.id,
      teacherId: a.teacherId,
      classId: a.classId,
      subjectId: a.subjectId,
      academicYearId: a.academicYearId,
      className: a.class.name,
      subjectName: a.subject.name,
      subjectCode: a.subject.code,
      levelTypeName: a.class.levelType?.name || null,
      schoolId,
    }));
  }

  private toAssignmentRef(a: AssignmentRef | AssignmentAnalytics): AssignmentRef {
    return {
      id: 'id' in a ? a.id : a.assignmentId,
      teacherId: 'teacherId' in a ? a.teacherId : '',
      classId: a.classId,
      subjectId: a.subjectId,
      academicYearId: 'academicYearId' in a ? a.academicYearId : '',
      className: a.className,
      subjectName: a.subjectName,
      subjectCode: 'subjectCode' in a ? a.subjectCode : null,
      levelTypeName: 'levelTypeName' in a ? a.levelTypeName : null,
      schoolId: 'schoolId' in a ? a.schoolId : '',
    };
  }

  // -------------------------------------------------------------------------
  // Authoritative result loading (same pipeline as Results / Admin analytics)
  // -------------------------------------------------------------------------

  private async resolveLegacyScores(results: any[], termId: string, schoolId: string) {
    if (results.length === 0) return results;
    const studentIds = [...new Set(results.map((r) => r.studentId))];
    const legacyResults = await this.prisma.result.findMany({
      where: { studentId: { in: studentIds }, termId, schoolId, student: { status: 'ACTIVE' } },
      select: { studentId: true, subjectId: true, score: true, grade: true },
    });
    const legacyMap = new Map<string, { score: number; grade: string | null }>();
    for (const lr of legacyResults) {
      legacyMap.set(`${lr.studentId}:${lr.subjectId}`, { score: lr.score, grade: lr.grade });
    }
    for (const r of results) {
      if (r.finalPercentage == null && r.totalRawScore == null) {
        const legacy = legacyMap.get(`${r.studentId}:${r.subjectId}`);
        if (legacy) {
          r.finalPercentage = legacy.score;
          if (r.finalGrade == null) r.finalGrade = legacy.grade;
        }
      }
    }
    return results;
  }

  private async filterByStudentSubjects(results: any[], classId: string) {
    if (!classId || results.length === 0) return results;
    const studentIds = [...new Set(results.map((r) => r.studentId))];
    const subjectMap = await this.studentSubjectService.getClassSubjectsForStudents(studentIds, classId);
    return results.filter((r) => {
      const validIds = subjectMap.get(r.studentId);
      return validIds ? validIds.includes(r.subjectId) : true;
    });
  }

  private async loadResultsForAssignment(
    assignment: AssignmentRef,
    termId: string,
    schoolId: string,
  ): Promise<ComputedResultRow[]> {
    let results = (await this.prisma.computedResult.findMany({
      where: {
        classId: assignment.classId,
        subjectId: assignment.subjectId,
        termId,
        schoolId,
        status: { in: COMPUTED_STATUSES },
        student: { status: 'ACTIVE' },
      },
      select: {
        studentId: true,
        subjectId: true,
        finalPercentage: true,
        totalRawScore: true,
        finalGrade: true,
        points: true,
        isAbsent: true,
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            gender: true,
            photoUrl: true,
            status: true,
          },
        },
      },
    })) as ComputedResultRow[];

    results = await this.resolveLegacyScores(results, termId, schoolId);
    return this.filterByStudentSubjects(results, assignment.classId);
  }

  private async loadPreviousTermResults(
    assignment: AssignmentRef,
    currentTermId: string,
    currentTermStart: Date,
    schoolId: string,
  ) {
    const previousTerm = await this.prisma.term.findFirst({
      where: {
        academicYear: { schoolId },
        startDate: { lt: currentTermStart },
      },
      orderBy: { startDate: 'desc' },
      select: { id: true, name: true, startDate: true },
    });
    if (!previousTerm || previousTerm.id === currentTermId) {
      return { term: null, results: [] };
    }
    const rows = await this.loadResultsForAssignment(assignment, previousTerm.id, schoolId);
    return { term: previousTerm, results: rows };
  }

  // -------------------------------------------------------------------------
  // Per-assignment analytics
  // -------------------------------------------------------------------------

  /**
   * Builds the grade-scale distribution rows for a grading profile, merging the
   * configured score ranges (minScore–maxScore) and the counts observed in this
   * class/assignment. Includes any grades actually assigned that are not part of
   * the profile (e.g. legacy "N/A") so counts always reconcile to totals.
   */
  private buildGradeScaleDistribution(
    profile: ClassGradingProfile | null | undefined,
    gradeCounts: Map<string, GradeCountBucket>,
    totalAssessed: number,
  ): GradeDistribution[] {
    const scaleByGrade = new Map<string, { minScore: number; maxScore: number; points: number | null; remark: string }>();
    for (const s of profile?.gradeBreakdown || []) {
      scaleByGrade.set(s.grade, s);
    }
    const orderedGrades: string[] = [];
    const seen = new Set<string>();
    for (const g of profile?.grades || []) {
      if (!seen.has(g)) {
        seen.add(g);
        orderedGrades.push(g);
      }
    }
    const leftovers = Array.from(gradeCounts.keys()).filter((g) => !seen.has(g));
    for (const g of leftovers.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
      orderedGrades.push(g);
    }
    return orderedGrades.map((g) => {
      const scale = scaleByGrade.get(g);
      const bucket = gradeCounts.get(g);
      const count = bucket?.count || 0;
      return {
        grade: g,
        count,
        percentage: totalAssessed > 0 ? this.stats.round2((count / totalAssessed) * 100) : null,
        males: bucket?.males || 0,
        females: bucket?.females || 0,
        unknown: bucket?.unknown || 0,
        range:
          scale && scale.minScore != null && scale.maxScore != null
            ? `${scale.minScore}-${scale.maxScore}`
            : null,
        points: scale?.points ?? null,
        remark: scale?.remark || null,
      };
    });
  }

  async buildAssignmentAnalytics(
    assignment: AssignmentRef,
    termId: string,
    termName: string,
    termStart: Date,
    academicYearName: string,
    schoolId: string,
    gradingProfiles?: Map<string, ClassGradingProfile>,
  ): Promise<AssignmentAnalytics> {
    const results = await this.loadResultsForAssignment(assignment, termId, schoolId);
    const participated = results.filter((r) => !r.isAbsent);
    const scores = participated.map((r) => r.finalPercentage).filter((p): p is number => p != null);
    const enrolledStudents = await this.prisma.enrollment.count({
      where: { classId: assignment.classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
    });

    // Grading profile (quality/quantity bands for this class)
    const profile = gradingProfiles?.get(assignment.classId) || await resolveGradingProfile(this.prisma, assignment.classId, schoolId);
    const profileScales = profile.gradeBreakdown;
    const totalAssessed = participated.length;

    // Grade-scale-based quality/quantity + full grade distribution
    let qualityPassed = 0;
    let quantityPassed = 0;
    const gradeCounts = new Map<string, GradeCountBucket>();
    for (const r of participated) {
      if (r.finalPercentage == null) continue;
      // Prefer persisted grade/points, fallback to scale lookup
      const scale = profileScales.length
        ? profileScales.find(
            (s) => r.finalPercentage! >= s.minScore && r.finalPercentage! <= s.maxScore,
          )
        : null;
      const grade = (scale?.grade != null ? scale.grade.trim() : r.finalGrade || null);
      const points = scale?.points ?? r.points ?? null;
      if (bandIncludes(profile.qualityBands, grade, points)) qualityPassed++;
      if (bandIncludes(profile.quantityBands, grade, points)) quantityPassed++;
      const key = grade || 'N/A';
      const bucket = gradeCounts.get(key) || { count: 0, males: 0, females: 0, unknown: 0 };
      bucket.count++;
      const kind = genderKind(r.student?.gender);
      if (kind === 'male') bucket.males++;
      else if (kind === 'female') bucket.females++;
      else bucket.unknown++;
      gradeCounts.set(key, bucket);
    }
    const qualityPassRate = totalAssessed > 0 ? this.stats.round2((qualityPassed / totalAssessed) * 100) : null;
    const quantityPassRate = totalAssessed > 0 ? this.stats.round2((quantityPassed / totalAssessed) * 100) : null;

    const gradeScaleDistribution = this.buildGradeScaleDistribution(profile, gradeCounts, scores.length);

    const participationRate =
      enrolledStudents > 0 ? (participated.length / enrolledStudents) * 100 : null;

    // Gender breakdown
    const femaleScores = participated
      .filter((r) => genderKind(r.student?.gender) === 'female')
      .map((r) => r.finalPercentage)
      .filter((p): p is number => p != null);
    const maleScores = participated
      .filter((r) => genderKind(r.student?.gender) === 'male')
      .map((r) => r.finalPercentage)
      .filter((p): p is number => p != null);
    const gender: GenderAnalysis = {
      available: femaleScores.length + maleScores.length > 0,
      female: { ...this.stats.scoreStats(femaleScores), count: femaleScores.length },
      male: { ...this.stats.scoreStats(maleScores), count: maleScores.length },
      unknown: {
        count: participated.filter((r) => genderKind(r.student?.gender) == null).length,
      },
      gap: this.stats.genderGap(
        this.stats.mean(femaleScores),
        this.stats.mean(maleScores),
        this.stats.passRate(femaleScores),
        this.stats.passRate(maleScores),
      ),
    };

    // Improvement / decline vs previous term
    const { term: prevTerm, results: prevResults } = await this.loadPreviousTermResults(
      assignment,
      termId,
      termStart,
      schoolId,
    );
    const prevScoresByStudent = new Map<string, number>();
    for (const r of prevResults) {
      if (r.finalPercentage != null) prevScoresByStudent.set(r.studentId, r.finalPercentage);
    }
    const improvingStudents: string[] = [];
    const decliningStudents: string[] = [];
    const deltas: number[] = [];
    for (const r of participated) {
      if (r.finalPercentage == null) continue;
      const prev = prevScoresByStudent.get(r.studentId);
      if (prev == null) continue;
      const delta = r.finalPercentage - prev;
      deltas.push(delta);
      if (delta > TREND_SENSITIVITY) improvingStudents.push(r.studentId);
      else if (delta < -TREND_SENSITIVITY) decliningStudents.push(r.studentId);
    }
    const avgDelta = deltas.length ? this.stats.mean(deltas) : null;
    const trend: Trend = this.stats.trendLabel(avgDelta);

    // Competency/coverage evidence available from per-student term summaries
    const studentIds = participated.map((r) => r.studentId);
    const termSummaries = await this.prisma.termSummary.findMany({
      where: { termId, studentId: { in: studentIds }, classId: assignment.classId },
      select: { studentId: true, competencyScores: true },
    });
    const competencyDataPresent = termSummaries.some(
      (t) => t.competencyScores && Object.keys(t.competencyScores as object).length > 0,
    );

    const qualityQuantityScore = participated.length
      ? (scores.filter((s) => s >= 50).length / scores.length) * 100
      : null;

    return {
      assignmentId: assignment.id,
      classId: assignment.classId,
      className: assignment.className,
      subjectId: assignment.subjectId,
      subjectName: assignment.subjectName,
      termId,
      termName,
      academicYearName,
      enrolledStudents,
      assessedStudents: participated.length,
      assessmentsAnalysed: scores.length,
      participationRate: this.stats.round2(participationRate),
      stats: this.stats.scoreStats(scores),
      distribution: this.stats.distribution(scores),
      gradeDistribution: this.stats.gradeDistribution(
        participated.map((r) => ({ score: r.finalPercentage, grade: r.finalGrade })),
      ),
      gender,
      qualityQuantity: this.stats.qualityQuantity(participationRate, qualityQuantityScore),
      improvingStudents,
      decliningStudents,
      trend,
      trendDelta: this.stats.round2(avgDelta),
      atRiskCount: scores.filter((s) => s < 50).length,
      assessmentCompletion: this.stats.round2(participationRate),
      gradingProfile: profile,
      qualityPassRate,
      quantityPassRate,
      qualityPassed,
      quantityPassed,
      gradeScaleDistribution,
    } as AssignmentAnalytics;
  }

  async getAssignmentsAnalytics(
    contextUserId: string,
    schoolId: string,
    term: { id: string; name: string; startDate: Date },
    academicYearName: string,
  ): Promise<AssignmentAnalytics[]> {
    const termRecord = await this.prisma.term.findUnique({
      where: { id: term.id },
      include: { academicYear: true },
    });
    const assignments = await this.getAssignments(contextUserId, schoolId, termRecord?.academicYearId);
    // Pre-resolve grading profiles for all classes in this assignment set
    const classIds = [...new Set(assignments.map((a) => a.classId))];
    const profiles = await resolveGradingProfiles(this.prisma, classIds, schoolId);
    const out = await Promise.all(
      assignments.map(async (assignment) => {
        try {
          return await this.buildAssignmentAnalytics(
            assignment,
            term.id,
            term.name,
            term.startDate,
            termRecord?.academicYear?.name || academicYearName,
            schoolId,
            profiles,
          );
        } catch (err) {
          this.logger.warn(
            `Assignment analytics failed for ${assignment.className}/${assignment.subjectName}: ${(err as Error).message}`,
          );
          return null;
        }
      }),
    );
    return out.filter((a): a is AssignmentAnalytics => a != null);
  }

  // -------------------------------------------------------------------------
  // Teacher summary
  // -------------------------------------------------------------------------

  async buildTeacherSummary(
    context: TeacherContext,
    assignmentAnalytics: AssignmentAnalytics[],
    term: { id: string; name: string } | null,
    academicYearName: string | null,
  ): Promise<TeacherSummary> {
    const withData = assignmentAnalytics.filter((a) => a.stats.count > 0);

    const weightedAverage =
      withData.length > 0
        ? this.stats.round2(
            withData.reduce((sum, a) => sum + (a.stats.average ?? 0), 0) / withData.length,
          )
        : null;

    const passRates = withData.map((a) => a.stats.passRate).filter((p): p is number => p != null);
    const overallPassRate =
      passRates.length > 0
        ? this.stats.round2(passRates.reduce((a, b) => a + b, 0) / passRates.length)
        : null;

    // Strongest / weakest subject (average of its class averages)
    const bySubject = new Map<string, { subjectName: string; averages: number[] }>();
    for (const a of withData) {
      if (!bySubject.has(a.subjectId)) {
        bySubject.set(a.subjectId, { subjectName: a.subjectName, averages: [] });
      }
      if (a.stats.average != null) bySubject.get(a.subjectId)!.averages.push(a.stats.average);
    }
    let strongestSubject: { subjectName: string; average: number | null } | null = null;
    let weakestSubject: { subjectName: string; average: number | null } | null = null;
    for (const entry of bySubject.values()) {
      const avg = entry.averages.length ? this.stats.mean(entry.averages) : null;
      if (avg == null) continue;
      if (!strongestSubject || avg > (strongestSubject.average ?? 0)) {
        strongestSubject = { subjectName: entry.subjectName, average: this.stats.round2(avg) };
      }
      if (!weakestSubject || avg < (weakestSubject.average ?? 0)) {
        weakestSubject = { subjectName: entry.subjectName, average: this.stats.round2(avg) };
      }
    }

    const scored = assignmentAnalytics.filter((a) => a.stats.average != null);
    const highest = scored.length
      ? scored.reduce((max, a) => (a.stats.average! > (max.stats.average ?? 0) ? a : max), scored[0])
      : null;
    const lowest = scored.length
      ? scored.reduce((min, a) => (a.stats.average! < (min.stats.average ?? 0) ? a : min), scored[0])
      : null;

    const improvingStudents = new Set<string>();
    const decliningStudents = new Set<string>();
    for (const a of assignmentAnalytics) {
      a.improvingStudents.forEach((id) => improvingStudents.add(id));
      a.decliningStudents.forEach((id) => decliningStudents.add(id));
    }

    const gaps = assignmentAnalytics
      .filter((a) => a.gender.available && a.gender.gap.averageGap != null)
      .map((a) => a.gender.gap.averageGap as number);
    const genderGap = gaps.length > 0 ? this.stats.round2(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null;
    const femaleAverages = assignmentAnalytics
      .filter((a) => a.gender.available && a.gender.female.average != null)
      .map((a) => a.gender.female.average as number);
    const maleAverages = assignmentAnalytics
      .filter((a) => a.gender.available && a.gender.male.average != null)
      .map((a) => a.gender.male.average as number);
    const genderGapClassification = genderGap != null
      ? this.stats.genderGap(
          this.stats.mean(femaleAverages),
          this.stats.mean(maleAverages),
          null,
          null,
        ).classification
      : 'INSUFFICIENT_DATA';

    const totalAssessed = assignmentAnalytics.reduce((sum, a) => sum + a.stats.count, 0);
    const performanceIndicators = {
      improvingRatio: this.stats.round2(totalAssessed ? improvingStudents.size / totalAssessed : null),
      decliningRatio: this.stats.round2(totalAssessed ? decliningStudents.size / totalAssessed : null),
      highPerformers: assignmentAnalytics.reduce(
        (sum, a) => sum + (a.distribution.find((d) => d.label === '75-100%')?.count || 0),
        0,
      ),
      lowPerformers: assignmentAnalytics.reduce(
        (sum, a) => sum + (a.distribution.find((d) => d.label === '0-39%')?.count || 0),
        0,
      ),
    };

    // Quality/Quantity aggregation across all assignments
    const assessedRows = assignmentAnalytics.filter((a) => a.stats.count > 0);
    const totalGraded = assessedRows.reduce((sum, a) => sum + a.stats.count, 0);
    const totalQualityPassed = assessedRows.reduce((sum, a) => sum + a.qualityPassed, 0);
    const totalQuantityPassed = assessedRows.reduce((sum, a) => sum + a.quantityPassed, 0);
    const overallQualityPassRate = totalGraded > 0 ? this.stats.round2((totalQualityPassed / totalGraded) * 100) : null;
    const overallQuantityPassRate = totalGraded > 0 ? this.stats.round2((totalQuantityPassed / totalGraded) * 100) : null;

    // Grade distribution grouped per grading system — classes that use
    // fundamentally different scales (e.g. ECZ Forms vs CBC Grades 1-9) must
    // never be blended into one chart, so each system gets its own block.
    const uniqueProfiles = new Map<string, ClassGradingProfile>();
    for (const a of assignmentAnalytics) {
      const key = a.gradingProfile.systemId || a.gradingProfile.systemName;
      if (!uniqueProfiles.has(key)) uniqueProfiles.set(key, a.gradingProfile);
    }
    const systemGroups = new Map<string, AssignmentAnalytics[]>();
    for (const a of assignmentAnalytics) {
      const key = a.gradingProfile.systemId || a.gradingProfile.systemName;
      const group = systemGroups.get(key) || [];
      group.push(a);
      systemGroups.set(key, group);
    }
    const gradeDistributions: TeacherGradeDistributionBlock[] = Array.from(systemGroups.entries()).map(
      ([key, rows]) => {
        const profile = rows[0].gradingProfile;
        const gradeCounts = new Map<string, GradeCountBucket>();
        for (const r of rows) {
          for (const d of r.gradeScaleDistribution) {
            const bucket = gradeCounts.get(d.grade) || { count: 0, males: 0, females: 0, unknown: 0 };
            bucket.count += d.count || 0;
            bucket.males += d.males || 0;
            bucket.females += d.females || 0;
            bucket.unknown += d.unknown || 0;
            gradeCounts.set(d.grade, bucket);
          }
        }
        const totalAssessed = rows.reduce((sum, r) => sum + (r.stats?.count || 0), 0);
        const distribution = this.buildGradeScaleDistribution(profile, gradeCounts, totalAssessed);
        return {
          systemId: profile.systemId ?? null,
          systemName: profile.systemName || key,
          source: profile.source ?? null,
          grades: distribution.map((d) => d.grade),
          qualityBands: profile.qualityBands,
          quantityBands: profile.quantityBands,
          totalAssessed,
          distribution,
        };
      },
    );
    // Present the system with the most assessed learners first.
    gradeDistributions.sort((a, b) => b.totalAssessed - a.totalAssessed);
    // Legacy single-series field: the primary system only (never a blend).
    const gradeDistribution: GradeDistribution[] =
      (gradeDistributions.find((s) => s.totalAssessed > 0) || gradeDistributions[0])?.distribution || [];

    return {
      teacher: context,
      academicYear: academicYearName,
      term,
      examType: 'END_TERM',
      assignments: [],
      classesCount: new Set(assignmentAnalytics.map((a) => a.classId)).size,
      subjectsCount: new Set(assignmentAnalytics.map((a) => a.subjectId)).size,
      classesWithData: new Set(assignmentAnalytics.filter((a) => (a.stats?.count ?? 0) > 0).map((a) => a.classId)).size,
      subjectsWithData: new Set(assignmentAnalytics.filter((a) => (a.stats?.count ?? 0) > 0).map((a) => a.subjectId)).size,
      totalStudentsTaught: assignmentAnalytics.reduce((sum, a) => sum + a.enrolledStudents, 0),
      assessmentsAnalysed: assignmentAnalytics.reduce((sum, a) => sum + a.stats.count, 0),
      overallAverage: weightedAverage,
      overallPassRate,
      highestClassAverage: highest
        ? { className: highest.className, subjectName: highest.subjectName, average: highest.stats.average as number }
        : null,
      lowestClassAverage: lowest
        ? { className: lowest.className, subjectName: lowest.subjectName, average: lowest.stats.average as number }
        : null,
      strongestSubject,
      weakestSubject,
      strongestCompetency: null,
      weakestCompetency: null,
      studentsRequiringIntervention: assignmentAnalytics.reduce((sum, a) => sum + a.atRiskCount, 0),
      studentsAtRisk: assignmentAnalytics.reduce(
        (sum, a) => sum + (a.distribution.find((d) => d.label === '0-39%')?.count || 0),
        0,
      ),
      genderGap,
      genderGapClassification,
      performanceIndicators,
      overallQualityPassRate,
      overallQuantityPassRate,
      qualityPassed: totalQualityPassed,
      quantityPassed: totalQuantityPassed,
      assessedForGrading: totalGraded,
      gradingProfiles: Array.from(uniqueProfiles.values()),
      gradeDistribution,
      gradeDistributions,
      lastUpdated: new Date().toISOString(),
      dataPeriod: term ? `${term.name} ${academicYearName || ''}`.trim() : 'No active term',
    };
  }

  // -------------------------------------------------------------------------
  // Class / subject / historical aggregates
  // -------------------------------------------------------------------------

  async getClassAnalytics(
    context: TeacherContext,
    term: { id: string; name: string; startDate: Date },
    academicYearName: string,
    precomputedAnalytics?: AssignmentAnalytics[],
  ) {
    const analytics = precomputedAnalytics ?? await this.getAssignmentsAnalytics(context.userId, context.schoolId, term, academicYearName);
    const byClass = new Map<string, AssignmentAnalytics[]>();
    for (const a of analytics) {
      if (!byClass.has(a.classId)) byClass.set(a.classId, []);
      byClass.get(a.classId)!.push(a);
    }
    return Array.from(byClass.entries()).map(([classId, rows]) => {
      const averages = rows.map((r) => r.stats.average).filter((v): v is number => v != null);
      const passRates = rows.map((r) => r.stats.passRate).filter((v): v is number => v != null);
      const gapValues = rows.map((r) => r.gender.gap.averageGap).filter((v): v is number => v != null);

      // Quality/Quantity aggregation across subjects in this class
      const assessedRows = rows.filter((r) => r.stats.count > 0);
      const totalAssessed = assessedRows.reduce((sum, r) => sum + (r.stats?.count || 0), 0);
      const totalQualityPassed = assessedRows.reduce((sum, r) => sum + r.qualityPassed, 0);
      const totalQuantityPassed = assessedRows.reduce((sum, r) => sum + r.quantityPassed, 0);
      const qualityPassRate = totalAssessed > 0 ? this.stats.round2((totalQualityPassed / totalAssessed) * 100) : null;
      const quantityPassRate = totalAssessed > 0 ? this.stats.round2((totalQuantityPassed / totalAssessed) * 100) : null;

      // Fail % for this class: re-weight failed assessments across all subjects
      const assessedCount = rows.reduce((sum, r) => sum + (r.stats?.count || 0), 0);
      const failedCount = rows.reduce(
        (sum, r) => sum + ((r.stats?.count || 0) * (r.stats?.failRate ?? 0)) / 100,
        0,
      );
      const failRate = assessedCount > 0 ? this.stats.round2((failedCount / assessedCount) * 100) : null;
      const atRiskCount = rows.reduce((sum, r) => sum + (r.atRiskCount || 0), 0);

      // Grade distribution: merge across rows (same grading system within a class)
      const gradeCounts = new Map<string, GradeCountBucket>();
      for (const r of rows) {
        for (const d of r.gradeScaleDistribution) {
          const bucket = gradeCounts.get(d.grade) || { count: 0, males: 0, females: 0, unknown: 0 };
          bucket.count += d.count || 0;
          bucket.males += d.males || 0;
          bucket.females += d.females || 0;
          bucket.unknown += d.unknown || 0;
          gradeCounts.set(d.grade, bucket);
        }
      }
      const profile = rows[0]?.gradingProfile;
      const gradeScaleDistribution = this.buildGradeScaleDistribution(profile, gradeCounts, totalAssessed);

      return {
        classId,
        className: rows[0].className,
        subjects: rows.map((r) => r.subjectName),
        studentCount: rows.reduce((sum, r) => sum + r.enrolledStudents, 0),
        assessedCount,
        average: averages.length ? this.stats.round2(this.stats.mean(averages)) : null,
        passRate: passRates.length ? this.stats.round2(this.stats.mean(passRates)) : null,
        failRate,
        atRiskCount,
        trend: this.stats.trendLabel(
          rows.reduce((sum, r) => sum + (r.trendDelta ?? 0), 0) / (rows.length || 1),
        ),
        genderGap: gapValues.length ? this.stats.round2(this.stats.mean(gapValues)) : null,
        qualityPassRate,
        quantityPassRate,
        gradingProfile: profile || null,
        gradeScaleDistribution,
        assignmentDetails: rows,
      };
    });
  }

  async getSubjectAnalytics(
    context: TeacherContext,
    term: { id: string; name: string; startDate: Date },
    academicYearName: string,
    precomputedAnalytics?: AssignmentAnalytics[],
  ) {
    const analytics = precomputedAnalytics ?? await this.getAssignmentsAnalytics(context.userId, context.schoolId, term, academicYearName);
    const bySubject = new Map<string, AssignmentAnalytics[]>();
    for (const a of analytics) {
      if (!bySubject.has(a.subjectId)) bySubject.set(a.subjectId, []);
      bySubject.get(a.subjectId)!.push(a);
    }
    return Array.from(bySubject.entries()).map(([subjectId, rows]) => {
      const averages = rows.map((r) => r.stats.average).filter((v): v is number => v != null);
      const passRates = rows.map((r) => r.stats.passRate).filter((v): v is number => v != null);
      const sorted = [...rows].sort((a, b) => (b.stats.average ?? 0) - (a.stats.average ?? 0));
      return {
        subjectId,
        subjectName: rows[0].subjectName,
        classesCount: rows.length,
        totalLearners: rows.reduce((sum, r) => sum + r.enrolledStudents, 0),
        overallAverage: averages.length ? this.stats.round2(this.stats.mean(averages)) : null,
        overallPassRate: passRates.length ? this.stats.round2(this.stats.mean(passRates)) : null,
        highestPerformingClass: sorted[0]
          ? { className: sorted[0].className, average: sorted[0].stats.average }
          : null,
        lowestPerformingClass: sorted.length
          ? { className: sorted[sorted.length - 1].className, average: sorted[sorted.length - 1].stats.average }
          : null,
        classBreakdown: rows.map((r) => ({
          className: r.className,
          average: r.stats.average,
          passRate: r.stats.passRate,
          studentCount: r.stats.count,
        })),
      };
    });
  }

  async getHistoricalPoints(
    context: TeacherContext,
    term: { id: string },
    schoolId: string,
  ): Promise<HistoricalPoint[]> {
    const termRecord = await this.prisma.term.findUnique({
      where: { id: term.id },
      include: { academicYear: true },
    });
    if (!termRecord) return [];
    const assignments = await this.getAssignments(context.userId, schoolId, termRecord.academicYearId);
    if (assignments.length === 0) return [];

    const terms = await this.prisma.term.findMany({
      where: { academicYearId: termRecord.academicYearId },
      orderBy: { startDate: 'asc' },
      select: { id: true, name: true, startDate: true, academicYear: { select: { name: true } } },
    });

    const points: HistoricalPoint[] = [];
    for (const t of terms) {
      const perAssignment = await Promise.all(
        assignments.map(async (a) => {
          const rows = await this.loadResultsForAssignment(a, t.id, schoolId);
          const scores = rows
            .filter((r) => !r.isAbsent && r.finalPercentage != null)
            .map((r) => r.finalPercentage as number);
          return { avg: this.stats.mean(scores), pass: this.stats.passRate(scores), count: scores.length };
        }),
      );
      const withData = perAssignment.filter((p) => p.count > 0);
      if (withData.length === 0) continue;
      points.push({
        termId: t.id,
        termName: t.name,
        academicYearName: t.academicYear.name,
        average: this.stats.round2(withData.reduce((s, p) => s + (p.avg ?? 0), 0) / withData.length),
        passRate: this.stats.round2(withData.reduce((s, p) => s + (p.pass ?? 0), 0) / withData.length),
        count: withData.reduce((s, p) => s + p.count, 0),
        isCurrent: t.id === term.id,
      });
    }
    return points;
  }

  // -------------------------------------------------------------------------
  // Competency analysis
  // -------------------------------------------------------------------------

  async getCompetencyAnalysis(
    context: TeacherContext,
    term: { id: string },
    academicYearName: string,
    precomputedAnalytics?: AssignmentAnalytics[],
  ): Promise<CompetencyAnalysis> {
    const analytics = precomputedAnalytics ?? await this.getAssignmentsAnalytics(context.userId, context.schoolId, term as any, academicYearName);
    const rows: CompetencyAnalysis['classCompetency'] = [];
    const perClass = await Promise.all(
      analytics.map(async (a) => {
        const summaries = await this.prisma.termSummary.findMany({
          where: { termId: term.id, classId: a.classId },
          select: { studentId: true, competencyScores: true },
        });
        return { a, summaries };
      }),
    );
    for (const { a, summaries } of perClass) {
      for (const s of summaries) {
        const data = s.competencyScores as Record<string, number> | null;
        if (!data || typeof data !== 'object') continue;
        for (const [name, value] of Object.entries(data)) {
          if (typeof value !== 'number') continue;
          rows.push({
            classId: a.classId,
            className: a.className,
            subjectId: a.subjectId,
            subjectName: a.subjectName,
            competencyName: name,
            averageMastery: this.stats.round2(value),
            affectedStudents: 1,
            affectedPercentage: a.enrolledStudents ? this.stats.round2((1 / a.enrolledStudents) * 100) : null,
            trend: 'INSUFFICIENT_DATA' as const,
            status: value >= 75 ? 'MASTERED' : value >= 50 ? 'DEVELOPING' : value >= 40 ? 'WEAK' : 'CRITICAL',
          });
        }
      }
    }

    if (rows.length === 0) {
      return {
        available: false,
        source: null,
        dataRequired:
          'Competency-level scores are not yet recorded for these classes. Record learning-area or competency assessments so mastery analysis can be produced for each competency/topic.',
        classCompetency: [],
        weakestCompetency: null,
        strongestCompetency: null,
      };
    }

    const grouped = new Map<string, CompetencyAnalysis['classCompetency']>();
    for (const r of rows) {
      const key = `${r.subjectId}:${r.competencyName}`;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(r);
    }
    const classCompetency = Array.from(grouped.entries()).map(([, list]) => {
      const avg = this.stats.mean(list.map((l) => l.averageMastery ?? 0));
      return {
        ...list[0],
        averageMastery: this.stats.round2(avg),
        affectedStudents: list.length,
        status:
          (avg ?? 0) >= 75
            ? ('MASTERED' as const)
            : (avg ?? 0) >= 50
              ? ('DEVELOPING' as const)
              : (avg ?? 0) >= 40
                ? ('WEAK' as const)
                : ('CRITICAL' as const),
      };
    });

    const sorted = [...classCompetency].sort((a, b) => (b.averageMastery ?? 0) - (a.averageMastery ?? 0));
    return {
      available: true,
      source: 'term-summary-competency-scores',
      dataRequired: null,
      classCompetency,
      weakestCompetency: sorted.length ? { name: sorted[sorted.length - 1].competencyName, averageMastery: sorted[sorted.length - 1].averageMastery, className: sorted[sorted.length - 1].className } : null,
      strongestCompetency: sorted.length ? { name: sorted[0].competencyName, averageMastery: sorted[0].averageMastery, className: sorted[0].className } : null,
    };
  }

  // -------------------------------------------------------------------------
  // Student risk engine
  // -------------------------------------------------------------------------

  async getStudentsAtRisk(
    context: TeacherContext,
    term: { id: string; name: string; startDate: Date },
    academicYearName: string,
    precomputedAnalytics?: AssignmentAnalytics[],
  ): Promise<StudentRiskSummary[]> {
    const analytics = precomputedAnalytics ?? await this.getAssignmentsAnalytics(context.userId, context.schoolId, term, academicYearName);
    const out: StudentRiskSummary[] = [];
    const seen = new Map<string, StudentRiskSummary>();

    // Pre-resolve grading profiles for all classes
    const classIds = [...new Set(analytics.map((a) => a.classId))];
    const profiles = await resolveGradingProfiles(this.prisma, classIds, context.schoolId);

    const perAssignment = await Promise.all(
      analytics.map(async (a) => {
        const ref = this.toAssignmentRef(a);
        const results = await this.loadResultsForAssignment(ref, term.id, context.schoolId);
        const prev = await this.loadPreviousTermResults(ref, term.id, term.startDate, context.schoolId);
        return { a, results, prev: prev.results };
      }),
    );

    for (const { a, results, prev } of perAssignment) {
      const prevMap = new Map<string, number>();
      for (const r of prev) {
        if (r.finalPercentage != null) prevMap.set(r.studentId, r.finalPercentage);
      }
      const profile = profiles.get(a.classId);

      for (const r of results) {
        if (r.isAbsent || r.finalPercentage == null) continue;
        const studentId = r.studentId;
        const score = r.finalPercentage;
        const prevScore = prevMap.get(studentId);
        const delta = prevScore != null ? score - prevScore : null;
        const priorFailed = prevScore != null && prevScore < 50;

        // Grade-scale-based quality/quantity for this student's result
        let grade: string | null = r.finalGrade || null;
        let points: number | null = r.points;
        if (profile) {
          const scale = profile.gradeBreakdown.find(
            (s) => score >= s.minScore && score <= s.maxScore,
          );
          if (scale) {
            grade = scale.grade;
            points = scale.points;
          }
        }
        const qualityPassed = profile ? bandIncludes(profile.qualityBands, grade, points) : null;
        const quantityPassed = profile ? bandIncludes(profile.quantityBands, grade, points) : null;

        const flags: string[] = [];
        let riskLevel: StudentRiskSummary['riskLevel'] = 'STABLE';
        if (score < 40) {
          riskLevel = 'HIGH';
          flags.push('failure below 40%');
        } else if (score < 50) {
          riskLevel = score < 50 && delta != null && delta < -10 ? 'HIGH' : 'MODERATE';
          flags.push('below the pass threshold');
        }
        if (delta != null && delta < -10) {
          if (riskLevel !== 'HIGH') riskLevel = 'MODERATE';
          flags.push(`decline of ${Math.abs(delta).toFixed(0)} points`);
        }
        if (priorFailed && score < 50) {
          riskLevel = 'HIGH';
          flags.push('repeated failure');
        }
        if (qualityPassed === false) flags.push('below quality band');
        if (quantityPassed === false) flags.push('below quantity band');
        if (riskLevel === 'STABLE') {
          // only report learners who actually require attention
          continue;
        }

        const intervention = this.studentSpecificIntervention(a.subjectName, score, grade, points, flags, profile);

        const existing = seen.get(studentId);
        if (existing) {
          if (delta != null && existing.trendDelta == null) {
            existing.trendDelta = this.stats.round2(delta);
            existing.trend = this.stats.trendLabel(delta);
          }
          if (score < (existing.currentAverage ?? Infinity)) existing.currentAverage = this.stats.round2(score);
          for (const f of flags) if (!existing.flags.includes(f)) existing.flags.push(f);
          if (riskLevel === 'HIGH') existing.riskLevel = 'HIGH';
          else if (existing.riskLevel !== 'HIGH' && riskLevel === 'MODERATE') existing.riskLevel = 'MODERATE';
          // keep first assigned subject/grade for the summary row
          continue;
        }

        const summary: StudentRiskSummary = {
          studentId,
          studentName: r.student ? `${r.student.firstName} ${r.student.lastName}` : 'Student',
          admissionNumber: r.student?.admissionNumber || null,
          className: a.className,
          gender: r.student?.gender || null,
          photoUrl: r.student?.photoUrl || null,
          currentAverage: this.stats.round2(score),
          passFailStatus: score < 50 ? 'FAIL' : 'PASS',
          weakestCompetency: null,
          trend: delta != null ? this.stats.trendLabel(delta) : 'INSUFFICIENT_DATA',
          trendDelta: delta != null ? this.stats.round2(delta) : null,
          attendanceRate: null,
          riskLevel,
          flags,
          recommendedIntervention: intervention,
          subjectName: a.subjectName,
          grade,
          points: points != null ? this.stats.round2(points) : null,
          qualityPassed,
          quantityPassed,
          gradingSystemName: profile?.systemName || null,
        };
        seen.set(studentId, summary);
        out.push(summary);
      }
    }

    const rank = { HIGH: 0, MODERATE: 1, STABLE: 2 } as const;
    return out.sort(
      (x, y) => rank[x.riskLevel] - rank[y.riskLevel] || (y.currentAverage ?? 0) - (x.currentAverage ?? 0),
    );
  }

  private studentSpecificIntervention(
    subjectName: string,
    score: number,
    grade: string | null,
    points: number | null,
    flags: string[],
    profile?: ClassGradingProfile | null,
  ): string {
    const subjectLower = subjectName.toLowerCase();
    const hasDecline = flags.some((f) => f.startsWith('decline'));
    const hasRepeated = flags.includes('repeated failure');
    const belowQuality = flags.includes('below quality band');
    const belowQuantity = flags.includes('below quantity band');

    const scoreText = `${score.toFixed(1)}%${grade ? ` (grade ${grade})` : ''}`;

    // Identify the specific failing area
    const failingAreas: string[] = [];
    if (score < 40) failingAreas.push('critical score');
    else if (score < 50) failingAreas.push('below pass threshold');
    if (belowQuality) failingAreas.push(`quality band (${profile?.qualityBands.description || 'not met'})`);
    if (belowQuantity) failingAreas.push(`quantity band (${profile?.quantityBands.description || 'not met'})`);
    if (hasDecline) failingAreas.push('significant decline');
    if (hasRepeated) failingAreas.push('persistent underperformance');

    const areaText = failingAreas.length > 0 ? ` due to ${failingAreas.join(' and ')}` : '';

    if (/math|physics|chemistry|science|biology/.test(subjectLower)) {
      const base = score < 40
        ? `small-group diagnostic intervention for ${subjectName}: score is ${scoreText}${areaText}`
        : `targeted support for ${subjectName}: score is ${scoreText}${areaText}`;
      return `${base}. Assign a diagnostic pre-test to isolate weak topics, pair with a peer tutor, and re-assess within two weeks to measure improvement.`;
    }
    if (/english|language|literature/.test(subjectLower)) {
      const base = score < 40
        ? `small-group remedial for ${subjectName}: score is ${scoreText}${areaText}`
        : `focused practice for ${subjectName}: score is ${scoreText}${areaText}`;
      return `${base}. Use structured writing templates, guided reading comprehension exercises and vocabulary drills; reassess within two weeks.`;
    }
    return `Provide individualised support for ${subjectName}: score is ${scoreText}${areaText}. Develop a personalised improvement plan with weekly check-ins and specific learning targets; reassess within two weeks.`;
  }

  // -------------------------------------------------------------------------
  // Teaching load
  // -------------------------------------------------------------------------

  async getTeachingLoad(
    context: TeacherContext,
    termId: string,
    academicYearId?: string,
  ): Promise<TeachingLoad> {
    const assignments = await this.getAssignments(context.userId, context.schoolId, academicYearId);
    const perClass = await Promise.all(
      assignments.map(async (a) => {
        const rows = await this.prisma.computedResult.findMany({
          where: {
            classId: a.classId,
            subjectId: a.subjectId,
            termId,
            schoolId: context.schoolId,
            status: { in: COMPUTED_STATUSES },
            student: { status: 'ACTIVE' },
          },
          select: { id: true },
        });
        const enrolled = await this.prisma.enrollment.count({
          where: { classId: a.classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
        });
        return {
          className: a.className,
          subjectName: a.subjectName,
          expected: enrolled,
          entered: rows.length,
        };
      }),
    );
    const totalStudents = perClass.reduce((s, p) => s + p.expected, 0);
    const totalAssessments = perClass.reduce((s, p) => s + p.entered, 0);
    const assessmentsPerClass = perClass;
    const expectedTotal = perClass.reduce((s, p) => s + p.expected, 0);
    return {
      subjectsTaught: [...new Set(assignments.map((a) => a.subjectName))],
      classesTaught: [...new Set(assignments.map((a) => a.className))],
      totalStudents,
      totalAssessments,
      competencyCoverage: null,
      resultCompletion: expectedTotal
        ? this.stats.round2((assessmentsPerClass.reduce((s, p) => s + p.entered, 0) / expectedTotal) * 100)
        : null,
      assessmentsPerClass,
    };
  }

  // -------------------------------------------------------------------------
  // Attendance + performance correlation
  // -------------------------------------------------------------------------

  async getAttendanceCorrelation(
    context: TeacherContext,
    term: { id: string; startDate: Date; endDate?: Date | null },
    precomputedAnalytics?: AssignmentAnalytics[],
  ) {
    const analytics = precomputedAnalytics ?? await this.getAssignmentsAnalytics(context.userId, context.schoolId, term as any, '');
    const studentRates = new Map<string, { rate: number; score: number }>();
    const perAssignment = await Promise.all(
      analytics.map(async (a) => {
        const ref = this.toAssignmentRef(a);
        const results = await this.loadResultsForAssignment(ref, term.id, context.schoolId);
        const participants = results.filter((r) => !r.isAbsent);
        const studentsWithScores = participants.filter((r) => r.finalPercentage != null).map((r) => r.studentId);
        if (studentsWithScores.length === 0) return { a, participants: [] as ComputedResultRow[], attendances: [] as any[] };
        const attendances = await this.prisma.attendance.findMany({
          where: {
            studentId: { in: studentsWithScores },
            date: term.startDate
              ? {
                  gte: new Date(term.startDate),
                  ...(term.endDate ? { lte: new Date(term.endDate) } : {}),
                }
              : undefined,
          },
          select: { studentId: true, status: true },
        });
        return { a, participants, attendances };
      }),
    );
    for (const { a, participants, attendances } of perAssignment) {
      const counts = new Map<string, { total: number; present: number }>();
      for (const at of attendances) {
        if (!counts.has(at.studentId)) counts.set(at.studentId, { total: 0, present: 0 });
        const c = counts.get(at.studentId)!;
        c.total++;
        if (['PRESENT', 'LATE', 'ACTIVITY', 'PARTIAL_ATTENDANCE'].includes(at.status)) c.present++;
      }
      for (const r of participants) {
        if (r.finalPercentage == null) continue;
        const c = counts.get(r.studentId);
        if (!c || c.total === 0) continue;
        const rate = (c.present / c.total) * 100;
        const existing = studentRates.get(r.studentId);
        studentRates.set(r.studentId, {
          rate: existing ? (existing.rate + rate) / 2 : rate,
          score: existing ? Math.max(existing.score, r.finalPercentage) : r.finalPercentage,
        });
      }
    }

    const pairs = Array.from(studentRates.values());
    if (pairs.length < 3) {
      return {
        available: false,
        dataRequired:
          'At least 3 students with both attendance records and results are needed to examine an attendance–performance relationship.',
        correlation: null,
        sampleSize: pairs.length,
        highAttendanceAverage: null,
        lowAttendanceAverage: null,
        interpretation: null,
      };
    }

    const meanRate = this.stats.mean(pairs.map((p) => p.rate)) ?? 0;
    const meanScore = this.stats.mean(pairs.map((p) => p.score)) ?? 0;
    const cov = pairs.reduce((s, p) => s + (p.rate - meanRate) * (p.score - meanScore), 0);
    const sdRate = this.stats.stdDev(pairs.map((p) => p.rate)) ?? 1;
    const sdScore = this.stats.stdDev(pairs.map((p) => p.score)) ?? 1;
    const correlation = sdRate > 0 && sdScore > 0 ? cov / (pairs.length * sdRate * sdScore) : null;

    const sortedRates = [...pairs.map((p) => p.rate)].sort((a, b) => a - b);
    const cut = Math.max(1, Math.floor(pairs.length / 3));
    const lowGroup = pairs.filter((p) => p.rate <= sortedRates[cut - 1]);
    const highGroup = pairs.filter((p) => p.rate >= sortedRates[sortedRates.length - cut]);

    return {
      available: true,
      dataRequired: null,
      correlation: correlation != null ? this.stats.round(correlation, 3) : null,
      sampleSize: pairs.length,
      highAttendanceAverage: this.stats.round2(this.stats.mean(highGroup.map((p) => p.score))),
      lowAttendanceAverage: this.stats.round2(this.stats.mean(lowGroup.map((p) => p.score))),
      interpretation:
        correlation == null
          ? 'The attendance–performance relationship could not be quantified for this cohort.'
          : correlation > 0.15
            ? 'Students with lower attendance also show lower average performance in this cohort. This is a correlated observation, not evidence of causation.'
            : correlation < -0.15
              ? 'The relationship between attendance and performance appears weak or inverted in this cohort — performance is not tightly linked to attendance for the students assessed.'
              : 'No meaningful attendance–performance relationship was detected for this cohort.',
    };
  }

  // -------------------------------------------------------------------------
  // Consolidated overview
  // -------------------------------------------------------------------------

  async getOverview(reqUser: any, termId?: string) {
    const context = await this.resolveContext(reqUser);
    const cycle = await this.resolveAcademicCycle(context.schoolId, termId);
    if (!cycle.term) {
      return {
        context,
        summary: null,
        assignments: [],
        classes: [],
        subjects: [],
        competency: {
          available: false,
          source: null,
          dataRequired: 'No active term. Set a current academic year and term.',
          classCompetency: [],
          weakestCompetency: null,
          strongestCompetency: null,
        },
        atRisk: [],
        trends: [],
        attendance: { available: false, dataRequired: 'No active term.' },
        load: null,
        lastUpdated: new Date().toISOString(),
      };
    }
    const term = cycle.term;
    const yearName = term.academicYear?.name || '';
    const allAnalytics = await this.getAssignmentsAnalytics(context.userId, context.schoolId, term, yearName);
    // Only classes/subjects with entered and published (computed) results are presented.
    // Assigned class/subject counts remain available via summary.classesCount/subjectsCount.
    const analytics = allAnalytics.filter((a) => (a.stats?.count ?? 0) > 0);
    const summary = await this.buildTeacherSummary(
      context,
      allAnalytics,
      { id: term.id, name: term.name },
      yearName,
    );
    summary.assignments = await this.getAssignments(context.userId, context.schoolId, term.academicYearId);

    const [classes, subjects, competency, atRisk, trends, attendance, load] = await Promise.all([
      this.getClassAnalytics(context, term, yearName, analytics),
      this.getSubjectAnalytics(context, term, yearName, analytics),
      this.getCompetencyAnalysis(context, term, yearName, analytics),
      this.getStudentsAtRisk(context, term, yearName, analytics),
      this.getHistoricalPoints(context, { id: term.id }, context.schoolId),
      this.getAttendanceCorrelation(context, term, analytics),
      this.getTeachingLoad(context, term.id, term.academicYearId),
    ]);
    summary.strongestCompetency = competency.strongestCompetency?.name || null;
    summary.weakestCompetency = competency.weakestCompetency?.name || null;
    summary.studentsRequiringIntervention = atRisk.filter((s) => s.riskLevel !== 'STABLE').length;
    summary.studentsAtRisk = atRisk.filter((s) => s.riskLevel === 'HIGH').length;

    return {
      context,
      summary,
      assignments: analytics,
      classes,
      subjects,
      competency,
      atRisk,
      trends,
      attendance,
      load,
      lastUpdated: summary.lastUpdated,
    };
  }

  // -------------------------------------------------------------------------
  // Report data (used by report engine + template placeholder system)
  // -------------------------------------------------------------------------

  async getReportData(reqUser: any, opts?: { termId?: string; examType?: string }): Promise<TeacherReportData> {
    const context = await this.resolveContext(reqUser);
    const cycle = await this.resolveAcademicCycle(context.schoolId, opts?.termId);
    const term = cycle.term;
    const school = await this.prisma.school.findUnique({ where: { id: context.schoolId } });

    const overview = term ? await this.getOverview(reqUser, term.id) : null;
    const assignments = term
      ? (await this.getAssignmentsAnalytics(context.userId, context.schoolId, term as any, term.academicYear?.name || '')).filter((a) => (a.stats?.count ?? 0) > 0)
      : [];

    const schoolName = school?.name || 'School';
    const placeholders = {
      '{{teacher_name}}': context.teacherName,
      '{{teacher_photo}}': context.teacherPhoto || '',
      '{{school_name}}': schoolName,
      '{{school_logo}}': school?.logoUrl || school?.logo || '',
      '{{department}}': context.department || '—',
      '{{academic_year}}': term?.academicYear?.name || '—',
      '{{term}}': term?.name || '—',
      '{{exam_type}}': opts?.examType || 'END_TERM',
      '{{subjects_taught}}':
        Array.from(new Set(assignments.map((a) => a.subjectName))).join(', ') || '—',
      '{{classes_taught}}': Array.from(new Set(assignments.map((a) => a.className))).join(', ') || '—',
      '{{student_count}}': String(overview?.summary?.totalStudentsTaught ?? 0),
      '{{overall_average}}':
        overview?.summary?.overallAverage != null ? `${overview.summary.overallAverage}%` : 'Insufficient data',
      '{{overall_pass_rate}}':
        overview?.summary?.overallPassRate != null ? `${overview.summary.overallPassRate}%` : 'Insufficient data',
      '{{gender_gap}}': overview?.summary?.genderGap != null ? String(overview.summary.genderGap) : 'Insufficient data',
      '{{at_risk_students}}': String(overview?.summary?.studentsAtRisk ?? 0),
      '{{strongest_subject}}': overview?.summary?.strongestSubject?.subjectName || '—',
      '{{weakest_subject}}': overview?.summary?.weakestSubject?.subjectName || '—',
      '{{strongest_competency}}': overview?.summary?.strongestCompetency || '—',
      '{{weakest_competency}}': overview?.summary?.weakestCompetency || '—',
    };

    return {
      header: {
        schoolName,
        schoolLogo: school?.logoUrl || school?.logo || null,
        schoolAddress:
          [school?.address, [school?.district, school?.province].filter(Boolean).join(', ')]
            .filter(Boolean)
            .join(', ') || null,
        schoolContact: [school?.phone, school?.email].filter(Boolean).join(' | ') || null,
        title: 'INDIVIDUAL TEACHER TEACHING ANALYSIS & INTELLIGENCE REPORT',
        teacherName: context.teacherName,
        teacherPhoto: context.teacherPhoto,
        department: context.department,
        academicYear: term?.academicYear?.name || null,
        term: term?.name || null,
        examType: opts?.examType || 'END_TERM',
        generatedDate: new Date().toISOString(),
      },
      summary:
        overview?.summary ||
        (await this.buildTeacherSummary(
          context,
          [],
          term ? { id: term.id, name: term.name } : null,
          term?.academicYear?.name || null,
        )),
      assignments,
      competency: overview?.competency || {
        available: false,
        source: null,
        dataRequired: 'No competency data available.',
        classCompetency: [],
        weakestCompetency: null,
        strongestCompetency: null,
      },
      atRisk: overview?.atRisk || [],
      insights: {
        aiUsed: false,
        model: null,
        generatedAt: new Date().toISOString(),
        scope: 'teacher',
        whatIsHappening: '',
        whereIsTheProblem: '',
        howSerious: null,
        whichLearnersAreAffected: [],
        whatMayBeContributing: [],
        supportingEvidence: [],
        recommendedNextSteps: [],
        howToMeasureProgress: [],
        actionPlan: [],
        strengths: [],
        factCheck: [],
        studentInterventions: [],
      },
      placeholders,
      collectionPlaceholders: {
        classes: overview?.classes || [],
        subjects: overview?.subjects || [],
        competencies: overview?.competency?.classCompetency || [],
        students: overview?.atRisk || [],
      },
    };
  }

  /**
   * Dedicated teacher mark schedule — one schedule per assigned class + subject
   * (never combined). Each schedule lists the weighted assessment components
   * (e.g. Test 1 10%, Mid-Term 30%, End of Term 60%) with per-student raw/%
   * entries, the weighted final percentage, grade, points and rank. Records come
   * directly from TermAssessmentConfiguration / StudentAssessmentResult /
   * ComputedResult so they exactly match the Class Teacher's mark schedule and
   * the result tables. Only assignments with computed (entered/published) records
   * are returned.
   */
  async getTeacherMarkSchedules(
    reqUser: any,
    opts?: { termId?: string; examType?: string },
  ) {
    const context = await this.resolveContext(reqUser);
    const cycle = await this.resolveAcademicCycle(context.schoolId, opts?.termId);
    const term = cycle.term;
    if (!term) {
      throw new BadRequestException(
        'No active term found — set a current academic year and term before generating a mark schedule',
      );
    }
    const examType = opts?.examType || 'END_TERM';
    const school = await this.prisma.school.findUnique({
      where: { id: context.schoolId },
      select: { name: true, address: true, phone: true, email: true, logoUrl: true, logo: true },
    });

    const assignments = await this.getAssignments(context.userId, context.schoolId, term.academicYearId);

    const schedules: any[] = [];
    for (const assignment of assignments) {
      const { classId, subjectId } = assignment;

      // Weighted component configuration for this class + subject + term
      const configs = await this.prisma.termAssessmentConfiguration.findMany({
        where: { classId, subjectId, termId: term.id },
        include: {
          assessmentDef: {
            select: {
              id: true,
              name: true,
              code: true,
              category: true,
              contributesToFinal: true,
              sortOrder: true,
            },
          },
        },
        orderBy: [{ sequenceOrder: 'asc' }, { assessmentDef: { sortOrder: 'asc' } }],
      });
      const activeConfigs = configs.filter((c) => c.assessmentDef.contributesToFinal !== false);

      const enrolled = await this.prisma.enrollment.findMany({
        where: { classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
        select: {
          student: {
            select: { id: true, firstName: true, lastName: true, admissionNumber: true, gender: true },
          },
        },
        orderBy: { student: { lastName: 'asc' } },
      });
      const studentIds = enrolled.map((e) => e.student.id);
      if (studentIds.length === 0) continue;

      const componentResults = await this.prisma.studentAssessmentResult.findMany({
        where: { classId, subjectId, termId: term.id, studentId: { in: studentIds } },
        select: {
          studentId: true,
          assessmentDefId: true,
          rawScore: true,
          maxScore: true,
          weightedScore: true,
          percentage: true,
          isAbsent: true,
          status: true,
        },
      });

      const computed = await this.prisma.computedResult.findMany({
        where: {
          classId,
          subjectId,
          termId: term.id,
          schoolId: context.schoolId,
          studentId: { in: studentIds },
        },
        select: {
          studentId: true,
          finalPercentage: true,
          totalRawScore: true,
          finalGrade: true,
          points: true,
          isAbsent: true,
          classRank: true,
          status: true,
        },
      });
      const hasAnyComputed = computed.some((c) => c.finalPercentage != null || c.totalRawScore != null || c.isAbsent);
      if (!hasAnyComputed) continue; // skip assignments without entered/computed results

      const profile = await resolveGradingProfile(this.prisma, classId, context.schoolId);
      const gradeForScore = (score: number) =>
        profile.gradeBreakdown.find((g) => score >= g.minScore && score <= g.maxScore) || null;

      const computedByStudent = new Map(computed.map((c) => [c.studentId, c]));
      const rows = enrolled.map((e) => {
        const student = e.student;
        const cr = computedByStudent.get(student.id);
        const components = activeConfigs.map((cfg) => {
          const sr = componentResults.find(
            (r) => r.assessmentDefId === cfg.assessmentDefId && r.studentId === student.id,
          );
          const isAbsent = sr?.isAbsent ?? false;
          const maxScore = sr?.maxScore ?? cfg.maxScore ?? 100;
          const rawScore = sr?.rawScore ?? null;
          const percentage =
            sr?.percentage ?? (rawScore != null ? this.stats.round2((rawScore / maxScore) * 100) : null);
          return {
            name: cfg.assessmentDef.name,
            code: cfg.assessmentDef.code,
            weightPercentage: cfg.weightPercentage,
            maxScore,
            rawScore,
            percentage,
            weightedScore:
              sr?.weightedScore ??
              (rawScore != null ? this.stats.round2(percentage! * (cfg.weightPercentage / 100)) : null),
            isAbsent,
          };
        });

        // Learners who missed at least one assessment still receive a final %:
        // it is re-based on the assessments they actually wrote (the written
        // weight is renormalised to 100%) rather than showing a dash.
        const written = components.filter((c) => !c.isAbsent && c.percentage != null);
        const missedCount = components.length - written.length;
        const writtenWeight = written.reduce((sum, c) => sum + (c.weightPercentage || 0), 0);
        const earnedWeighted = written.reduce(
          (sum, c) => sum + (c.percentage as number) * ((c.weightPercentage || 0) / 100),
          0,
        );
        const partialFinal =
          writtenWeight > 0 ? this.stats.round2(earnedWeighted / (writtenWeight / 100)) : null;
        const canDerive = !cr?.isAbsent && partialFinal != null;
        const finalPercentage = cr?.isAbsent ? null : cr?.finalPercentage ?? cr?.totalRawScore ?? (canDerive ? partialFinal : null);
        const isPartialFinal = cr?.finalPercentage == null && cr?.totalRawScore == null && canDerive && missedCount > 0;
        const derivedGrade = finalPercentage != null ? gradeForScore(finalPercentage) : null;

        return {
          student: {
            id: student.id,
            firstName: student.firstName,
            lastName: student.lastName,
            admissionNumber: student.admissionNumber,
            gender: student.gender,
          },
          components,
          finalPercentage,
          finalGrade: finalPercentage != null ? cr?.finalGrade ?? derivedGrade?.grade ?? null : null,
          points: finalPercentage != null ? cr?.points ?? derivedGrade?.points ?? null : null,
          isAbsent: cr?.isAbsent ?? false,
          isPartialFinal,
          classRank: cr?.classRank ?? null,
          status: cr?.status ?? null,
        };
      });

      // Rank within this class+subject among scored, non-absent learners
      const ranked = rows
        .filter((r) => r.finalPercentage != null && !r.isAbsent)
        .sort((a, b) => b.finalPercentage! - a.finalPercentage!);
      const rankByStudent = new Map<string, number>();
      ranked.forEach((r, idx) => rankByStudent.set(r.student.id, idx + 1));

      // Mark schedules are listed by rank performance, highest to lowest
      // (best performers first); learners without a final percentage last.
      const orderedRows = [...rows].sort((a, b) => {
        const av = a.finalPercentage;
        const bv = b.finalPercentage;
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        return bv - av;
      });

      schedules.push({
        classId,
        className: assignment.className,
        subjectId,
        subjectName: assignment.subjectName,
        subjectCode: assignment.subjectCode,
        termId: term.id,
        termName: term.name,
        academicYear: term.academicYear?.name || '',
        examType,
        components: activeConfigs.map((cfg) => ({
          name: cfg.assessmentDef.name,
          code: cfg.assessmentDef.code,
          weightPercentage: cfg.weightPercentage,
          maxScore: cfg.maxScore,
        })),
        students: orderedRows.map((r) => ({
          ...r,
          rank: r.finalPercentage != null && !r.isAbsent ? rankByStudent.get(r.student.id) ?? null : null,
        })),
      });
    }

    schedules.sort(
      (a, b) =>
        a.className.localeCompare(b.className) || a.subjectName.localeCompare(b.subjectName),
    );

    return {
      header: {
        schoolName: school?.name || '',
        schoolAddress: school?.address || '',
        schoolPhone: school?.phone || '',
        schoolEmail: school?.email || '',
        schoolLogo: school?.logoUrl || school?.logo || null,
      },
      teacher: {
        id: context.userId,
        name: context.teacherName,
        department: context.department,
      },
      term: { id: term.id, name: term.name, academicYear: term.academicYear?.name || '' },
      examType,
      schedules,
      generatedAt: new Date().toISOString(),
    };
  }
}
