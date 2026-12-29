import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ECZ_MIN_BEST_SIX_POINTS } from '../ecz-eligibility/ecz-eligibility.util';
import { StudentSubjectService } from '../student-subject/student-subject.service';
import { normalizeExamType } from '../common/utils/exam-type.util';

@Injectable()
export class RankingService {
  private readonly logger = new Logger(RankingService.name);

  constructor(
    private prisma: PrismaService,
    private studentSubjectService: StudentSubjectService,
  ) {}

  async computeClassRankings(classId: string, termId: string, schoolId: string, examType?: string) {
    const selectedExamType = normalizeExamType(examType);
    let computedResults = await this.prisma.computedResult.findMany({
      where: {
        classId,
        termId,
        schoolId,
        examType: selectedExamType,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
      select: {
        studentId: true,
        subjectId: true,
        finalPercentage: true,
        finalGrade: true,
        isAbsent: true,
        points: true,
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
    });

    // No fallback — return empty if no computed results for this class
    if (computedResults.length === 0) {
      this.logger.warn(`No computed results found for class ${classId}, term ${termId}`);
      return [];
    }

    const studentIds = [...new Set(computedResults.map(r => r.studentId))];
    const subjectMap = await this.studentSubjectService.getClassSubjectsForStudents(studentIds, classId);
    computedResults = computedResults.filter((result) =>
      subjectMap.get(result.studentId)?.includes(result.subjectId) ?? true,
    );
    if (computedResults.length === 0) return [];
    const subjectIds = [...new Set(computedResults.map(r => r.subjectId).filter(Boolean))];

    const rawResults = selectedExamType === 'END_TERM'
      ? await this.prisma.result.findMany({
          where: {
            studentId: { in: studentIds },
            subjectId: { in: subjectIds },
            termId,
            schoolId,
            student: { status: 'ACTIVE' },
          },
          select: {
            studentId: true,
            subjectId: true,
            score: true,
          },
        })
      : [];

    const rawScoreMap = new Map<string, number>();
    for (const r of rawResults) {
      if (r.score != null) {
        rawScoreMap.set(`${r.studentId}::${r.subjectId}`, r.score);
      }
    }

    const studentMap = new Map<string, {
      studentId: string;
      firstName: string;
      lastName: string;
      admissionNumber: string;
      gender: string | null;
      totalPercentage: number;
      subjectCount: number;
      points: number[];
    }>();

    for (const r of computedResults) {
      const existing = studentMap.get(r.studentId);

      let effectivePercentage = r.finalPercentage;
      if (effectivePercentage == null) {
        const rawScore = r.subjectId ? rawScoreMap.get(`${r.studentId}::${r.subjectId}`) : undefined;
        if (rawScore != null) {
          effectivePercentage = rawScore;
        }
      }

      const isRankable = !r.isAbsent && effectivePercentage != null && r.finalGrade != null && r.finalGrade.trim() !== '';
      const points = r.points ?? (effectivePercentage != null
        ? effectivePercentage >= 75 ? 1
          : effectivePercentage >= 65 ? 2
          : effectivePercentage >= 50 ? 3
          : effectivePercentage >= 40 ? 4
          : 5
        : 0);
      if (existing) {
        if (!isRankable) continue;
        existing.totalPercentage += effectivePercentage ?? 0;
        existing.subjectCount += 1;
        if (points > 0) existing.points.push(points);
      } else if (isRankable) {
        studentMap.set(r.studentId, {
          studentId: r.studentId,
          firstName: r.student.firstName,
          lastName: r.student.lastName,
          admissionNumber: r.student.admissionNumber,
          gender: (r.student as any).gender ?? null,
          totalPercentage: effectivePercentage ?? 0,
          subjectCount: 1,
          points: points > 0 ? [points] : [],
        });
      }
    }

    const studentList = Array.from(studentMap.values()).map(s => {
      const avg = s.subjectCount > 0 ? s.totalPercentage / s.subjectCount : 0;
      const sortedPoints = [...s.points].sort((a, b) => a - b);
      const bestSix = sortedPoints.slice(0, 6);
      const rawTotalPoints = bestSix.length > 0 ? bestSix.reduce((sum, p) => sum + p, 0) : 0;
      const totalPoints = bestSix.length > 0 ? Math.max(ECZ_MIN_BEST_SIX_POINTS, rawTotalPoints) : 0;
      let grade = 'E';
      if (avg >= 75) grade = 'A';
      else if (avg >= 65) grade = 'B';
      else if (avg >= 50) grade = 'C';
      else if (avg >= 40) grade = 'D';
      return {
        studentId: s.studentId,
        firstName: s.firstName,
        lastName: s.lastName,
        admissionNumber: s.admissionNumber,
        gender: s.gender,
        average: parseFloat(avg.toFixed(2)),
        totalPercentage: parseFloat(avg.toFixed(2)),
        percentage: parseFloat(avg.toFixed(2)),
        grade,
        totalPoints,
        subjectCount: s.subjectCount,
      };
    });

    // Class position is determined by average performance (matches report cards
    // and analytics "Rank"). Equal averages share the same rank within a small
    // tolerance, identical to report-card-engine's computedClassRank.
    studentList.sort((a, b) => b.average - a.average);

    let lastRank = 0;
    let lastRankAvg: number | null = null;
    const rankedList = studentList.map((s, index) => {
      if (lastRankAvg === null || Math.abs(s.average - lastRankAvg) > 0.001) {
        lastRank = index + 1;
        lastRankAvg = s.average;
      }
      return { ...s, rank: lastRank };
    });

    // Persist the class rank so student/parent/mobile surfaces can read it back
    // from computedResult rows without recomputing the whole class.
    await this.prisma.$transaction(
      rankedList.map(ranking =>
        this.prisma.computedResult.updateMany({
          where: {
            studentId: ranking.studentId,
            classId,
            termId,
            schoolId,
            examType: selectedExamType,
          },
          data: { classRank: ranking.rank },
        }),
      ),
    );

    this.logger.log(`Computed rankings for ${rankedList.length} students in class ${classId}, term ${termId}`);

    return rankedList;
  }

  async computeSubjectRankings(subjectId: string, termId: string, classId: string, schoolId: string, examType?: string) {
    const selectedExamType = normalizeExamType(examType);
    let computedResults = await this.prisma.computedResult.findMany({
      where: {
        subjectId,
        termId,
        classId,
        schoolId,
        examType: selectedExamType,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
      select: {
        studentId: true,
        subjectId: true,
        finalPercentage: true,
        finalGrade: true,
        isAbsent: true,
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
      orderBy: { finalPercentage: 'desc' },
    });

    if (computedResults.length === 0) {
      return [];
    }

    const studentIds = [...new Set(computedResults.map(r => r.studentId))];
    const subjectMap = await this.studentSubjectService.getClassSubjectsForStudents(studentIds, classId);
    computedResults = computedResults.filter((result) =>
      subjectMap.get(result.studentId)?.includes(subjectId) ?? true,
    );
    if (computedResults.length === 0) return [];

    const rawResults = selectedExamType === 'END_TERM'
      ? await this.prisma.result.findMany({
          where: {
            studentId: { in: studentIds },
            subjectId,
            termId,
            schoolId,
            student: { status: 'ACTIVE' },
          },
          select: {
            studentId: true,
            score: true,
          },
        })
      : [];

    const rawScoreMap = new Map<string, number>();
    for (const r of rawResults) {
      if (r.score != null) {
        rawScoreMap.set(r.studentId, r.score);
      }
    }

    const rankings = computedResults.map((result) => {
      let effectivePercentage = result.finalPercentage;
      if (effectivePercentage == null) {
        const rawScore = rawScoreMap.get(result.studentId);
        if (rawScore != null) {
          effectivePercentage = rawScore;
        }
      }
      return {
        studentId: result.studentId,
        firstName: result.student.firstName,
        lastName: result.student.lastName,
        studentName: `${result.student.firstName} ${result.student.lastName}`,
        admissionNumber: result.student.admissionNumber,
        gender: (result.student as any).gender ?? null,
        percentage: effectivePercentage,
        grade: result.finalGrade,
        isRankable: !result.isAbsent && effectivePercentage != null && result.finalGrade != null && result.finalGrade.trim() !== '',
        subjectRank: null as number | null,
      };
    });

    const rankable = rankings
      .filter(ranking => ranking.isRankable)
      .sort((a, b) => (b.percentage as number) - (a.percentage as number));
    let lastRank = 0;
    let lastPercentage: number | null = null;
    rankable.forEach((ranking, index) => {
      if (lastPercentage === null || Math.abs((ranking.percentage as number) - lastPercentage) > 0.001) {
        lastRank = index + 1;
        lastPercentage = ranking.percentage as number;
      }
      ranking.subjectRank = lastRank;
    });
    rankings.sort((a, b) => {
      if (a.isRankable !== b.isRankable) return a.isRankable ? -1 : 1;
      if (!a.isRankable) return `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`);
      return (b.percentage as number) - (a.percentage as number);
    });

    await this.prisma.$transaction(
      rankings.map(ranking =>
        this.prisma.computedResult.updateMany({
          where: {
            studentId: ranking.studentId,
            subjectId,
            termId,
            classId,
            schoolId,
            examType: selectedExamType,
          },
          data: { subjectRank: ranking.subjectRank },
        }),
      ),
    );

    return rankings.map(({ isRankable, ...ranking }) => ranking);
  }

  async getStudentRankings(studentId: string, termId: string, examType?: string) {
    const computedResults = await this.prisma.computedResult.findMany({
      where: {
        studentId,
        termId,
        ...(examType ? { examType: normalizeExamType(examType) } : {}),
        student: { status: 'ACTIVE' },
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
      },
      include: {
        subject: { select: { id: true, name: true } },
        class: { select: { id: true, name: true } },
      },
    });

    const classIds = [...new Set(computedResults.map((result) => result.classId).filter(Boolean))] as string[];
    const subjectMaps = new Map<string, Map<string, string[]>>();
    for (const classId of classIds) {
      const studentsInClass = [...new Set(computedResults.filter((result) => result.classId === classId).map((result) => result.studentId))];
      subjectMaps.set(classId, await this.studentSubjectService.getClassSubjectsForStudents(studentsInClass, classId));
    }
    const filteredComputedResults = computedResults.filter((result) =>
      subjectMaps.get(result.classId)?.get(result.studentId)?.includes(result.subjectId) ?? true,
    );
    const subjectIds = [...new Set(filteredComputedResults.map(r => r.subjectId).filter(Boolean))];

    const rawResults = await this.prisma.result.findMany({
      where: {
        studentId,
        subjectId: { in: subjectIds },
        termId,
        student: { status: 'ACTIVE' },
      },
      select: {
        subjectId: true,
        score: true,
      },
    });

    const rawScoreMap = new Map<string, number>();
    for (const r of rawResults) {
      if (r.score != null) {
        rawScoreMap.set(r.subjectId, r.score);
      }
    }

    return filteredComputedResults.map(result => {
      let effectivePercentage = result.finalPercentage;
      if (effectivePercentage == null || effectivePercentage === 0) {
        const rawScore = rawScoreMap.get(result.subjectId);
        if (rawScore != null) {
          effectivePercentage = rawScore;
        }
      }
      return {
        subjectId: result.subjectId,
        subjectName: result.subject.name,
        className: result.class.name,
        percentage: effectivePercentage,
        grade: result.finalGrade,
         classRank: !result.isAbsent && result.finalPercentage != null && result.finalGrade ? result.classRank : null,
         subjectRank: !result.isAbsent && result.finalPercentage != null && result.finalGrade ? result.subjectRank : null,
        points: result.points,
        gpa: result.gpa,
      };
    });
  }

  async getTopPerformers(classId: string, termId: string, limit = 10, examType?: string) {
    const classEntity = await this.prisma.class.findUnique({ where: { id: classId }, select: { schoolId: true } });
    if (!classEntity) return [];
    const ranked = await this.computeClassRankings(classId, termId, classEntity.schoolId, examType);
    return ranked.slice(0, limit).map((result) => {
      return {
        rank: result.rank,
        studentId: result.studentId,
        studentName: `${result.firstName} ${result.lastName}`,
        admissionNumber: result.admissionNumber,
        averagePercentage: result.average,
        subjectCount: result.subjectCount,
      };
    });
  }

  async computePercentileRanks(classId: string, termId: string, schoolId: string, examType?: string) {
    const computedResults = await this.prisma.computedResult.findMany({
      where: {
        classId,
        termId,
        schoolId,
        ...(examType ? { examType: normalizeExamType(examType) } : {}),
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        finalPercentage: { not: null },
        student: { status: 'ACTIVE' },
      },
      select: {
        studentId: true,
        subjectId: true,
        finalPercentage: true,
      },
    });

    const studentIds = [...new Set(computedResults.map((result) => result.studentId))];
    const subjectMap = await this.studentSubjectService.getClassSubjectsForStudents(studentIds, classId);
    const filteredResults = computedResults.filter((result) =>
      subjectMap.get(result.studentId)?.includes((result as any).subjectId) ?? true,
    );
    const sorted = [...filteredResults].sort((a, b) => (a.finalPercentage ?? 0) - (b.finalPercentage ?? 0));
    const total = sorted.length;

    const percentileMap = new Map<string, number>();

    sorted.forEach((result, index) => {
      const percentile = (index / total) * 100;
      percentileMap.set(result.studentId, parseFloat(percentile.toFixed(2)));
    });

    return percentileMap;
  }
}
