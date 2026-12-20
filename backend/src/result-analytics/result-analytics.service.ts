import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StudentSubjectService } from '../student-subject/student-subject.service';
import { gradeForScore } from '../ecz-eligibility/ecz-eligibility.util';

@Injectable()
export class ResultAnalyticsService {
  private readonly logger = new Logger(ResultAnalyticsService.name);

  constructor(
    private prisma: PrismaService,
    private studentSubjectService: StudentSubjectService,
  ) {}

  private async filterComputedResultsBySubjects(results: any[], classId: string) {
    const studentIds = [...new Set(results.map(r => r.studentId))];
    const subjectMap = await this.studentSubjectService.getClassSubjectsForStudents(studentIds, classId);
    return results.filter(r => {
      const validIds = subjectMap.get(r.studentId);
      return validIds ? validIds.includes(r.subjectId) : true;
    });
  }

  async getClassAnalytics(classId: string, termId: string, schoolId: string) {
    let computedResults = await this.prisma.computedResult.findMany({
      where: {
        classId,
        termId,
        schoolId,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
      select: {
        studentId: true,
        subjectId: true,
        finalPercentage: true,
        totalRawScore: true,
        finalGrade: true,
        isAbsent: true,
        subject: { select: { id: true, name: true } },
      },
    });

    // Resolve NULL finalPercentage scores from the Result table (Excel-imported results)
    if (computedResults.length > 0) {
      const studentIds = [...new Set(computedResults.map(r => r.studentId))];
      const legacyResults = await this.prisma.result.findMany({
        where: { studentId: { in: studentIds }, termId, schoolId, student: { status: 'ACTIVE' } },
        select: { studentId: true, subjectId: true, score: true, grade: true },
      });
      const legacyMap = new Map<string, { score: number; grade: string | null }>();
      for (const lr of legacyResults) {
        legacyMap.set(`${lr.studentId}:${lr.subjectId}`, { score: lr.score, grade: lr.grade });
      }
      for (const r of computedResults) {
        if (r.finalPercentage == null && r.totalRawScore == null) {
          const legacy = legacyMap.get(`${r.studentId}:${r.subjectId}`);
          if (legacy) {
            r.finalPercentage = legacy.score;
            if (!r.finalGrade) r.finalGrade = legacy.grade;
          }
        }
      }
    }

    computedResults = await this.filterComputedResultsBySubjects(computedResults, classId);

    const totalEnrolled = await this.prisma.enrollment.count({
      where: { classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
    });

    const participatedStudentIds = new Set(
      computedResults.filter(r => !r.isAbsent).map(r => r.studentId),
    );
    const absentStudentIds = new Set(
      computedResults.filter(r => r.isAbsent).map(r => r.studentId),
    );

    const nonAbsentResults = computedResults.filter(r => !r.isAbsent && (r.finalPercentage != null || r.totalRawScore != null));

    if (nonAbsentResults.length === 0) {
      return {
        classId,
        termId,
        classAverage: 0,
        subjectStats: [],
        gradeDistribution: {},
        totalStudents: 0,
        participation: {
          totalEnrolled,
          participated: 0,
          absent: absentStudentIds.size,
          participationRate: totalEnrolled > 0 ? 0 : 0,
        },
      };
    }

    const subjectAnalytics = nonAbsentResults.reduce((acc, result) => {
      if (!acc[result.subjectId]) {
        acc[result.subjectId] = {
          subjectId: result.subjectId,
          subjectName: result.subject.name,
          scores: [],
          absentCount: 0,
        };
      }
      acc[result.subjectId].scores.push(result.finalPercentage ?? result.totalRawScore ?? 0);
      return acc;
    }, {} as Record<string, any>);

    const subjectStats = Object.values(subjectAnalytics).map((subject: any) => {
      const scores = subject.scores.sort((a: number, b: number) => a - b);
      const total = scores.length;
      const sum = scores.reduce((a: number, b: number) => a + b, 0);
      const avg = sum / total;
      const median = total % 2 === 0
        ? (scores[total / 2 - 1] + scores[total / 2]) / 2
        : scores[Math.floor(total / 2)];
      const min = scores[0];
      const max = scores[total - 1];
      const variance = scores.reduce((acc: number, score: number) => acc + Math.pow(score - avg, 2), 0) / total;
      const stdDev = Math.sqrt(variance);
      const passRate = (scores.filter((s: number) => s >= 50).length / total) * 100;
      const distinctionRate = (scores.filter((s: number) => s >= 75).length / total) * 100;

      return {
        subjectId: subject.subjectId,
        subjectName: subject.subjectName,
        totalStudents: total,
        average: parseFloat(avg.toFixed(2)),
        median: parseFloat(median.toFixed(2)),
        min: parseFloat(min.toFixed(2)),
        max: parseFloat(max.toFixed(2)),
        stdDev: parseFloat(stdDev.toFixed(2)),
        passRate: parseFloat(passRate.toFixed(2)),
        distinctionRate: parseFloat(distinctionRate.toFixed(2)),
      };
    });

    const overallScores = nonAbsentResults.map(r => r.finalPercentage ?? r.totalRawScore ?? 0);
    const overallAvg = overallScores.reduce((a, b) => a + b, 0) / overallScores.length;

    const gradeDistribution = nonAbsentResults.reduce((acc, result) => {
      const grade = result.finalGrade || 'Unknown';
      acc[grade] = (acc[grade] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    this.saveAnalytics(classId, termId, schoolId, {
      classAverage: parseFloat(overallAvg.toFixed(2)),
      subjectStats,
      gradeDistribution,
      totalStudents: participatedStudentIds.size,
    }).catch(err => this.logger.warn(`saveAnalytics failed: ${err.message}`));

    return {
      classId,
      termId,
      classAverage: parseFloat(overallAvg.toFixed(2)),
      subjectStats,
      gradeDistribution,
      totalStudents: participatedStudentIds.size,
      participation: {
        totalEnrolled,
        participated: participatedStudentIds.size,
        absent: absentStudentIds.size,
        participationRate: totalEnrolled > 0
          ? parseFloat(((participatedStudentIds.size / totalEnrolled) * 100).toFixed(2))
          : 0,
      },
    };
  }

  async getTeacherAnalytics(teacherId: string, schoolId: string, termId?: string) {
    const assignments = await this.prisma.teachingAssignment.findMany({
      where: { teacherId, schoolId },
      include: { class: true, subject: true },
    });

    const teacherStats = [];

    for (const assignment of assignments) {
      const whereClause: any = {
        classId: assignment.classId,
        subjectId: assignment.subjectId,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      };

      if (termId) {
        whereClause.termId = termId;
      }

      const assignedStudents = await this.prisma.studentSubject.findMany({
        where: {
          classId: assignment.classId,
          subjectId: assignment.subjectId,
          schoolId,
          isActive: true,
          ...(assignment.academicYearId
            ? { OR: [{ academicYearKey: assignment.academicYearId }, { academicYearId: assignment.academicYearId }] }
            : {}),
        },
        select: { studentId: true },
        distinct: ['studentId'],
      });
      if (assignedStudents.length > 0) {
        whereClause.studentId = { in: assignedStudents.map((student) => student.studentId) };
      }

      const results = await this.prisma.computedResult.findMany({
        where: { ...whereClause, isAbsent: false },
      });

      if (results.length === 0) continue;

      const avgPercentage = results.reduce((sum, r) => sum + (r.finalPercentage ?? 0), 0) / results.length;
      const passRate = (results.filter(r => (r.finalPercentage ?? 0) >= 50).length / results.length) * 100;

      teacherStats.push({
        classId: assignment.classId,
        className: assignment.class.name,
        subjectId: assignment.subjectId,
        subjectName: assignment.subject.name,
        studentCount: results.length,
        averagePercentage: parseFloat(avgPercentage.toFixed(2)),
        passRate: parseFloat(passRate.toFixed(2)),
      });
    }

    return teacherStats;
  }

  async getStudentTrendAnalysis(studentId: string, schoolId: string) {
    const longitudinalRecords = await this.prisma.longitudinalRecord.findMany({
      where: { studentId, schoolId },
      include: {
        term: {
          select: { id: true, name: true, startDate: true },
          include: { academicYear: { select: { name: true } } },
        },
      },
      orderBy: { term: { startDate: 'asc' } },
    });

    const subjectTrends = longitudinalRecords.reduce((acc, record) => {
      if (!acc[record.subjectId]) {
        acc[record.subjectId] = {
          subjectId: record.subjectId,
          dataPoints: [],
        };
      }
      acc[record.subjectId].dataPoints.push({
        term: record.term.name,
        academicYear: record.term.academicYear.name,
        percentage: record.percentage,
        grade: record.grade,
        rank: record.rank,
      });
      return acc;
    }, {} as Record<string, any>);

    const trends = Object.values(subjectTrends).map((subject: any) => {
      const dataPoints = subject.dataPoints.filter((d: any) => d.percentage !== null);
      if (dataPoints.length < 2) {
        return { ...subject, trend: 'INSUFFICIENT_DATA', dataPoints };
      }

      const firstHalf = dataPoints.slice(0, Math.floor(dataPoints.length / 2));
      const secondHalf = dataPoints.slice(Math.floor(dataPoints.length / 2));

      const firstAvg = firstHalf.reduce((sum: number, d: any) => sum + d.percentage, 0) / firstHalf.length;
      const secondAvg = secondHalf.reduce((sum: number, d: any) => sum + d.percentage, 0) / secondHalf.length;

      const change = secondAvg - firstAvg;
      const trend = change > 5 ? 'IMPROVING' : change < -5 ? 'DECLINING' : 'STABLE';

      return { ...subject, trend, change: parseFloat(change.toFixed(2)), dataPoints };
    });

    return {
      studentId,
      trends,
      totalTerms: longitudinalRecords.length,
    };
  }

  async getAtRiskStudents(classId: string, termId: string, schoolId: string) {
    let computedResults = await this.prisma.computedResult.findMany({
      where: {
        classId,
        termId,
        schoolId,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        isAbsent: false,
        student: { status: 'ACTIVE' },
      },
      select: {
        studentId: true,
        finalPercentage: true,
        totalRawScore: true,
        finalGrade: true,
        points: true,
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
          },
        },
        subject: { select: { name: true } },
      },
    });

    computedResults = await this.filterComputedResultsBySubjects(computedResults, classId);
    computedResults = computedResults.filter(r => r.finalPercentage != null || r.totalRawScore != null);

    if (computedResults.length === 0) {
      return [];
    }

    // At-risk boundary follows the class grading system: a subject is flagged
    // at or below the School Certificate cut — Forms 1-4 (5 point) grade 4+
    // (< 50%), senior Grades 10-12 (9 point) grade 8+ (< 45%).
    const klass = await this.prisma.class.findUnique({
      where: { id: classId },
      select: { name: true, levelType: { select: { name: true } } },
    });
    const isForms = /form\s*[1-4]\b/i.test(klass?.levelType?.name || klass?.name || '');
    const failPointThreshold = isForms ? 4 : 8;

    const studentPerformance = computedResults.reduce((acc, result) => {
      if (!acc[result.studentId]) {
        acc[result.studentId] = {
          studentId: result.studentId,
          studentName: `${result.student.firstName} ${result.student.lastName}`,
          admissionNumber: result.student.admissionNumber,
          subjects: [],
        };
      }
      acc[result.studentId].subjects.push({
        subjectName: result.subject.name,
        percentage: result.finalPercentage ?? result.totalRawScore ?? null,
        grade: result.finalGrade,
        points: result.points,
      });
      return acc;
    }, {} as Record<string, any>);

    const atRisk = Object.values(studentPerformance)
      .map((student: any) => {
        const failingSubjects = student.subjects.filter((s: any) => {
          // Trust stored points when present; otherwise derive the ECZ grade from the score
          // (computed results frequently store NULL points for imported/legacy rows).
          let points: number | null = s.points;
          if (points == null || points < 1 || points > 9) {
            const pct = s.percentage ?? s.score ?? null;
            if (pct != null && Number.isFinite(pct)) {
              points = gradeForScore(pct, isForms ? 'FORMS' : 'SECONDARY').points;
            }
          }
          return points != null ? points >= failPointThreshold : (s.percentage ?? 0) < 40;
        });
        const avgPercentage = student.subjects.reduce((sum: number, s: any) => sum + (s.percentage ?? 0), 0) / student.subjects.length;

        return {
          ...student,
          failingSubjects: failingSubjects.map((s: any) => s.subjectName),
          failingCount: failingSubjects.length,
          avgPercentage: parseFloat(avgPercentage.toFixed(2)),
          riskLevel: failingSubjects.length >= 3 ? 'HIGH' : failingSubjects.length >= 1 ? 'MEDIUM' : 'LOW',
        };
      })
      .filter((student: any) => student.riskLevel !== 'LOW')
      .sort((a: any, b: any) => b.failingCount - a.failingCount);

    return atRisk;
  }

  async getSchoolPerformanceOverview(schoolId: string, termId?: string) {
    const whereClause: any = { schoolId, status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] }, isAbsent: false, student: { status: 'ACTIVE' } };
    if (termId) {
      whereClause.termId = termId;
    }

    const computedResults = await this.prisma.computedResult.findMany({
      where: whereClause,
      include: {
        class: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
      },
    });

    const classPerformance = computedResults.reduce((acc, result) => {
      if (!acc[result.classId]) {
        acc[result.classId] = {
          classId: result.classId,
          className: result.class.name,
          scores: [],
        };
      }
      acc[result.classId].scores.push(result.finalPercentage ?? 0);
      return acc;
    }, {} as Record<string, any>);

    const classStats = Object.values(classPerformance).map((cls: any) => {
      const avg = cls.scores.reduce((a: number, b: number) => a + b, 0) / cls.scores.length;
      const passRate = (cls.scores.filter((s: number) => s >= 50).length / cls.scores.length) * 100;

      return {
        classId: cls.classId,
        className: cls.className,
        averagePercentage: parseFloat(avg.toFixed(2)),
        passRate: parseFloat(passRate.toFixed(2)),
        studentCount: cls.scores.length,
      };
    });

    return {
      schoolId,
      termId,
      totalResults: computedResults.length,
      classStats,
      overallAverage: classStats.length > 0
        ? parseFloat((classStats.reduce((sum: number, c: any) => sum + c.averagePercentage, 0) / classStats.length).toFixed(2))
        : 0,
    };
  }

  private async saveAnalytics(classId: string, termId: string, schoolId: string, data: any) {
    const metrics = [
      { type: 'CLASS_AVERAGE', name: 'Class Average', value: data.classAverage },
      { type: 'PASS_RATE', name: 'Pass Rate', value: data.subjectStats?.reduce((sum: number, s: any) => sum + s.passRate, 0) / (data.subjectStats?.length || 1) },
    ];

    for (const metric of metrics) {
      await this.prisma.assessmentAnalytics.create({
        data: {
          schoolId,
          classId,
          termId,
          metricType: metric.type as any,
          metricName: metric.name,
          metricValue: metric.value,
          metadata: data,
        },
      });
    }
  }
}
