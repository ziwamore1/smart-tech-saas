import { Injectable, Logger, BadRequestException, NotFoundException, Optional, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReportCardEngineService } from '../report-card-engine/report-card-engine.service';
import { ReportCardService } from '../report-card/report-card.service';
import { TemplateRendererService } from '../report-template-builder/template-renderer.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { RankingService } from '../ranking-service/ranking.service';
import { GradingEngineService } from '../grading-engine/grading-engine.service';
import { SchoolEventsGateway } from '../common/school-events.gateway';
import { CloudinaryService, FOLDERS } from '../cloudinary/cloudinary.service';
import { CertificateTemplateService } from '../report-template-builder/certificate-template.service';
import { CertificateCommentService } from '../report-template-builder/certificate-comment.service';
import { ReportTemplateBuilderService } from '../report-template-builder/report-template-builder.service';
import { ResultsManagementService } from '../results-management/results-management.service';
import { TeacherAnalyticsService } from '../teacher-analytics/teacher-analytics.service';
import { TeacherAnalyticsAiService } from '../teacher-analytics/teacher-analytics-ai.service';
import { StudentAwardsService } from '../student-awards/student-awards.service';
import { normalizeExamType } from '../common/utils/exam-type.util';
import { checkEczEligibility, detectEczGradingSystem } from '../ecz-eligibility/ecz-eligibility.util';
import * as crypto from 'crypto';

export enum ReportType {
  REPORT_CARD = 'REPORT_CARD',
  CLASS_REPORT = 'CLASS_REPORT',
  TRANSCRIPT = 'TRANSCRIPT',
  CERTIFICATE = 'CERTIFICATE',
  ATTENDANCE_REPORT = 'ATTENDANCE_REPORT',
  ANALYTICS_SUMMARY = 'ANALYTICS_SUMMARY',
  MARK_SCHEDULE = 'MARK_SCHEDULE',
  PERFORMANCE_REPORT = 'PERFORMANCE_REPORT',
RANKING_REPORT = 'RANKING_REPORT',
  RESULTS_ANALYSIS = 'RESULTS_ANALYSIS',
  TEACHER_ANALYSIS = 'TEACHER_ANALYSIS',
}

export interface ReportGenerationRequest {
  type: ReportType;
  schoolId: string;
  userId?: string;
  studentId?: string;
  teacherUserId?: string;
  classId?: string;
  termId?: string;
  examType?: string;
  templateId?: string;
  options?: Record<string, any>;
}

export interface ReportGenerationResult {
  id: string;
  type: ReportType;
  schoolId: string;
  studentId?: string;
  classId?: string;
  termId?: string;
  templateId?: string;
  pdfUrl: string | null;
  publicId: string | null;
  fileName: string;
  title: string;
  metadata: Record<string, any>;
  generatedAt: Date;
}

const REPORT_TYPE_CONFIG: Record<ReportType, {
  label: string;
  description: string;
  icon: string;
  requiredFields: string[];
  optionalFields: string[];
  supportsBulk: boolean;
}> = {
  [ReportType.REPORT_CARD]: {
    label: 'Individual Report Card',
    description: 'Enhanced report card for a single student with charts and analysis',
    icon: '📄',
    requiredFields: ['studentId', 'termId'],
    optionalFields: ['templateId'],
    supportsBulk: false,
  },
  [ReportType.CLASS_REPORT]: {
    label: 'Class Report Cards',
    description: 'All report cards for a class as a combined PDF',
    icon: '📋',
    requiredFields: ['classId', 'termId'],
    optionalFields: ['templateId'],
    supportsBulk: true,
  },
  [ReportType.TRANSCRIPT]: {
    label: 'Academic Transcript',
    description: 'Full academic transcript for a student',
    icon: '📜',
    requiredFields: ['studentId'],
    optionalFields: [],
    supportsBulk: false,
  },
  [ReportType.CERTIFICATE]: {
    label: 'Certificate',
    description: 'Achievement, merit, or graduation certificate',
    icon: '🏆',
    requiredFields: ['termId'],
    optionalFields: ['templateId'],
    supportsBulk: false,
  },
  [ReportType.ATTENDANCE_REPORT]: {
    label: 'Attendance Report',
    description: 'Attendance summary for a student or class',
    icon: '📅',
    requiredFields: ['termId'],
    optionalFields: ['studentId', 'classId'],
    supportsBulk: true,
  },
  [ReportType.ANALYTICS_SUMMARY]: {
    label: 'Analytics Summary',
    description: 'Class or school performance analytics report',
    icon: '📊',
    requiredFields: ['termId'],
    optionalFields: ['classId'],
    supportsBulk: true,
  },
  [ReportType.MARK_SCHEDULE]: {
    label: 'Mark Schedule',
    description: 'Subject-wise mark schedule for a class',
    icon: '📝',
    requiredFields: ['classId', 'termId'],
    optionalFields: [],
    supportsBulk: true,
  },
  [ReportType.PERFORMANCE_REPORT]: {
    label: 'Performance Report',
    description: 'Detailed student performance profile with comparisons',
    icon: '📈',
    requiredFields: ['studentId', 'termId'],
    optionalFields: [],
    supportsBulk: false,
  },
  [ReportType.RANKING_REPORT]: {
    label: 'Class Ranking Report',
    description: 'Ranked student performance with score bands and class distribution',
    icon: '🏆',
    requiredFields: ['classId', 'termId'],
    optionalFields: [],
    supportsBulk: true,
  },
[ReportType.RESULTS_ANALYSIS]: {
    label: 'Results Analysis Report',
    description: 'Advanced class-based Quality and Quantity results analysis',
    icon: '📊',
    requiredFields: ['classId', 'termId'],
    optionalFields: [],
    supportsBulk: false,
  },
  [ReportType.TEACHER_ANALYSIS]: {
    label: 'Teacher Analysis and Intelligence Report',
    description: 'Individual teacher teaching analysis and intelligence report',
    icon: '👩‍🏫',
    requiredFields: ['termId'],
    optionalFields: ['examType'],
    supportsBulk: false,
  },
};

@Injectable()
export class ReportEngineService {
  private readonly logger = new Logger(ReportEngineService.name);
  private readonly pdfBuffers = new Map<string, Buffer>();

  constructor(
    private prisma: PrismaService,
    private reportCardEngine: ReportCardEngineService,
    private reportCardService: ReportCardService,
    private templateRenderer: TemplateRendererService,
    private analyticsService: AnalyticsService,
    private rankingService: RankingService,
    private gradingEngine: GradingEngineService,
    private cloudinary: CloudinaryService,
    private certificateTemplateService: CertificateTemplateService,
    private certificateCommentService: CertificateCommentService,
private reportTemplateBuilder: ReportTemplateBuilderService,
    private resultsManagement: ResultsManagementService,
    private teacherAnalytics: TeacherAnalyticsService,
    private teacherAnalyticsAi: TeacherAnalyticsAiService,
    private studentAwards: StudentAwardsService,
    @Optional() private schoolEvents?: SchoolEventsGateway,
  ) {}

  getReportTypes() {
    return Object.entries(REPORT_TYPE_CONFIG).map(([key, config]) => ({
      type: key as ReportType,
      ...config,
    }));
  }

  async hasPublishedResults(studentId: string, termId: string, schoolId: string): Promise<boolean> {
    // Consider a term published when the school locked it, when computed results
    // exist in any computed state (COMPUTED/VERIFIED/PUBLISHED/LOCKED), or when
    // legacy/excel-imported Result rows exist for this student+term. The report
    // card engine renders all of these sources, so the gate must match.
    const [computedCount, legacyCount, term] = await Promise.all([
      this.prisma.computedResult.count({
        where: {
          studentId,
          termId,
          schoolId,
          status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        },
      }),
      this.prisma.result.count({
        where: { studentId, termId, schoolId },
      }),
      this.prisma.term.findUnique({
        where: { id: termId },
        select: { resultsLocked: true },
      }),
    ]);
    return computedCount > 0 || legacyCount > 0 || term?.resultsLocked === true;
  }

  async validateGenerationRequest(request: ReportGenerationRequest): Promise<{
    valid: boolean;
    errors: string[];
    warnings: string[];
  }> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const config = REPORT_TYPE_CONFIG[request.type];

    if (!config) {
      throw new BadRequestException(`Unknown report type: ${request.type}`);
    }

    // Validate required fields
    for (const field of config.requiredFields) {
      if (!request[field as keyof ReportGenerationRequest]) {
        errors.push(`Missing required field: ${field}`);
      }
    }

    // Validate school exists
    const school = await this.prisma.school.findUnique({ where: { id: request.schoolId } });
    if (!school) {
      errors.push('School not found');
    }

    // Validate student if provided
    if (request.studentId) {
      const student = await this.prisma.student.findUnique({ where: { id: request.studentId } });
      if (!student) {
        errors.push('Student not found');
      } else if (student.schoolId !== request.schoolId) {
        errors.push('Student does not belong to this school');
      }
    }

    // Validate class if provided
    if (request.classId) {
      const cls = await this.prisma.class.findUnique({ where: { id: request.classId } });
      if (!cls) {
        errors.push('Class not found');
      } else if (cls.schoolId !== request.schoolId) {
        errors.push('Class does not belong to this school');
      }
    }

    // Validate term if provided
    if (request.termId) {
      const term = await this.prisma.term.findUnique({
        where: { id: request.termId },
        include: { academicYear: true },
      });
      if (!term) {
        errors.push('Term not found');
      } else if (term.academicYear.schoolId !== request.schoolId) {
        errors.push('Term does not belong to this school');
      }
    }

    // Validate template if provided
    if (request.templateId) {
      const template = await this.prisma.reportTemplate.findFirst({
        where: { id: request.templateId, schoolId: request.schoolId },
      });
      if (!template) {
        errors.push('Template not found');
      }
    }

    // Type-specific validations
    if (request.type === ReportType.REPORT_CARD || request.type === ReportType.PERFORMANCE_REPORT) {
      if (request.studentId && request.termId) {
        const computedResults = await this.prisma.computedResult.findMany({
          where: {
            studentId: request.studentId,
            termId: request.termId,
            status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
            student: { status: 'ACTIVE' },
          },
        });
        if (computedResults.length === 0) {
          warnings.push('No computed results found for this student in this term');
        }
      }
    }

    if (request.type === ReportType.CLASS_REPORT && request.classId && request.termId) {
      const status = await this.reportCardEngine.getReportCardStatus(
        request.classId, request.termId, request.schoolId,
      );
      if (!status.readyForPublication) {
        warnings.push(
          `Only ${status.completionRate.toFixed(0)}% of students have completed report cards ` +
          `(${status.studentsWithSummary}/${status.totalStudents})`,
        );
      }
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  async generateReport(request: ReportGenerationRequest): Promise<ReportGenerationResult> {
    if (request.type === ReportType.REPORT_CARD && request.studentId && request.termId) {
      const existing = await this.prisma.generatedReport.findFirst({
        where: {
          schoolId: request.schoolId,
          reportType: ReportType.REPORT_CARD,
          studentId: request.studentId,
          termId: request.termId,
          status: 'COMPLETED',
          fileUrl: { not: null },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (existing) {
        return {
          id: existing.id,
          type: ReportType.REPORT_CARD,
          schoolId: existing.schoolId,
          studentId: existing.studentId || undefined,
          classId: existing.classId || undefined,
          termId: existing.termId || undefined,
          templateId: existing.templateId || undefined,
          pdfUrl: existing.fileUrl,
          publicId: null,
          fileName: existing.fileName,
          title: existing.title,
          metadata: { ...(existing.metadata as any || {}), reused: true },
          generatedAt: existing.createdAt,
        };
      }
    }

    if (request.type === ReportType.CERTIFICATE && request.options?.recipientType === 'TEACHER' && !request.teacherUserId) {
      errors.push('Missing required field: teacherUserId');
    }
    if (request.type === ReportType.CERTIFICATE && request.options?.recipientType !== 'TEACHER' && !request.studentId) {
      errors.push('Missing required field: studentId');
    }

    const validation = await this.validateGenerationRequest(request);
    if (!validation.valid) {
      throw new BadRequestException(`Validation failed: ${validation.errors.join(', ')}`);
    }

    const startTime = Date.now();
    let result: { buffer: Buffer; url: string | null; publicId: string | null };
    let fileName: string;
    let metadata: Record<string, any> = {};

    switch (request.type) {
      case ReportType.REPORT_CARD:
        result = await this.generateReportCard(request);
        fileName = `report-card-${request.studentId}-${request.termId}.pdf`;
        break;

      case ReportType.CLASS_REPORT:
        result = await this.generateClassReport(request);
        fileName = `class-report-cards-${request.classId}-${request.termId}.pdf`;
        break;

      case ReportType.TRANSCRIPT:
        result = await this.generateTranscript(request);
        fileName = `transcript-${request.studentId}.pdf`;
        break;

      case ReportType.CERTIFICATE:
        result = await this.generateCertificate(request);
        fileName = `certificate-${request.teacherUserId || request.studentId}-${request.termId}.pdf`;
        break;

      case ReportType.ATTENDANCE_REPORT:
        result = await this.generateAttendanceReport(request);
        fileName = `attendance-report-${request.termId}.pdf`;
        break;

      case ReportType.ANALYTICS_SUMMARY:
        result = await this.generateAnalyticsReport(request);
        fileName = `analytics-report-${request.termId}.pdf`;
        break;

      case ReportType.MARK_SCHEDULE:
        result = await this.generateMarkSchedule(request);
        fileName = `mark-schedule-${request.classId}-${request.termId}.pdf`;
        break;

      case ReportType.PERFORMANCE_REPORT:
        result = await this.generatePerformanceReport(request);
        fileName = `performance-report-${request.studentId}-${request.termId}.pdf`;
        break;

      case ReportType.RANKING_REPORT:
        result = await this.generateRankingReport(request);
        fileName = `ranking-report-${request.classId}-${request.termId}.pdf`;
        break;

case ReportType.RESULTS_ANALYSIS:
        result = await this.generateResultsAnalysisReport(request);
        fileName = `results-analysis-${request.classId}-${request.termId}.pdf`;
        break;

      case ReportType.TEACHER_ANALYSIS:
        result = await this.generateTeacherAnalysisReport(request);
        fileName = `teacher-analysis-${request.userId || request.options?.userId || 'teacher'}-${request.termId}.pdf`;
        break;

      default:
        throw new BadRequestException(`Unsupported report type: ${request.type}`);
    }

    const elapsed = Date.now() - startTime;
    metadata.generationTimeMs = elapsed;
    metadata.warnings = validation.warnings;
    metadata.examType = request.examType || 'END_TERM';
    if (request.type === ReportType.CERTIFICATE && request.options?.recipientType === 'TEACHER') {
      metadata.awardCategory = request.options.awardCategory;
      metadata.awardEvidence = request.options.awardEvidence || null;
    }

    const title = this.buildReportTitle(request.type, request);

    let persistedId: string | null = null;
    try {
      const student = request.studentId
        ? await this.prisma.student.findUnique({ where: { id: request.studentId }, select: { firstName: true, lastName: true, admissionNumber: true } })
        : null;
      const cls = request.classId
        ? await this.prisma.class.findUnique({ where: { id: request.classId }, select: { name: true } })
        : null;

      const saved = await this.prisma.generatedReport.create({
        data: {
          schoolId: request.schoolId,
          reportType: request.type,
          title,
          studentId: request.studentId || null,
          recipientType: request.options?.recipientType || 'STUDENT',
          recipientUserId: request.teacherUserId || null,
          className: cls?.name || null,
          classId: request.classId || null,
          termId: request.termId || null,
          fileName,
          fileUrl: result.url,
          templateId: request.templateId || null,
          generatedById: request.options?.userId || 'system',
          generatedByName: request.options?.userName || 'System',
          status: result.url ? 'COMPLETED' : 'FAILED',
          metadata: metadata as any,
        },
      });
      persistedId = saved.id;
    } catch (err) {
      this.logger.warn(`Failed to persist report metadata: ${err.message}`);
    }

    const report: ReportGenerationResult = {
      id: persistedId || `report-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
      type: request.type,
      schoolId: request.schoolId,
      studentId: request.studentId,
      classId: request.classId,
      termId: request.termId,
      templateId: request.templateId,
      pdfUrl: result.url,
      publicId: result.publicId,
      fileName,
      title,
      metadata,
      generatedAt: new Date(),
    };

    this.logger.log(
      `Generated ${request.type} report in ${elapsed}ms for school ${request.schoolId}` +
      (request.studentId ? ` student ${request.studentId}` : '') +
      (request.classId ? ` class ${request.classId}` : ''),
    );

    // Cache the PDF buffer for direct download (avoids Cloudinary round-trip corruption)
    if (result.buffer) {
      const cacheKey = `${request.schoolId}_${request.studentId || ''}_${request.classId || ''}_${request.termId || ''}_${request.type}_${Date.now()}`;
      this.pdfBuffers.set(cacheKey, result.buffer);
      // Auto-evict after 30 minutes
      setTimeout(() => this.pdfBuffers.delete(cacheKey), 30 * 60 * 1000);
      (report as any)._bufferKey = cacheKey;
    }

    return report;
  }

  async assertClassTeacherReportCardGenerationAllowed(
    user: any,
    request: { classId?: string; studentId?: string; termId?: string },
  ) {
    const roles = (user?.roles || []).map((role: string) => String(role).toUpperCase().replace(/\s+/g, ''));
    if (!roles.includes('CLASSTEACHER')) return;

    let classId = request.classId;
    if (!classId && request.studentId) {
      const enrollment = await this.prisma.enrollment.findFirst({
        where: { studentId: request.studentId, status: 'ACTIVE', class: { schoolId: user.schoolId } },
        select: { classId: true },
        orderBy: { createdAt: 'desc' },
      });
      classId = enrollment?.classId;
    }
    if (!classId) throw new ForbiddenException('A class is required before generating report cards.');

    const classRecord = await this.prisma.class.findFirst({
      where: { id: classId, schoolId: user.schoolId },
      select: { id: true, classTeacherId: true, reportTemplateId: true },
    });
    if (!classRecord) throw new ForbiddenException('The selected class is not available in your school.');

    const assigned = classRecord.classTeacherId === user.id || await this.prisma.classTeacherAssignment.findFirst({
      where: {
        teacherId: user.id,
        classId,
        schoolId: user.schoolId,
        isActive: true,
        ...(request.termId ? { academicYear: { terms: { some: { id: request.termId } } } } : {}),
      },
      select: { id: true },
    });
    if (!assigned) throw new ForbiddenException('You can only generate report cards for your assigned class.');

    const [school, template, stampTemplate] = await Promise.all([
      this.prisma.school.findUnique({ where: { id: user.schoolId }, select: { headTeacherName: true } }),
      classRecord.reportTemplateId
        ? this.prisma.reportTemplate.findFirst({
            where: { id: classRecord.reportTemplateId, schoolId: user.schoolId, templateType: 'REPORT_CARD' },
            select: { id: true },
          })
        : this.prisma.reportTemplate.findFirst({
            where: { schoolId: user.schoolId, templateType: 'REPORT_CARD', isDefault: true },
            select: { id: true },
          }),
      this.prisma.stampTemplate.findFirst({
        where: { schoolId: user.schoolId, isDefault: true, status: 'PUBLISHED', isActive: true },
        select: { id: true },
      }),
    ]);

    if (!school?.headTeacherName?.trim()) {
      throw new ForbiddenException('The Director must configure the Head Teacher name before report cards can be generated.');
    }
    if (!stampTemplate) {
      throw new ForbiddenException('The Director must publish and set the official stamp as the school default before report cards can be generated.');
    }
    if (!template) {
      throw new ForbiddenException('The Director must set a default Report Hub report-card template before report cards can be generated.');
    }

    const headSignatory = await this.prisma.templateSignatory.findFirst({
      where: {
        templateId: template.id,
        isRequired: true,
        OR: [
          { role: 'HEAD_TEACHER' },
          { role: 'Head Teacher' },
          { label: { contains: 'Head Teacher', mode: 'insensitive' } },
        ],
        signatureId: { not: null },
      },
      select: { signature: { select: { id: true, status: true } } },
    });
    if (!headSignatory?.signature || headSignatory.signature.status !== 'ACTIVE') {
      throw new ForbiddenException('The Director must bind an active Head Teacher signature to the default report-card template before you can generate report cards.');
    }
  }

  async generateBulkReports(
    request: ReportGenerationRequest & { studentIds?: string[] },
  ): Promise<ReportGenerationResult[]> {
    const reports: ReportGenerationResult[] = [];

    if (request.type === ReportType.CLASS_REPORT && request.classId && request.termId) {
      // Generate ONE signed report card PER STUDENT so each card's Class Teacher
      // signature is scoped to that student's specific class (never cross-signed).
      // Run with limited concurrency so large classes don't blow the request timeout.
      return this.generateClassReportCards(request);
    }

    if (request.type === ReportType.CERTIFICATE && request.classId && request.termId && request.options?.awardCategory) {
      const sheet = await this.prisma.resultSheet.findFirst({
        where: { classId: request.classId, termId: request.termId, schoolId: request.schoolId },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (!sheet) return reports;
      const candidates = await this.resultsManagement.getTopPerformers(sheet.id, {
        category: request.options.awardCategory,
        subjectId: request.options.subjectId,
        limit: request.options.topLimit,
      });
      request = { ...request, studentIds: candidates.performers.map((p: any) => p.studentId) } as any;
    }

    if (
      request.type === ReportType.ATTENDANCE_REPORT ||
      request.type === ReportType.ANALYTICS_SUMMARY ||
      request.type === ReportType.MARK_SCHEDULE ||
      request.type === ReportType.RANKING_REPORT
    ) {
      // These types generate a single report per class/school
      try {
        const report = await this.generateReport(request);
        reports.push(report);
      } catch (error) {
        this.logger.error(`Failed to generate bulk ${request.type}: ${error.message}`);
      }
      return reports;
    }

    // Per-student bulk types (TRANSCRIPT, CERTIFICATE, PERFORMANCE_REPORT) — run
    // with limited concurrency so large batches don't blow the request timeout.
    const studentIds = request.studentIds?.length
      ? request.studentIds
      : request.studentId
        ? [request.studentId]
        : request.classId && request.termId
          ? (await this.prisma.enrollment.findMany({
              where: { classId: request.classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
              select: { studentId: true },
            })).map(e => e.studentId)
          : [];

    let index = 0;
    const worker = async () => {
      while (index < studentIds.length) {
        const studentId = studentIds[index++];
        try {
          const report = await this.generateReport({
            ...request,
            studentId,
          });
          reports.push(report);
        } catch (error) {
          this.logger.error(
            `Failed to generate ${request.type} for student ${studentId}: ${error.message}`,
          );
        }
      }
    };

    const workers = Array.from({ length: Math.min(3, studentIds.length || 1) }, worker);
    await Promise.all(workers);
    return reports;
  }

  private async buildTeacherAwardEvidence(request: ReportGenerationRequest, teacher: any): Promise<{ category: string; statement: string; evidence: Record<string, any> }> {
    const category = String(request.options?.awardCategory || '').toUpperCase();
    if (!['TEACHER_SERVICE', 'TEACHER_PERFORMANCE', 'TEACHER_HONORARY'].includes(category)) {
      throw new BadRequestException('Teacher certificates must use a specific category: service, performance, or honorary.');
    }

    if (category === 'TEACHER_SERVICE') {
      if (!teacher.teacher?.hireDate) throw new BadRequestException('A verified hire date is required for a Teacher Service Award.');
      const start = new Date(teacher.teacher.hireDate);
      const now = new Date();
      let years = now.getFullYear() - start.getFullYear();
      if (now.getMonth() < start.getMonth() || (now.getMonth() === start.getMonth() && now.getDate() < start.getDate())) years--;
      if (years < 1) throw new BadRequestException('Teacher Service Awards require at least one completed year of verified service.');
      return { category, statement: `In recognition of ${years} completed year${years === 1 ? '' : 's'} of dedicated service to the school.`, evidence: { hireDate: start.toISOString().slice(0, 10), completedServiceYears: years } };
    }

    if (category === 'TEACHER_HONORARY') {
      const citation = String(request.options?.achievementCitation || '').trim();
      if (citation.length < 15) throw new BadRequestException('An honorary award requires a specific achievement citation of at least 15 characters.');
      return { category, statement: citation, evidence: { achievementCitation: citation, evidenceReference: request.options?.evidenceReference || null } };
    }

    if (!request.termId) throw new BadRequestException('A term is required to calculate a Teacher Performance Award.');
    const term = await this.prisma.term.findUnique({ where: { id: request.termId }, select: { academicYearId: true } });
    const assignments = await this.prisma.teachingAssignment.findMany({
      where: { teacherId: teacher.id, schoolId: request.schoolId, academicYearId: term?.academicYearId },
      select: { classId: true, subjectId: true, class: { select: { name: true } }, subject: { select: { name: true } } },
    });
    if (!assignments.length) throw new BadRequestException('Teacher Performance Awards require at least one verified subject assignment for the selected academic year.');
    const rows = await this.prisma.computedResult.findMany({
      where: { termId: request.termId, schoolId: request.schoolId, status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] }, OR: assignments.map(a => ({ classId: a.classId, subjectId: a.subjectId })) },
      select: { classId: true, subjectId: true, finalPercentage: true, totalRawScore: true },
    });
    const scored = rows.filter(r => r.finalPercentage != null || r.totalRawScore != null);
    if (!scored.length) throw new BadRequestException('Teacher Performance Awards require assessed student results in the selected subjects.');
    const scoreOf = (row: any) => row.finalPercentage ?? row.totalRawScore ?? 0;
    const average = scored.reduce((sum, row) => sum + scoreOf(row), 0) / scored.length;
    const passRate = scored.filter(row => scoreOf(row) >= 40).length / scored.length * 100;
    if (average < 60) throw new BadRequestException(`Teacher Performance Awards require at least a 60% average student result; the calculated average is ${average.toFixed(1)}%.`);
    if (passRate < 70) throw new BadRequestException(`Teacher Performance Awards require at least a 70% student pass rate; the calculated pass rate is ${passRate.toFixed(1)}%.`);
    const best = assignments.map(a => ({ assignment: a, rows: scored.filter(r => r.classId === a.classId && r.subjectId === a.subjectId) })).filter(x => x.rows.length).sort((a, b) => b.rows.reduce((s, r) => s + scoreOf(r), 0) / b.rows.length - a.rows.reduce((s, r) => s + scoreOf(r), 0) / a.rows.length)[0];
    const bestAverage = best ? best.rows.reduce((s, r) => s + scoreOf(r), 0) / best.rows.length : average;
    const subjectLabel = best ? `${best.assignment.subject.name} (${best.assignment.class.name})` : 'assigned subjects';
    return { category, statement: `For measurable impact across ${assignments.length} assigned subject class${assignments.length === 1 ? '' : 'es'}: ${average.toFixed(1)}% average student result and ${passRate.toFixed(1)}% pass rate. Strongest area: ${subjectLabel} at ${bestAverage.toFixed(1)}%.`, evidence: { assignments: assignments.map(a => ({ subject: a.subject.name, class: a.class.name })), assessedResults: scored.length, studentAverage: Number(average.toFixed(2)), passRate: Number(passRate.toFixed(2)), strongestAssignmentAverage: Number(bestAverage.toFixed(2)) } };
  }

  private async enforceStudentCertificateEligibility(request: ReportGenerationRequest, certificate: any, performance: any): Promise<void> {
    const rules = (certificate.eligibilityRules || {}) as any;
    const code = String(rules.code || certificate.awardCategory || '').toUpperCase();
    if (!['DEANS_LIST', 'HONOR_ROLL', 'PRINCIPALS_AWARD', 'GRADUATION', 'COMPLETION'].includes(code)) return;
    if (!request.studentId || !request.termId || !performance) {
      throw new BadRequestException(`${code.replace(/_/g, ' ')} certificates require a student and a term with assessed results.`);
    }
    if (rules.requiresPublishedResults && !(await this.hasPublishedResults(request.studentId, request.termId, request.schoolId))) {
      throw new BadRequestException(`${code.replace(/_/g, ' ')} certificates require published results for the selected term.`);
    }

    const average = Number(performance.termSummary?.overallPercentage ?? 0);
    const attendance = Number(performance.attendance?.attendanceRate ?? 0);
    const subjects = (performance.subjectBreakdown || []).filter((subject: any) => subject.finalPercentage != null || subject.totalRawScore != null);
    const minimumSubject = Number(rules.minimumSubjectPercentage ?? 0);
    const failedSubjects = subjects.filter((subject: any) => Number(subject.finalPercentage ?? subject.totalRawScore) < minimumSubject);
    const failures: string[] = [];
    if (!subjects.length) failures.push('at least one assessed subject is required');
    if (rules.requiresSecondaryFinalClass && !/grade\s*12|form\s*6|sixth\s*form|final\s*year/i.test(String(performance.class?.name || ''))) {
      failures.push('the student must be enrolled in the final secondary class (for example Grade 12 or Form 6)');
    }
    if (average < Number(rules.minimumAverage ?? 0)) failures.push(`overall average must be at least ${rules.minimumAverage}% (calculated ${average.toFixed(1)}%)`);
    if (minimumSubject > 0 && failedSubjects.length) failures.push(`every subject must be at least ${minimumSubject}% (below minimum: ${failedSubjects.map((subject: any) => subject.subjectName).join(', ')})`);
    if (rules.requiredClassRank != null && Number(performance.termSummary?.classRank) !== Number(rules.requiredClassRank)) failures.push(`the student must be ranked #${rules.requiredClassRank} in class`);
    if (attendance < Number(rules.minimumAttendance ?? 0)) failures.push(`attendance must be at least ${rules.minimumAttendance}% (calculated ${attendance.toFixed(1)}%)`);
    if (rules.requiresAllSubjectsPassed && failedSubjects.length) failures.push('all subjects must be passed');
    if (failures.length) throw new BadRequestException(`Certificate eligibility failed: ${failures.join('; ')}.`);
  }

  async downloadPdf(reportUrl: string): Promise<Buffer> {
    const response = await fetch(reportUrl);
    if (!response.ok) {
      throw new BadRequestException('Failed to download PDF');
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  getCachedPdfBuffer(bufferKey: string): Buffer | null {
    return this.pdfBuffers.get(bufferKey) || null;
  }

  async listReports(
    schoolId: string,
    filters: {
      reportType?: ReportType;
      classId?: string;
      studentId?: string;
      termId?: string;
      status?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const page = filters.page || 1;
    const limit = Math.min(filters.limit || 20, 100);
    const skip = (page - 1) * limit;

    const where: any = { schoolId };
    if (filters.reportType) where.reportType = filters.reportType;
    if (filters.classId) where.classId = filters.classId;
    if (filters.studentId) where.studentId = filters.studentId;
    if (filters.termId) where.termId = filters.termId;
    if (filters.status) where.status = filters.status;

    const [reports, total] = await Promise.all([
      this.prisma.generatedReport.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.generatedReport.count({ where }),
    ]);

    return {
      reports,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getReportById(id: string, schoolId: string) {
    const report = await this.prisma.generatedReport.findFirst({
      where: { id, schoolId },
    });
    if (!report) {
      throw new NotFoundException('Report not found');
    }
    return report;
  }

  async deleteReport(id: string, schoolId: string) {
    const report = await this.prisma.generatedReport.findFirst({
      where: { id, schoolId },
    });
    if (!report) {
      throw new NotFoundException('Report not found');
    }
    await this.prisma.generatedReport.delete({ where: { id } });
    return { deleted: true };
  }

  private buildReportTitle(type: ReportType, request: ReportGenerationRequest): string {
    const config = REPORT_TYPE_CONFIG[type];
    const parts: string[] = [config.label];
    if (request.studentId) parts.push(`Student ${request.studentId}`);
    if (request.classId) parts.push(`Class ${request.classId}`);
    if (request.termId) parts.push(`Term ${request.termId}`);
    return parts.join(' — ');
  }

  private async generateReportCard(request: ReportGenerationRequest) {
    const studentId = request.studentId!;
    const termId = request.termId!;
    const schoolId = request.schoolId;

    const rendered = await this.renderReportCardWithTemplate(request);
    if (rendered) {
      const classCtx = rendered.engineData?.class
        ? {
            classId: rendered.engineData.class.id ?? null,
            className: rendered.engineData.class.name ?? null,
            classTeacherId: rendered.engineData.class.classTeacherId ?? null,
            classTeacherName: rendered.engineData.class.classTeacherName ?? null,
            includeDigitalStamp: rendered.engineData.class.includeDigitalStamp ?? null,
            includeDigitalSignature: rendered.engineData.class.includeDigitalSignature ?? null,
          }
        : null;
      const html = await this.attachReportAuthenticity(schoolId, rendered, classCtx);
      return this.templateRenderer.renderPdfFromHtml(schoolId, rendered.templateId, html);
    }

    const selectedTemplate = request.templateId
      ? await this.prisma.reportTemplate.findFirst({ where: { id: request.templateId, schoolId } })
      : null;
    if ((selectedTemplate?.metadata as any)?.enhancedProfessional) {
      const preview = await this.previewReportCardHtml(request);
      return this.templateRenderer.renderPdfFromHtml(schoolId, selectedTemplate.id, preview.html);
    }

    // Last resort: use the curriculum report card pipeline
    return this.reportCardService.generateCurriculumReportCardPdf(schoolId, studentId, termId, request.examType);
  }

  /**
   * When the report template opts in via includeStamp, finalize a canonical
   * Digital Stamp Engine verification record and append the authenticity block
   * (stamp, serial, date, QR, verification code/URL) to the rendered HTML.
   * Fail-safe: any error (or opt-out) returns the HTML unchanged.
   */
  private async attachReportAuthenticity(
    schoolId: string,
    rendered: { html: string; templateId: string },
    classContext?: { classId?: string | null; className?: string | null; classTeacherId?: string | null; classTeacherName?: string | null; includeDigitalStamp?: boolean | null; includeDigitalSignature?: boolean | null } | null,
  ): Promise<string> {
    try {
      const auth = await this.templateRenderer.finalizeReportAuthenticity(schoolId, rendered.templateId, classContext, {
        includeStamp: classContext?.includeDigitalStamp ?? undefined,
        includeSignature: classContext?.includeDigitalSignature ?? undefined,
      } as any);
      if (!auth) return rendered.html;

      const html = rendered.html
        .replace(/\{\{\s*digital_stamp\s*\}\}/g, auth.placeholders.digital_stamp || '')
        .replace(/\{\{\s*digital_signature\s*\}\}/g, auth.placeholders.digital_signature || '')
        .replace(/\{\{\s*verification_qr\s*\}\}/g, auth.placeholders.verification_qr || '')
        .replace(/\{\{\s*document_serial\s*\}\}/g, auth.placeholders.document_serial || '')
        .replace(/\{\{\s*document_hash\s*\}\}/g, auth.placeholders.document_hash || '')
        .replace(/\{\{\s*issued_date\s*\}\}/g, auth.placeholders.issued_date || '')
        .replace(/\{\{\s*issued_timestamp\s*\}\}/g, auth.placeholders.issued_timestamp || '');

      const verifyUrl = auth.verificationUrl;
      const stampSvg = (auth.placeholders.digital_stamp || '').replace(
        /<svg /i,
        '<svg style="width:100%;height:auto;display:block;" ',
      );
      const block = `
      <div style="page-break-inside:avoid;margin-top:22px;padding:14px 16px;border:1px solid #d1d5db;border-radius:8px;background:#f9fafb;">
        <table style="width:100%;border-collapse:collapse;">
          <tr>
            <td style="width:150px;vertical-align:middle;text-align:center;padding:0;">
              ${stampSvg}
            </td>
            <td style="width:110px;vertical-align:middle;text-align:center;padding:0;">
              ${auth.placeholders.verification_qr || ''}
            </td>
          </tr>
        </table>
        <div style="font-size:11px;line-height:1.55;color:#374151;">
          <div style="font-weight:700;color:#111827;margin-bottom:3px;">Digitally Verified Document</div>
          <div>Serial: <strong>${auth.placeholders.document_serial || ''}</strong></div>
          <div>Issued: ${auth.placeholders.issued_timestamp || auth.placeholders.issued_date || ''}</div>
          <div>Verification code: <strong>${auth.verificationCode}</strong></div>
          <div>Verify online: <a href="${verifyUrl}">${verifyUrl}</a></div>
        </div>
      </div>
      ${auth.placeholders.digital_signature || ''}`;
      return html.includes('</body>') ? html.replace('</body>', `${block}\n</body>`) : `${html}\n${block}`;
    } catch (e: any) {
      this.logger.warn(`Report authenticity attach skipped: ${e?.message ?? e}`);
      return rendered.html;
    }
  }

  /**
   * Renders the professional report card HTML using the school's template
   * (explicit -> default -> any template with components). Returns null when
   * no template with components is configured so callers can fall back to the
   * basic curriculum pipeline.
   */
  private async renderReportCardWithTemplate(request: ReportGenerationRequest): Promise<{
    html: string;
    templateId: string;
    engineData: any;
  } | null> {
    const studentId = request.studentId!;
    const termId = request.termId!;
    const schoolId = request.schoolId;

    // Stamps/signatures are a standard report-card capability for every school
    // (Primary and Secondary alike), not a PREMIUM-only add-on. Always ensure
    // the professional template exists so every institution can render stamps.
    await this.reportTemplateBuilder.ensureEnhancedProfessionalTemplate(schoolId);

    if (!request.templateId) {
      const enrollment = await this.prisma.enrollment.findFirst({
        where: { studentId, academicYear: { terms: { some: { id: termId } } }, status: 'ACTIVE' },
        select: { classId: true },
      });
      if (enrollment?.classId) {
        const classTemplate = await this.prisma.class.findUnique({ where: { id: enrollment.classId }, select: { reportTemplateId: true } });
        request.templateId = classTemplate?.reportTemplateId || undefined;
      }
    }

    // Resolve template: explicit -> school default -> any template with components.
    // This guarantees report cards always render with the school's professional
    // Web Platform template rather than silently falling back to the basic
    // curriculum pipeline.
    let template = request.templateId
      ? await this.prisma.reportTemplate.findFirst({
           where: { id: request.templateId, schoolId, templateType: 'REPORT_CARD' },
          include: { components: true },
        })
      : null;

    if (!template) {
      template = await this.prisma.reportTemplate.findFirst({
        where: { schoolId, isDefault: true, templateType: 'REPORT_CARD' },
        include: { components: true },
      });
    }

    if (!template || !template.components || template.components.length === 0) {
      if ((template?.metadata as any)?.enhancedProfessional) return null;
      template = await this.prisma.reportTemplate.findFirst({
        where: { schoolId, templateType: 'REPORT_CARD', components: { some: {} } },
        include: { components: true },
        orderBy: { updatedAt: 'desc' },
      });
    }

    if (!template || !template.components || template.components.length === 0) {
      return null;
    }

    request.templateId = template.id;
    const templateMetadata = (template.metadata as any) || {};
    const professionalHbs = Boolean(
      templateMetadata.enhancedProfessional ||
      templateMetadata.professionalHbs ||
      templateMetadata.source === 'system-seed' ||
      templateMetadata.source === 'marketplace-download',
    );
    if (professionalHbs) {
      const enhanced = await this.reportCardService.generateEnhancedReportCardHtml(
        schoolId,
        studentId,
        termId,
        template.id,
        request.examType,
      );
      return { html: enhanced.html, templateId: template.id, engineData: enhanced.data };
    }

    const engineData = await this.reportCardEngine.generateReportCardData(
      studentId, termId, schoolId, request.examType,
    );
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    const html = await this.templateRenderer.renderPreview(
      schoolId,
      template.id,
      this.buildTemplateRenderData(engineData, school),
    );
    return { html, templateId: template.id, engineData };
  }

  /**
   * Maps report-card engine data into the shape the template renderer's
   * components expect (tables, charts, narratives, remarks, rankings, etc.).
   */
  private buildTemplateRenderData(engineData: any, school?: any) {
    const termSummary = engineData?.termSummary || {};
    const breakdown = engineData?.subjectBreakdown || [];
    const toList = (v: any) => {
      if (!v) return '';
      if (Array.isArray(v)) return v.filter(Boolean).join('; ');
      return String(v);
    };
    const toArray = (v: any) => {
      if (!v) return [];
      if (Array.isArray(v)) return v.filter(Boolean);
      return [String(v)];
    };
    const overallPct = termSummary.overallPercentage;
    const gradingSystemName = engineData?.class?.level ?? engineData?.class?.name ?? null;
    const engineEligibility = engineData?.eligibility as any;
    const computedEligibility = engineEligibility && typeof engineEligibility.status === 'string'
      ? engineEligibility
      : checkEczEligibility(
          (breakdown || []).filter((s: any) => !s.isAbsent && (s.finalPercentage ?? s.totalRawScore) != null).map((s: any) => ({
            name: s.subjectName,
            score: s.finalPercentage ?? s.totalRawScore,
            grade: s.finalGrade,
            points: s.points,
          })),
          detectEczGradingSystem(gradingSystemName),
        );
    const bestSixTotal = typeof computedEligibility.bestSixTotal === 'number'
      ? computedEligibility.bestSixTotal
      : engineData.bestSixTotal ?? 0;
    const eligibilityStatus = computedEligibility?.status ?? 'NONE';
    return {
      ...engineData,
      schoolName: school?.name,
      schoolLogo: school?.logoUrl || school?.logo,
      subjects: breakdown.map((s: any) => ({
        subject: s.subjectName,
        score: s.isAbsent ? null : s.finalPercentage ?? s.totalRawScore,
        grade: s.isAbsent ? null : s.finalGrade,
        points: s.isAbsent ? null : s.points,
        remark: s.isAbsent ? `ABSENT (${s.absentCode || 'X'})` : s.finalRemark,
        isAbsent: s.isAbsent === true,
        absentCode: s.isAbsent ? (s.absentCode || 'X') : null,
      })) || [],
      summary: {
        totalMarks: breakdown.reduce((sum: number, s: any) => sum + (s.totalRawScore || 0), 0) || 0,
        average: engineData.bestSubjectsAverage || 0,
        totalPoints: engineData.totalPoints || 0,
        positionInClass: termSummary.classRank || 0,
        totalStudents: termSummary.classSize || 0,
        bestSixTotal,
        eligibleForUniversity: computedEligibility?.universityEligible ? 'YES' : 'NO',
        eligibilityStatus,
        universityEligible: computedEligibility?.universityEligible ?? false,
        certificateEligible: computedEligibility?.certificateAwarded ?? false,
        certificateName: computedEligibility?.certificateName ?? 'School Certificate',
        sciencePassed: computedEligibility?.sciencePassed ?? false,
        scienceSubject: computedEligibility?.scienceSubject
          ? {
              name: computedEligibility.scienceSubject.name,
              score: computedEligibility.scienceSubject.score,
              grade: computedEligibility.scienceSubject.grade,
              points: computedEligibility.scienceSubject.points,
            }
          : null,
        eligibilityDisplay: eligibilityStatus === 'UNIVERSITY'
          ? 'Eligible for University'
          : eligibilityStatus === 'CERTIFICATE'
            ? `${computedEligibility?.certificateName ?? 'School Certificate'} Only`
            : 'Not Eligible',
      },
      teacherComment: termSummary.teacherRemarks || '',
      headComment: engineData.headComment || '',
      aiNarrative: toList(termSummary.aiInsights),
      strengths: toArray(termSummary.strengths),
      weaknesses: toArray(termSummary.weaknesses),
      recommendations: toArray(termSummary.recommendations),
      promotionStatus: overallPct != null ? (overallPct >= 50 ? 'PROMOTED' : 'REPEAT') : '',
      rankings: termSummary.classRank
        ? [{
            studentName: `${engineData?.student?.firstName || ''} ${engineData?.student?.lastName || ''}`.trim(),
            totalPoints: engineData.totalPoints || 0,
            average: engineData.bestSubjectsAverage || 0,
          }]
        : [],
      charts: {
        bar: {
          labels: breakdown.map((s: any) => (s.subjectName || '').slice(0, 8)),
          values: breakdown.map((s: any) => s.finalPercentage ?? s.totalRawScore ?? 0),
          title: 'Subject Performance',
          color: '#1e3a8a',
        },
      },
    };
  }

  /**
   * Generates the professional report card HTML for in-platform viewing
   * ("View Report Card"). Uses the school template when available, otherwise
   * renders a complete standalone report card from the report card engine data.
   */
  async previewReportCardHtml(request: ReportGenerationRequest): Promise<{ html: string; data: any }> {
    const rendered = await this.renderReportCardWithTemplate(request);
    if (rendered) {
      return { html: rendered.html, data: rendered.engineData };
    }

    const studentId = request.studentId!;
    const termId = request.termId!;
    const schoolId = request.schoolId;
    const engineData = await this.reportCardEngine.generateReportCardData(studentId, termId, schoolId, request.examType);
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    const html = this.buildFallbackReportCardHtml(engineData, school);
    return { html, data: engineData };
  }

  private buildFallbackReportCardHtml(engineData: any, school: any): string {
    const subjects = engineData?.subjectBreakdown || [];
    const summary = engineData?.termSummary || {};
    const student = engineData?.student || {};
    const cls = engineData?.class || {};
    const term = engineData?.term || {};
    const attendance = engineData?.attendance || {};

    const hasWeightedExamComponents = Boolean(engineData?.assessmentSummary?.hasWeightedExamComponents);
    const comparisonRows = (engineData?.assessmentSummary?.comparisons || []).map((s: any) => {
      const mid = s.midTermIsAbsent ? 'ABSENT' : s.midTermPercentage != null ? `${Number(s.midTermPercentage).toFixed(1)}%` : '—';
      const end = s.endTermIsAbsent ? 'ABSENT' : s.endTermPercentage != null ? `${Number(s.endTermPercentage).toFixed(1)}%` : '—';
      const change = s.changeDisplay || (s.midTermPercentage != null && s.endTermPercentage != null
        ? `${Number(s.endTermPercentage - s.midTermPercentage) >= 0 ? '+' : ''}${Number(s.endTermPercentage - s.midTermPercentage).toFixed(1)}%`
        : '—');
      return `<tr><td style="padding:7px 8px;border:1px solid #e5e7eb;font-size:11px;font-weight:600;">${s.subjectName || ''}</td><td style="padding:7px 8px;border:1px solid #e5e7eb;text-align:center;font-size:11px;">${mid}</td><td style="padding:7px 8px;border:1px solid #e5e7eb;text-align:center;font-size:11px;">${end}</td><td style="padding:7px 8px;border:1px solid #e5e7eb;text-align:center;font-size:11px;">${change}</td></tr>`;
    }).join('');
    const subjectRows = subjects.map((s: any, i: number) =>
      `<tr style="background:${i % 2 === 0 ? 'white' : '#f8fafc'};">
        <td style="padding:7px 8px;border:1px solid #e5e7eb;font-size:11px;font-weight:600;">${s.subjectName || ''}</td>
        ${hasWeightedExamComponents ? `<td style="padding:7px 8px;border:1px solid #e5e7eb;text-align:center;font-size:11px;">${s.midTermPercentage != null ? `${s.midTermPercentage}%` : '—'}</td><td style="padding:7px 8px;border:1px solid #e5e7eb;text-align:center;font-size:11px;">${s.endTermPercentage != null ? `${s.endTermPercentage}%` : '—'}</td><td style="padding:7px 8px;border:1px solid #e5e7eb;text-align:center;font-size:10px;">${s.weightingLabel || 'See configuration'}</td>` : ''}
         <td style="padding:7px 8px;border:1px solid #e5e7eb;text-align:center;font-size:11px;font-weight:bold;color:${s.isAbsent ? '#92400e' : '#111827'};">${s.isAbsent ? `ABSENT (${s.absentCode || 'X'})` : (() => { const score = s.finalPercentage ?? s.totalRawScore; return score != null ? score.toFixed(1) + '%' : ''; })()}</td>
         <td style="padding:7px 8px;border:1px solid #e5e7eb;text-align:center;font-size:11px;">${s.finalGrade || ''}</td>
         <td style="padding:7px 8px;border:1px solid #e5e7eb;text-align:center;font-size:11px;">${s.points != null ? s.points : ''}</td>
        <td style="padding:7px 8px;border:1px solid #e5e7eb;font-size:10px;color:#555;">${s.finalRemark || ''}</td>
      </tr>`
    ).join('');

    const strengths = Array.isArray(summary.strengths) && summary.strengths.length
      ? `<ul style="margin:4px 0;padding-left:18px;">${summary.strengths.map((x: string) => `<li style="font-size:11px;color:#166534;">${x}</li>`).join('')}</ul>`
      : '';
    const weaknesses = Array.isArray(summary.weaknesses) && summary.weaknesses.length
      ? `<ul style="margin:4px 0;padding-left:18px;">${summary.weaknesses.map((x: string) => `<li style="font-size:11px;color:#b91c1c;">${x}</li>`).join('')}</ul>`
      : '';

    const stat = (label: string, value: string, bg: string, color: string) =>
      `<div style="flex:1;min-width:110px;background:${bg};padding:10px;border-radius:8px;text-align:center;">
        <div style="font-size:20px;font-weight:bold;color:${color};">${value}</div>
        <div style="font-size:10px;color:#666;font-weight:600;">${label}</div>
      </div>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>Report Card</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Arial, sans-serif; font-size: 12px; color: #111827; line-height: 1.5; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  table { page-break-inside: avoid; width: 100%; border-collapse: collapse; }
  @media print { body { margin: 0; padding: 0; } }
</style>
</head>
<body>
  <div style="text-align:center;border-bottom:2px solid #1a365d;padding-bottom:12px;margin-bottom:18px;">
    ${school?.logoUrl ? `<img src="${school.logoUrl}" alt="School Logo" style="height:54px;margin-bottom:6px;"/>` : ''}
    <div style="font-size:24px;font-weight:bold;color:#1a365d;">${school?.name || 'School'}</div>
    <div style="font-size:14px;color:#374151;margin-top:3px;">Academic Report Card — ${term?.name || ''} (${engineData?.academicYear?.name || ''})</div>
  </div>

  <div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:16px;">
    <div style="font-size:12px;line-height:1.7;">
      <div><strong>Student:</strong> ${student?.firstName || ''} ${student?.lastName || ''}</div>
      <div><strong>Admission No:</strong> ${student?.admissionNumber || ''}</div>
      <div><strong>Class:</strong> ${cls?.name || ''}</div>
    </div>
    <div style="text-align:right;font-size:12px;line-height:1.7;">
      <div><strong>Term:</strong> ${term?.name || ''}</div>
      <div><strong>Year:</strong> ${engineData?.academicYear?.name || ''}</div>
      <div><strong>Exam:</strong> ${engineData?.examType === 'MID_TERM' ? 'Mid-Term' : engineData?.examType === 'END_TERM' ? 'End-of-Term' : (engineData?.examType || 'End-of-Term')}</div>
      <div><strong>Generated:</strong> ${new Date().toLocaleDateString()}</div>
    </div>
  </div>

  <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:18px;">
    ${stat('Average', summary.overallPercentage != null ? summary.overallPercentage.toFixed(1) + '%' : '—', '#eff6ff', '#2563eb')}
    ${stat('GPA', summary.gpa != null ? summary.gpa : '—', '#f0fdf4', '#16a34a')}
    ${stat('Total Points', summary.totalPoints != null ? String(summary.totalPoints) : '—', '#fefce8', '#ca8a04')}
    ${stat('Position', summary.classRank != null ? '#' + summary.classRank + ' of ' + (summary.classSize || '—') : '—', '#f5f3ff', '#7c3aed')}
    ${stat('Attendance', attendance.attendanceRate != null ? attendance.attendanceRate + '%' : '—', '#fff7ed', '#ea580c')}
  </div>

  <table>
    <thead>
      <tr style="background:#1a365d;color:white;">
        <th style="padding:8px;border:1px solid #1a365d;text-align:left;font-size:11px;">Subject</th>
        ${hasWeightedExamComponents ? '<th style="padding:8px;border:1px solid #1a365d;text-align:center;font-size:11px;">Mid-Term</th><th style="padding:8px;border:1px solid #1a365d;text-align:center;font-size:11px;">End-Term</th><th style="padding:8px;border:1px solid #1a365d;text-align:center;font-size:11px;">Weighting</th>' : ''}
        <th style="padding:8px;border:1px solid #1a365d;text-align:center;font-size:11px;">Score</th>
        <th style="padding:8px;border:1px solid #1a365d;text-align:center;font-size:11px;">Grade</th>
        <th style="padding:8px;border:1px solid #1a365d;text-align:center;font-size:11px;">Points</th>
        <th style="padding:8px;border:1px solid #1a365d;text-align:left;font-size:11px;">Remark</th>
      </tr>
    </thead>
     <tbody>${subjectRows || `<tr><td colspan="${hasWeightedExamComponents ? 8 : 5}" style="padding:10px;border:1px solid #e5e7eb;text-align:center;font-size:12px;">No subject results available.</td></tr>`}</tbody>
   </table>

   ${!hasWeightedExamComponents && comparisonRows ? `<div style="margin-top:18px;"><h3 style="font-size:13px;color:#1a365d;margin-bottom:6px;">Mid-Term and End-of-Term Comparison</h3><table><thead><tr style="background:#1a365d;color:white;"><th style="padding:7px;border:1px solid #1a365d;text-align:left;font-size:11px;">Subject</th><th style="padding:7px;border:1px solid #1a365d;font-size:11px;">Mid-Term</th><th style="padding:7px;border:1px solid #1a365d;font-size:11px;">End-of-Term</th><th style="padding:7px;border:1px solid #1a365d;font-size:11px;">Change</th></tr></thead><tbody>${comparisonRows}</tbody></table><p style="margin-top:5px;font-size:10px;color:#4b5563;">Mid-Term examinations are an important checkpoint in your child's learning. Comparing Mid-Term and End-of-Term results helps you celebrate progress and identify subjects that need extra support. These periods are comparative and are not combined into the final subject score.</p></div>` : ''}

  ${strengths || weaknesses ? `<div style="margin-top:18px;display:flex;gap:24px;">
    ${strengths ? `<div style="flex:1;background:#f0fdf4;padding:10px;border-radius:8px;"><strong style="font-size:12px;color:#15803d;">Strengths</strong>${strengths}</div>` : ''}
    ${weaknesses ? `<div style="flex:1;background:#fef2f2;padding:10px;border-radius:8px;"><strong style="font-size:12px;color:#b91c1c;">Areas for Improvement</strong>${weaknesses}</div>` : ''}
  </div>` : ''}

  ${summary.teacherRemarks ? `<div style="margin-top:18px;padding:10px;background:#f8fafc;border-left:3px solid #1a365d;border-radius:6px;font-size:11px;"><strong>Teacher's Remarks:</strong><br/>${summary.teacherRemarks}</div>` : ''}

  <div style="display:flex;justify-content:space-between;margin-top:28px;padding-top:12px;border-top:1px solid #e5e7eb;">
    <div style="width:40%;"><div style="border-top:1px solid #000;margin-top:28px;font-size:10px;color:#666;">Class Teacher</div></div>
    <div style="width:40%;"><div style="border-top:1px solid #000;margin-top:28px;font-size:10px;color:#666;">Head Teacher</div></div>
  </div>
</body>
</html>`;
  }

  private async generateClassReport(request: ReportGenerationRequest) {
    return this.reportCardService.generateClassCurriculumReportCardsPdf(
      request.schoolId,
      request.classId!,
      request.termId!,
      request.examType,
    );
  }

  /**
   * Generates ONE signed report card per ACTIVE student in the class through the
   * template/signature pipeline (`generateReportCard`). Each student's card is
   * signed with that student's specific Class Teacher + the school Head Teacher,
   * so classes never cross-sign. Runs with limited concurrency for large classes.
   */
  private async generateClassReportCards(request: ReportGenerationRequest): Promise<ReportGenerationResult[]> {
    const reports: ReportGenerationResult[] = [];
    const studentIds = request.studentIds?.length
      ? request.studentIds
      : (request.classId && request.termId
          ? (await this.prisma.enrollment.findMany({
              where: { classId: request.classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
              select: { studentId: true },
            })).map(e => e.studentId)
          : []);

    let index = 0;
    const worker = async () => {
      while (index < studentIds.length) {
        const studentId = studentIds[index++];
        try {
          const report = await this.generateReport({
            ...request,
            type: ReportType.REPORT_CARD,
            studentId,
          });
          reports.push(report);
        } catch (error: any) {
          this.logger.error(
            `Failed to generate signed report card for student ${studentId}: ${error.message}`,
          );
        }
      }
    };

    const workers = Array.from({ length: Math.min(3, studentIds.length || 1) }, worker);
    await Promise.all(workers);
    return reports;
  }

  private async generateTranscript(request: ReportGenerationRequest) {
    return this.reportCardService.generateStudentTranscript(
      request.schoolId,
      request.studentId!,
      request.examType,
    );
  }

  private async generatePerformanceReport(request: ReportGenerationRequest) {
    const [school, term, performance] = await Promise.all([
      this.prisma.school.findUnique({ where: { id: request.schoolId } }),
      this.prisma.term.findUnique({ where: { id: request.termId }, include: { academicYear: true } }),
      this.reportCardEngine.generateReportCardData(request.studentId!, request.termId!, request.schoolId, request.examType),
    ]);
    if (!term) throw new BadRequestException('Term not found');

    const [comparison] = await Promise.all([
      this.reportCardEngine.getClassComparison(request.studentId!, request.termId!, performance.class.id, performance.examType || request.examType).catch(() => []),
    ]);
    const summary = performance.termSummary || {};
    const subjects = performance.subjectBreakdown || [];
    const scoreAverage = summary.overallPercentage ?? (
      subjects.length > 0
        ? subjects.reduce((sum: number, subject: any) => sum + (subject.finalPercentage ?? subject.totalRawScore ?? 0), 0) / subjects.length
        : 0
    );
    const student = performance.student || {};
    const studentName = `${student.firstName || ''} ${student.lastName || ''}`.trim();
    const comparisonMap = new Map((comparison || []).map((item: any) => [item.subjectName, item]));

    const subjectRows = subjects.map((subject: any, index: number) => {
      const score = subject.finalPercentage ?? subject.totalRawScore ?? null;
      const classAverage = comparisonMap.get(subject.subjectName)?.classAverage;
      const difference = score != null && classAverage != null ? score - classAverage : null;
      const gradeStyle = this.gradeColor(subject.finalGrade);
      return `<tr>
        <td class="text-center">${index + 1}</td>
        <td>${subject.subjectName || ''}</td>
        <td class="text-center font-bold" style="color:${this.scoreColor(score)}">${score != null ? `${Number(score).toFixed(1)}%` : '—'}</td>
        <td class="text-center"><span class="grade-badge" style="color:${gradeStyle.text};background:${gradeStyle.bg}">${subject.finalGrade || '—'}</span></td>
        <td class="text-center">${classAverage != null ? `${Number(classAverage).toFixed(1)}%` : '—'}</td>
        <td class="text-center font-semibold" style="color:${difference != null && difference >= 0 ? '#059669' : '#dc2626'}">${difference != null ? `${difference >= 0 ? '+' : ''}${difference.toFixed(1)}%` : '—'}</td>
      </tr>`;
    }).join('');

    const performanceBars = subjects.map((subject: any) => {
      const score = Math.max(0, Math.min(100, Number(subject.finalPercentage ?? subject.totalRawScore ?? 0)));
      return `<div style="display:grid;grid-template-columns:150px 1fr 55px;gap:8px;align-items:center;margin:7px 0;font-size:11px;">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${subject.subjectName || ''}</span>
        <div class="bar-track"><div class="chart-bar" style="width:${score}%;background:${this.scoreColor(score)}"></div></div>
        <strong style="text-align:right;color:${this.scoreColor(score)}">${score.toFixed(1)}%</strong>
      </div>`;
    }).join('');

    const strengths = Array.isArray(summary.strengths) ? summary.strengths : [];
    const weaknesses = Array.isArray(summary.weaknesses) ? summary.weaknesses : [];
    const insights = Array.isArray(summary.aiInsights) ? summary.aiInsights : [];
    const list = (items: string[], color: string, empty: string) => items.length
      ? `<ul style="margin:6px 0;padding-left:18px;color:${color}">${items.map(item => `<li style="margin:3px 0">${item}</li>`).join('')}</ul>`
      : `<p style="margin:6px 0;color:#6b7280">${empty}</p>`;

    const content = `
      ${this.buildMetaBar([
        { label: 'Student', value: studentName },
        { label: 'Admission No.', value: student.admissionNumber || '' },
        { label: 'Class', value: performance.class?.name || '' },
        { label: 'Term', value: term.name },
        { label: 'Academic Year', value: term.academicYear?.name || '' },
        { label: 'Exam', value: performance.examType || request.examType || 'END_TERM' },
      ])}
      <div class="summary-grid">
        <div class="summary-card"><div class="summary-value">${Number(scoreAverage).toFixed(1)}%</div><div class="summary-label">Overall Average</div></div>
        <div class="summary-card"><div class="summary-value">${summary.classRank ? `#${summary.classRank}` : '—'}</div><div class="summary-label">Class Position${summary.classSize ? ` of ${summary.classSize}` : ''}</div></div>
        <div class="summary-card"><div class="summary-value">${summary.overallGrade || '—'}</div><div class="summary-label">Overall Grade</div></div>
        <div class="summary-card"><div class="summary-value">${performance.attendance?.attendanceRate != null ? `${performance.attendance.attendanceRate}%` : '—'}</div><div class="summary-label">Attendance</div></div>
        <div class="summary-card"><div class="summary-value">${subjects.length}</div><div class="summary-label">Subjects Analysed</div></div>
      </div>
      <div class="section-title">Subject Performance vs Class Average</div>
      <table><thead><tr><th class="text-center">#</th><th>Subject</th><th class="text-center">Student Score</th><th class="text-center">Grade</th><th class="text-center">Class Average</th><th class="text-center">Difference</th></tr></thead><tbody>${subjectRows || '<tr><td colspan="6" class="text-center">No subject performance data available.</td></tr>'}</tbody></table>
      <div class="section-title">Performance Profile</div>
      <div style="background:#faf7f4;border:1px solid #e8ddd0;border-radius:8px;padding:12px 16px;">${performanceBars || '<p style="color:#6b7280">No performance data available.</p>'}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:20px;">
        <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:12px 16px;"><div class="section-title" style="margin-top:0;color:#166534;border-color:#bbf7d0">Strengths</div>${list(strengths, '#166534', 'No strengths recorded for this term.')}</div>
        <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:12px 16px;"><div class="section-title" style="margin-top:0;color:#9a3412;border-color:#fed7aa">Areas for Improvement</div>${list(weaknesses, '#9a3412', 'No improvement areas recorded for this term.')}</div>
      </div>
      <div class="section-title">Performance Insights & Recommendations</div>
      <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:12px 16px;">${list(insights, '#1e40af', 'Continue consistent study, attendance, and teacher consultation.')}${summary.teacherRemarks ? `<p style="margin-top:10px"><strong>Teacher Remarks:</strong> ${summary.teacherRemarks}</p>` : ''}</div>`;

    const html = this.buildEnhancedReportShell({
      schoolName: school?.name || 'School',
      subtitle: `Student Performance Profile — ${term.name} (${term.academicYear?.name || ''})`,
      title: 'Performance Report',
      content,
      orientation: 'portrait',
    });
    const buffer = await this.renderHtmlToPdf(html, request.schoolId);
    const result = await this.cloudinary.uploadBuffer(buffer, {
      folder: `${FOLDERS.system}/reports`,
      publicId: `performance-${request.studentId}-${request.termId}-${Date.now()}`,
      resourceType: 'raw',
    });
    return { buffer, url: result.secureUrl, publicId: result.publicId };
  }

  private async generateCertificate(request: ReportGenerationRequest) {
    const school = await this.prisma.school.findUnique({ where: { id: request.schoolId } });
    const isTeacherCertificate = request.options?.recipientType === 'TEACHER';
    const teacher = isTeacherCertificate && request.teacherUserId
      ? await this.prisma.user.findFirst({ where: { id: request.teacherUserId, schoolId: request.schoolId, isActive: true }, include: { teacher: true } })
      : null;
    const student = !isTeacherCertificate ? await this.prisma.student.findUnique({
      where: { id: request.studentId },
      include: {
        studentPhotos: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { imageUrl: true, thumbnailUrl: true },
        },
      },
    }) : null;
    if (isTeacherCertificate && !teacher) throw new BadRequestException('Teacher not found or does not belong to this school');
    const teacherAward = isTeacherCertificate ? await this.buildTeacherAwardEvidence(request, teacher) : null;
    if (teacherAward) request.options = { ...request.options, awardCategory: teacherAward.category, awardEvidence: teacherAward.evidence };

    // Resolve template: explicit -> first school certificate template -> any template
    let template = request.templateId
      ? await this.prisma.reportTemplate.findFirst({
          where: { id: request.templateId, schoolId: request.schoolId },
          include: { certificate: true },
        })
      : null;
    if (!template) {
      template = await this.prisma.reportTemplate.findFirst({
        where: { schoolId: request.schoolId, certificate: { is: { audience: isTeacherCertificate ? 'TEACHER' : 'STUDENT' } } },
        include: { certificate: true },
        orderBy: { createdAt: 'asc' },
      });
    }
    if (!template) {
      template = await this.prisma.reportTemplate.findFirst({
        where: { schoolId: request.schoolId, certificate: { isNot: null } },
        include: { certificate: true },
        orderBy: { createdAt: 'asc' },
      });
    }

    if (!template?.certificate) {
      throw new BadRequestException(
        'No certificate template configured for this school. Create one in the Template Builder first.',
      );
    }
    if ((template.certificate.audience || 'STUDENT') !== (isTeacherCertificate ? 'TEACHER' : 'STUDENT')) {
      throw new BadRequestException('The selected certificate template belongs to a different recipient type. Choose a student or teacher template that matches the recipient.');
    }
    if (isTeacherCertificate && template.certificate.awardCategory !== teacherAward?.category) {
      throw new BadRequestException(`The selected template is for ${template.certificate.awardCategory}, but this certificate is ${teacherAward?.category}. Use an independent template for the selected Teacher award category.`);
    }

    const performance = !isTeacherCertificate && request.termId
      ? await this.reportCardEngine.generateReportCardData(request.studentId!, request.termId, request.schoolId, request.examType)
      : null;
    const cert = template.certificate;
    const studentAwardCategory = String(cert.awardCategory || '').toUpperCase();
    let studentAwardEvidence: any = null;
    let studentAwardStatement = '';
    if (!isTeacherCertificate) {
      if (studentAwardCategory === 'LEADERSHIP' || studentAwardCategory === 'SPORTS') {
        const eligibility = await this.studentAwards.getEligibility(request.schoolId, request.studentId!, studentAwardCategory);
        if (!eligibility.eligible) throw new BadRequestException(`Student is not eligible for this ${studentAwardCategory.toLowerCase()} certificate. Complete and verify the required appointment/participation evidence first.`);
        studentAwardEvidence = eligibility.evidence;
        const evidence = eligibility.evidence[0] as any;
        studentAwardStatement = studentAwardCategory === 'LEADERSHIP'
          ? `Verified leadership service as ${evidence.roleTitle}, with ${evidence.totalPoints} duty points.`
          : `Verified ${evidence.sportCategory.replace(/_/g, ' ').toLowerCase()} participation with teacher recommendation and ${evidence.pointsAwarded} activity points.`;
      } else if (studentAwardCategory === 'COMMUNITY_SERVICE') {
        throw new BadRequestException('Community Service certificates require verified service evidence and are not available until a service record is completed.');
      } else if (studentAwardCategory === 'ATTENDANCE') {
        const attendanceRate = performance?.attendance?.attendanceRate;
        if (attendanceRate == null || attendanceRate < 95) throw new BadRequestException('Attendance certificates require a verified attendance rate of at least 95% for the selected term.');
        studentAwardEvidence = { attendanceRate };
        studentAwardStatement = `Verified attendance rate: ${Number(attendanceRate).toFixed(1)}% for the selected term.`;
      }
    }
    await this.enforceStudentCertificateEligibility(request, cert, performance);
    const certificateNumber = cert.autoNumbering
      ? await this.certificateTemplateService.issueCertificateNumber(request.schoolId, template.id)
      : `ST-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const summary = performance?.termSummary || {};
    const certificateComment = await this.certificateCommentService.generate({
      certificateType: cert.certificateType,
      awardText: cert.awardText,
      studentName: isTeacherCertificate ? `${teacher?.firstName || ''} ${teacher?.lastName || ''}`.trim() : `${student?.firstName || ''} ${student?.lastName || ''}`.trim(),
      termName: performance?.term?.name,
      average: summary.overallPercentage,
      classRank: summary.classRank,
      classSize: summary.classSize,
      attendanceRate: performance?.attendance?.attendanceRate,
      subjects: (performance?.subjectBreakdown || []).map((subject: any) => ({
        name: subject.subjectName,
        score: subject.finalPercentage ?? subject.totalRawScore,
        grade: subject.finalGrade,
      })),
    });

    const enrollment = !isTeacherCertificate ? await this.prisma.enrollment.findFirst({
      where: {
        studentId: request.studentId!,
        academicYear: { terms: { some: { id: request.termId } } },
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      include: { class: true, academicYear: true },
    }) : null;

    const html = await this.templateRenderer.renderPreviewWithAuthenticity(
      request.schoolId,
      template.id,
      {
        student: {
          firstName: isTeacherCertificate ? teacher?.firstName : student?.firstName,
          lastName: isTeacherCertificate ? teacher?.lastName : student?.lastName,
          admissionNumber: isTeacherCertificate ? teacher?.teacher?.employeeNo : student?.admissionNumber,
           photoUrl: isTeacherCertificate ? (teacher?.teacher?.photoUrl || teacher?.photoUrl) : (student?.photoUrl || student?.studentPhotos?.[0]?.imageUrl || student?.studentPhotos?.[0]?.thumbnailUrl),
        },
        class: { name: isTeacherCertificate ? (teacher?.teacher?.department || 'Teaching Staff') : (enrollment?.class?.name || '') },
        term: { name: performance?.term?.name || '', academicYear: enrollment?.academicYear?.name || '' },
        examType: performance?.examType || request.examType || 'END_TERM',
        certificateNumber,
        certificateComment,
        certificateAwardCategory: teacherAward?.category || studentAwardCategory,
         certificateAchievement: teacherAward?.statement || studentAwardStatement,
         teacherAwardEvidence: teacherAward?.evidence || studentAwardEvidence,
         teacherComment: certificateComment,
         subjectBreakdown: performance?.subjectBreakdown || [],
      },
    );

    return this.templateRenderer.renderPdfFromHtml(request.schoolId, template.id, html);
  }

  private async generateAttendanceReport(request: ReportGenerationRequest) {
    const term = await this.prisma.term.findUnique({
      where: { id: request.termId },
      include: { academicYear: true },
    });
    if (!term) throw new BadRequestException('Term not found');

    const school = await this.prisma.school.findUnique({ where: { id: request.schoolId } });

    const whereClause: any = {
      date: { gte: term.startDate, lte: term.endDate },
    };
    if (request.studentId) {
      whereClause.studentId = request.studentId;
    } else if (request.classId) {
      const enrollments = await this.prisma.enrollment.findMany({
        where: { classId: request.classId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
        select: { studentId: true },
      });
      const studentIds = enrollments.map(e => e.studentId);
      if (studentIds.length === 0) {
        return { buffer: Buffer.from(''), url: null, publicId: null };
      }
      whereClause.studentId = { in: studentIds };
    } else {
      whereClause.schoolId = request.schoolId;
    }

    const attendance = await this.prisma.attendance.findMany({
      where: whereClause,
      include: {
        student: { select: { firstName: true, lastName: true, admissionNumber: true } },
      },
    });

    const total = attendance.length;
    const present = attendance.filter(a => a.status === 'PRESENT').length;
    const absent = attendance.filter(a => a.status === 'ABSENT').length;
    const late = attendance.filter(a => a.status === 'LATE').length;
    const rate = total > 0 ? ((present + late) / total * 100).toFixed(1) : '0';

    const content = `
      <div class="summary-grid">
        <div class="summary-card"><div class="summary-value" style="color:#1d4ed8">${total}</div><div class="summary-label">Total Records</div></div>
        <div class="summary-card"><div class="summary-value pass">${present}</div><div class="summary-label">Present</div></div>
        <div class="summary-card"><div class="summary-value fail">${absent}</div><div class="summary-label">Absent</div></div>
        <div class="summary-card"><div class="summary-value warn">${late}</div><div class="summary-label">Late</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#6d28d9">${rate}%</div><div class="summary-label">Attendance Rate</div></div>
      </div>
      <table>
        <thead><tr>
          <th class="text-center" style="width:30px">#</th>
          <th style="min-width:150px">Student</th>
          <th class="text-center">Admission No</th>
          <th class="text-center">Total</th>
          <th class="text-center">Present</th>
          <th class="text-center">Absent</th>
          <th class="text-center">Late</th>
          <th class="text-center">Rate</th>
          <th class="text-center" style="min-width:150px">Attendance Rate</th>
        </tr></thead>
        <tbody>${this.groupAttendanceByStudent(attendance)}</tbody>
      </table>`;

    const html = this.buildEnhancedReportShell({
      schoolName: school?.name || 'School',
      subtitle: `Attendance Report — ${term.name} (${term.academicYear?.name || ''})`,
      title: 'Attendance Report',
      content: this.buildMetaBar([
        { label: 'Scope', value: request.studentId ? 'Single Student' : request.classId ? 'Class' : 'School' },
        { label: 'Term', value: term.name },
        { label: 'Year', value: term.academicYear?.name || '' },
        { label: 'Exam', value: request.examType || 'END_TERM' },
        { label: 'Period', value: `${term.startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - ${term.endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` },
      ]) + content,
      orientation: 'landscape',
    });

    const buffer = await this.renderHtmlToPdf(html, request.schoolId);
    const result = await this.cloudinary.uploadBuffer(buffer, {
      folder: `${FOLDERS.system}/reports`,
      publicId: `attendance-${request.termId}-${Date.now()}`,
      resourceType: 'raw',
    });

    return { buffer, url: result.secureUrl, publicId: result.publicId };
  }

  private groupAttendanceByStudent(attendance: any[]): string {
    const grouped = new Map<string, any[]>();
    for (const a of attendance) {
      const key = a.studentId;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(a);
    }

    let rows = '';
    let idx = 1;
    for (const [studentId, records] of grouped) {
      const student = records[0]?.student;
      const present = records.filter(r => r.status === 'PRESENT').length;
      const absent = records.filter(r => r.status === 'ABSENT').length;
      const late = records.filter(r => r.status === 'LATE').length;
      const total = records.length;
      const rate = total > 0 ? ((present + late) / total * 100).toFixed(1) : '0';
      const barColor = Number(rate) >= 80 ? '#059669' : Number(rate) >= 60 ? '#d97706' : '#dc2626';
      const barWidth = Math.min(100, Number(rate));

      rows += `<tr>
        <td class="text-center">${idx++}</td>
        <td style="text-align:left">${student?.firstName || ''} ${student?.lastName || ''}</td>
        <td class="text-center">${student?.admissionNumber || ''}</td>
        <td class="text-center">${total}</td>
        <td class="text-center pass font-semibold">${present}</td>
        <td class="text-center fail font-semibold">${absent}</td>
        <td class="text-center warn font-semibold">${late}</td>
        <td class="text-center font-bold" style="color:${barColor}">${rate}%</td>
        <td style="min-width:140px">
          <div class="bar-track"><div class="chart-bar" style="width:${barWidth}%;background:${barColor}"></div></div>
        </td>
      </tr>`;
    }
    return rows;
  }

  private async generateAnalyticsReport(request: ReportGenerationRequest) {
    const school = await this.prisma.school.findUnique({ where: { id: request.schoolId } });
    const term = await this.prisma.term.findUnique({
      where: { id: request.termId },
      include: { academicYear: true },
    });

    // Fetch class name if classId provided
    let className = '';
    if (request.classId) {
      const classRecord = await this.prisma.class.findUnique({ where: { id: request.classId }, select: { name: true } });
      className = classRecord?.name || '';
    }

    // Fetch teaching assignments for this class + academic year → subject→teacher map
    const teacherMap = new Map<string, string>();
    if (request.classId && term?.academicYearId) {
      const assignments = await this.prisma.teachingAssignment.findMany({
        where: { classId: request.classId, academicYearId: term.academicYearId, schoolId: request.schoolId },
        include: { teacher: { select: { firstName: true, lastName: true } }, subject: { select: { name: true } } },
      });
      for (const a of assignments) {
        const teacherName = `${(a.teacher as any)?.firstName || ''} ${(a.teacher as any)?.lastName || ''}`.trim();
        if (teacherName) teacherMap.set((a.subject as any)?.name || '', teacherName);
      }
    } else if (term?.academicYearId) {
      // School-wide: get all assignments for the academic year
      const assignments = await this.prisma.teachingAssignment.findMany({
        where: { academicYearId: term.academicYearId, schoolId: request.schoolId },
        include: { teacher: { select: { firstName: true, lastName: true } }, subject: { select: { name: true } }, class: { select: { name: true } } },
      });
      for (const a of assignments) {
        const teacherName = `${(a.teacher as any)?.firstName || ''} ${(a.teacher as any)?.lastName || ''}`.trim();
        const cname = (a.class as any)?.name || '';
        const sname = (a.subject as any)?.name || '';
        const key = cname ? `${sname}__${cname}` : sname;
        if (teacherName) teacherMap.set(key, teacherName);
      }
    }

    // Get enrolled student IDs for the class (if classId provided) or school
    let enrolledStudentIds: string[] = [];
    const enrollmentWhere: any = { schoolId: request.schoolId, status: 'ACTIVE', student: { status: 'ACTIVE' } };
    if (request.classId) {
      enrollmentWhere.classId = request.classId;
    }
    if (term?.academicYearId) {
      enrollmentWhere.academicYearId = term.academicYearId;
    }
    const enrollments = await this.prisma.enrollment.findMany({
      where: enrollmentWhere,
      select: { studentId: true, classId: true },
    });
    enrolledStudentIds = [...new Set(enrollments.map(e => e.studentId))];

    // Get stats from ComputedResult
    const whereCondition: any = {
      termId: request.termId,
      schoolId: request.schoolId,
      status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
      OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }],
      student: { status: 'ACTIVE' },
    };
    if (request.classId) {
      whereCondition.classId = request.classId;
    }

    let computedResults = await this.prisma.computedResult.findMany({
      where: whereCondition,
      include: { student: { select: { id: true, firstName: true, lastName: true, gender: true } }, subject: { select: { id: true, name: true } } },
    });
    const assignmentRows = await this.prisma.studentSubject.findMany({
      where: {
        schoolId: request.schoolId,
        isActive: true,
        studentId: { in: enrolledStudentIds },
        ...(term?.academicYearId
          ? { OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }] }
          : {}),
      },
      select: { studentId: true, classId: true, subjectId: true, academicYearId: true, academicYearKey: true },
    });
    const assignedKeys = new Set(assignmentRows.map((row) => `${row.studentId}:${row.classId}:${row.academicYearId || row.academicYearKey}:${row.subjectId}`));
    const assignmentScopes = new Set(assignmentRows.map((row) => `${row.studentId}:${row.classId}:${row.academicYearId || row.academicYearKey}`));
    const classByStudent = new Map(enrollments.map((enrollment) => [enrollment.studentId, enrollment.classId]));
    const resultIsAssigned = (studentId: string, classId: string, subjectId: string) => {
      const resolvedClassId = classId || classByStudent.get(studentId) || '';
      const yearId = term?.academicYearId || '';
      return !assignmentScopes.has(`${studentId}:${resolvedClassId}:${yearId}`)
        || assignedKeys.has(`${studentId}:${resolvedClassId}:${yearId}:${subjectId}`);
    };
    computedResults = computedResults.filter((result) =>
      resultIsAssigned(result.studentId, result.classId, result.subjectId),
    );

    // Fallback: students enrolled but missing from ComputedResult — use Result table
    const computedStudentIds = new Set(computedResults.map(r => r.studentId));
    const missingStudentIds = enrolledStudentIds.filter(id => !computedStudentIds.has(id));

    if (missingStudentIds.length > 0) {
      const fallbackResults = await this.prisma.result.findMany({
        where: {
          studentId: { in: missingStudentIds },
          termId: request.termId,
          schoolId: request.schoolId,
          student: { status: 'ACTIVE' },
        },
        include: { subject: { select: { id: true, name: true } }, student: { select: { id: true, firstName: true, lastName: true, gender: true } } },
      });

      const gradingCategories = await this.prisma.performanceCategory.findMany({
        where: { schoolId: request.schoolId },
        orderBy: { minScore: 'desc' },
      });

      for (const result of fallbackResults) {
        const score = result.score ?? 0;
        const grade = result.grade || this.computeGrade(score, gradingCategories);
        computedResults.push({
          id: result.id,
          studentId: result.studentId,
          subjectId: result.subjectId,
          termId: result.termId,
          classId: request.classId || '',
          schoolId: request.schoolId,
          totalRawScore: score,
          totalWeightedScore: score,
          finalPercentage: score,
          finalGrade: grade,
          finalRemark: null,
          classRank: null,
          subjectRank: null,
          gpa: null,
          points: null,
          status: 'COMPUTED' as any,
          computedAt: null,
          verifiedBy: null,
          verifiedAt: null,
          metadata: {},
          createdAt: new Date(),
          updatedAt: new Date(),
          student: result.student as any,
          subject: result.subject as any,
        } as any);
      }
    }

    // Total enrolled students (always use enrollment count)
    const totalStudents = enrolledStudentIds.length || new Set(computedResults.map(r => r.studentId)).size;

    const percentages = computedResults.map(r => r.finalPercentage ?? r.totalRawScore ?? 0).filter(p => p > 0);
    const avg = percentages.length > 0
      ? (percentages.reduce((a, b) => a + b, 0) / percentages.length).toFixed(1)
      : '0';
    const highest = percentages.length > 0 ? Math.max(...percentages).toFixed(1) : '0';
    const lowest = percentages.length > 0 ? Math.min(...percentages).toFixed(1) : '0';
    const passRate = percentages.length > 0
      ? (percentages.filter(p => p >= 50).length / percentages.length * 100).toFixed(1)
      : '0';

    // Subject performance — track subjectId for teacher lookup
    interface SubjectData { scores: number[]; subjectId: string; subjectName: string; }
    const subjectMap = new Map<string, SubjectData>();
    for (const r of computedResults) {
      const sname = (r.subject as any)?.name || 'Unknown';
      const sid = (r.subject as any)?.id || '';
      if (!subjectMap.has(sname)) subjectMap.set(sname, { scores: [], subjectId: sid, subjectName: sname });
      subjectMap.get(sname)!.scores.push(r.finalPercentage ?? r.totalRawScore ?? 0);
    }

    const subjectRows = Array.from(subjectMap.entries())
      .map(([name, data]) => {
        const subjectAvg = (data.scores.reduce((a, b) => a + b, 0) / data.scores.length).toFixed(1);
        // Look up teacher: first try class-level key, then subject-level key
        let teacher = teacherMap.get(name) || '';
        if (!teacher && className) {
          teacher = teacherMap.get(`${name}__${className}`) || '';
        }
        const passCount = data.scores.filter(p => p >= 50).length;
        return `<tr>
          <td style="text-align:left;font-weight:500">${name}</td>
          <td style="text-align:left">${teacher || '<span style=\"color:#6b7280\">N/A</span>'}</td>
          <td>${data.scores.length}</td>
          <td style="font-weight:600">${subjectAvg}%</td>
          <td>${Math.max(...data.scores).toFixed(1)}%</td>
          <td>${Math.min(...data.scores).toFixed(1)}%</td>
          <td>${passCount}/${data.scores.length}</td>
        </tr>`;
      }).join('');

    const classLabel = className ? ` — ${className}` : '';

    // Grade distribution
    const gradeDistribution: Record<string, number> = {};
    for (const r of computedResults) {
      const g = (r.finalGrade || '—').trim() || '—';
      gradeDistribution[g] = (gradeDistribution[g] || 0) + 1;
    }

    // Per-student aggregates
    const studentMap = new Map<string, { name: string; gender: string; pcts: number[] }>();
    for (const r of computedResults) {
      const s = (r as any).student as any;
      const name = `${s?.firstName || ''} ${s?.lastName || ''}`.trim();
      const gender = (s?.gender || '').toUpperCase();
      if (!studentMap.has(r.studentId)) {
        studentMap.set(r.studentId, { name, gender, pcts: [] });
      }
      const score = r.finalPercentage ?? r.totalRawScore;
      if (score != null) studentMap.get(r.studentId)!.pcts.push(score);
    }

    const studentAvg = (v: { pcts: number[] }) =>
      v.pcts.length > 0 ? v.pcts.reduce((a, b) => a + b, 0) / v.pcts.length : 0;

    const studentRowsForRank = Array.from(studentMap.entries()).map(([studentId, v]) => ({
      studentId,
      name: v.name || 'Student',
      gender: v.gender.startsWith('M') ? 'M' : v.gender ? 'F' : '-',
      avg: studentAvg(v),
    }));

    // Top performers (Ranking section)
    const rankings = [...studentRowsForRank].sort((a, b) => b.avg - a.avg);
    const rankRows = rankings.slice(0, 20).map((s, i) => {
      const avgColor = this.scoreColor(s.avg);
      const grade = s.avg >= 75 ? 'A' : s.avg >= 65 ? 'B' : s.avg >= 50 ? 'C' : s.avg >= 40 ? 'D' : 'E';
      const gc = this.gradeColor(grade);
      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : String(i + 1);
      return `<tr>
        <td class="text-center font-bold" style="font-size:14px;color:${i < 3 ? '#d97706' : '#6b7280'}">${medal}</td>
        <td style="font-weight:600">${s.name}</td>
        <td class="text-center" style="color:#6b7280">${s.gender}</td>
        <td class="text-center font-bold" style="color:${avgColor}">${s.avg.toFixed(1)}%</td>
        <td class="text-center"><span class="grade-badge" style="background:${gc.bg};color:${gc.text}">${grade}</span></td>
      </tr>`;
    }).join('');

    // At-risk students
    const atRisk = studentRowsForRank.filter(s => s.avg < 40).sort((a, b) => a.avg - b.avg);
    const atRiskCount = atRisk.length;
    const atRiskRows = atRisk.slice(0, 25).map((s, i) => {
      const gc = this.gradeColor('E');
      return `<tr>
        <td class="text-center" style="color:#6b7280">${i + 1}</td>
        <td style="font-weight:600">${s.name}</td>
        <td class="text-center" style="color:${s.gender === 'M' ? '#2563eb' : '#db2777'};font-weight:600">${s.gender}</td>
        <td class="text-center font-bold fail">${s.avg.toFixed(1)}%</td>
        <td class="text-center"><span class="grade-badge" style="background:${gc.bg};color:${gc.text}">E</span></td>
      </tr>`;
    }).join('');

    // Gender performance overview
    const maleStudents = studentRowsForRank.filter(s => s.gender === 'M');
    const femaleStudents = studentRowsForRank.filter(s => s.gender === 'F');
    const genderStats = maleStudents.length + femaleStudents.length > 0 ? {
      maleCount: maleStudents.length,
      femaleCount: femaleStudents.length,
      maleAverage: maleStudents.length > 0 ? maleStudents.reduce((a, b) => a + b.avg, 0) / maleStudents.length : 0,
      femaleAverage: femaleStudents.length > 0 ? femaleStudents.reduce((a, b) => a + b.avg, 0) / femaleStudents.length : 0,
      malePassRate: maleStudents.length > 0 ? maleStudents.filter(s => s.avg >= 50).length / maleStudents.length * 100 : 0,
      femalePassRate: femaleStudents.length > 0 ? femaleStudents.filter(s => s.avg >= 50).length / femaleStudents.length * 100 : 0,
    } : null;

    // Subject-level gender breakdown
    const subjectGenderMap = new Map<string, { maleScores: number[]; femaleScores: number[] }>();
    for (const r of computedResults) {
      const sname = (r.subject as any)?.name || 'Unknown';
      const gender = ((r.student as any)?.gender || '').toUpperCase();
      const score = r.finalPercentage ?? r.totalRawScore;
      if (score == null) continue;
      if (!subjectGenderMap.has(sname)) subjectGenderMap.set(sname, { maleScores: [], femaleScores: [] });
      const entry = subjectGenderMap.get(sname)!;
      if (gender.startsWith('M')) entry.maleScores.push(score);
      else entry.femaleScores.push(score);
    }

    const enhancedSubjectRows = Array.from(subjectMap.entries()).map(([name, data]) => {
      const subjectAvg = data.scores.length > 0 ? data.scores.reduce((a, b) => a + b, 0) / data.scores.length : 0;
      let teacher = teacherMap.get(name) || '';
      if (!teacher && className) teacher = teacherMap.get(`${name}__${className}`) || '';
      const passCount = data.scores.filter(p => p >= 50).length;
      const passRatePct = data.scores.length > 0 ? passCount / data.scores.length * 100 : 0;
      const distinction = data.scores.filter(p => p >= 75).length;
      const distinctionPct = data.scores.length > 0 ? distinction / data.scores.length * 100 : 0;
      const sg = subjectGenderMap.get(name);
      const maleAvg = sg && sg.maleScores.length > 0 ? (sg.maleScores.reduce((a, b) => a + b, 0) / sg.maleScores.length).toFixed(1) : '-';
      const femaleAvg = sg && sg.femaleScores.length > 0 ? (sg.femaleScores.reduce((a, b) => a + b, 0) / sg.femaleScores.length).toFixed(1) : '-';
      const malePass = sg && sg.maleScores.length > 0 ? (sg.maleScores.filter(p => p >= 50).length / sg.maleScores.length * 100).toFixed(0) : '-';
      const femalePass = sg && sg.femaleScores.length > 0 ? (sg.femaleScores.filter(p => p >= 50).length / sg.femaleScores.length * 100).toFixed(0) : '-';
      const avgColor = this.scoreColor(subjectAvg);
      return `<tr>
        <td style="font-weight:600">${name}</td>
        <td style="text-align:left">${teacher || '<span style="color:#9ca3af">N/A</span>'}</td>
        <td class="text-center font-semibold" style="color:${avgColor}">${subjectAvg.toFixed(1)}%</td>
        <td class="text-center pass">${Math.max(...data.scores).toFixed(1)}%</td>
        <td class="text-center fail">${Math.min(...data.scores).toFixed(1)}%</td>
        <td class="text-center"><span class="grade-badge" style="background:${passRatePct >= 70 ? '#d1fae5' : passRatePct >= 40 ? '#fef3c7' : '#fee2e2'};color:${passRatePct >= 70 ? '#059669' : passRatePct >= 40 ? '#d97706' : '#dc2626'}">${passRatePct.toFixed(1)}%</span></td>
        <td class="text-center"><span class="grade-badge" style="background:#f3e8ff;color:#7c3aed">${distinctionPct.toFixed(1)}%</span></td>
        <td class="text-center" style="color:#2563eb;font-weight:600">${maleAvg}</td>
        <td class="text-center" style="color:#db2777;font-weight:600">${femaleAvg}</td>
        <td class="text-center" style="color:#2563eb">${malePass}</td>
        <td class="text-center" style="color:#db2777">${femalePass}</td>
      </tr>`;
    }).join('');

    // Grade distribution pie chart (SVG)
    const gradePieColors: Record<string, string> = {
      'A+': '#059669', 'A': '#10b981', 'A-': '#34d399',
      'B+': '#2563eb', 'B': '#3b82f6', 'B-': '#60a5fa',
      'C+': '#d97706', 'C': '#f59e0b', 'C-': '#fbbf24',
      'D+': '#dc2626', 'D': '#ef4444', 'D-': '#f87171',
      'E': '#991b1b', 'F': '#7f1d1d',
      '1': '#059669', '2': '#2563eb', '3': '#d97706', '4': '#dc2626', '5': '#991b1b',
    };
    const distEntries = Object.entries(gradeDistribution);
    let cumulativePercent = 0;
    const pieSlices = distEntries.map(([grade, count]) => {
      const pct = totalStudents > 0 ? (count as number) / totalStudents * 100 : 0;
      const startAngle = cumulativePercent / 100 * 360;
      cumulativePercent += pct;
      const endAngle = cumulativePercent / 100 * 360;
      const color = gradePieColors[grade] || '#9ca3af';
      const largeArc = pct > 50 ? 1 : 0;
      const startRad = (startAngle - 90) * Math.PI / 180;
      const endRad = (endAngle - 90) * Math.PI / 180;
      const x1 = 100 + 80 * Math.cos(startRad);
      const y1 = 100 + 80 * Math.sin(startRad);
      const x2 = 100 + 80 * Math.cos(endRad);
      const y2 = 100 + 80 * Math.sin(endRad);
      if (pct < 0.5) return '';
      return `<path d="M100,100 L${x1},${y1} A80,80 0 ${largeArc},1 ${x2},${y2} Z" fill="${color}" stroke="white" stroke-width="1"/>`;
    }).join('');
    const distLegend = distEntries.map(([grade, count]) => {
      const pct = totalStudents > 0 ? ((count as number) / totalStudents * 100).toFixed(1) : '0.0';
      const color = gradePieColors[grade] || '#9ca3af';
      return `<tr>
        <td class="text-center font-bold" style="color:${color};font-size:13px">${grade}</td>
        <td class="text-center font-semibold">${count}</td>
        <td class="text-center">${pct}%</td>
        <td><div style="width:16px;height:16px;border-radius:3px;background:${color};display:inline-block;vertical-align:middle;margin-right:6px"></div></td>
      </tr>`;
    }).join('');

    const distinctionRate = percentages.length > 0
      ? (percentages.filter(p => p >= 75).length / percentages.length * 100).toFixed(1)
      : '0';

    const genderSection = genderStats ? `
      <div class="section-title">Gender Performance Overview</div>
      <div class="summary-grid">
        <div class="summary-card" style="border-left:4px solid #2563eb"><div class="summary-value" style="color:#2563eb">${genderStats.maleCount}</div><div class="summary-label">Male Students</div></div>
        <div class="summary-card" style="border-left:4px solid #db2777"><div class="summary-value" style="color:#db2777">${genderStats.femaleCount}</div><div class="summary-label">Female Students</div></div>
        <div class="summary-card" style="border-left:4px solid #2563eb"><div class="summary-value" style="color:#2563eb">${genderStats.malePassRate.toFixed(1)}%</div><div class="summary-label">Male Pass Rate</div></div>
        <div class="summary-card" style="border-left:4px solid #db2777"><div class="summary-value" style="color:#db2777">${genderStats.femalePassRate.toFixed(1)}%</div><div class="summary-label">Female Pass Rate</div></div>
        <div class="summary-card" style="border-left:4px solid #2563eb"><div class="summary-value" style="color:#2563eb">${genderStats.maleAverage.toFixed(1)}%</div><div class="summary-label">Male Average</div></div>
        <div class="summary-card" style="border-left:4px solid #db2777"><div class="summary-value" style="color:#db2777">${genderStats.femaleAverage.toFixed(1)}%</div><div class="summary-label">Female Average</div></div>
      </div>` : '';

    const content = `
      <div class="summary-grid">
        <div class="summary-card"><div class="summary-value">${totalStudents}</div><div class="summary-label">Total Students</div></div>
        <div class="summary-card"><div class="summary-value pass">${passRate}%</div><div class="summary-label">Class Pass Rate</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#ea6645">${avg}%</div><div class="summary-label">Class Average</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#7c3aed">${distinctionRate}%</div><div class="summary-label">Distinction Rate</div></div>
        <div class="summary-card"><div class="summary-value fail">${atRiskCount}</div><div class="summary-label">At Risk Students</div></div>
      </div>

      ${genderSection}

      <div class="section-title">Grade Distribution</div>
      <div style="display:flex;gap:24px;align-items:flex-start;margin-bottom:20px;flex-wrap:wrap">
        <div style="flex-shrink:0">
          <svg width="200" height="200" viewBox="0 0 200 200">${pieSlices || '<circle cx="100" cy="100" r="80" fill="#e5e7eb"/>'}<circle cx="100" cy="100" r="35" fill="white"/><text x="100" y="105" text-anchor="middle" font-size="12" fill="#374151" font-weight="700">${totalStudents}</text><text x="100" y="118" text-anchor="middle" font-size="8" fill="#9ca3af">STUDENTS</text></svg>
        </div>
        <table style="max-width:350px;margin:0">
          <thead><tr><th class="text-center">Grade</th><th class="text-center">Count</th><th class="text-center">%</th><th></th></tr></thead>
          <tbody>${distLegend || '<tr><td colspan="4" class="text-center" style="color:#9ca3af">No graded results</td></tr>'}</tbody>
        </table>
      </div>

      <div class="section-title">Top Performers</div>
      <table>
        <thead><tr><th class="text-center" style="width:50px">Rank</th><th>Student Name</th><th class="text-center" style="width:60px">Gender</th><th class="text-center" style="min-width:80px">Average</th><th class="text-center" style="width:50px">Grade</th></tr></thead>
        <tbody>${rankRows || '<tr><td colspan="5" class="text-center" style="color:#9ca3af">No data available</td></tr>'}</tbody>
      </table>

      <div class="section-title">Subject Performance Breakdown</div>
      <table>
        <thead><tr><th>Subject</th><th>Teacher</th><th class="text-center">Class Avg</th><th class="text-center">Highest</th><th class="text-center">Lowest</th><th class="text-center">Pass Rate</th><th class="text-center">Distinction</th><th class="text-center">Male Avg</th><th class="text-center">Female Avg</th><th class="text-center">Male Pass%</th><th class="text-center">Female Pass%</th></tr></thead>
        <tbody>${enhancedSubjectRows || '<tr><td colspan="11" class="text-center" style="color:#9ca3af">No data available</td></tr>'}</tbody>
      </table>

      ${atRiskRows ? `
      <div class="section-title">At-Risk Students (Below 40%)</div>
      <table>
        <thead><tr><th class="text-center">#</th><th>Student Name</th><th class="text-center">Gender</th><th class="text-center">Score</th><th class="text-center">Grade</th></tr></thead>
        <tbody>${atRiskRows}</tbody>
      </table>` : ''}`;

    const html = this.buildEnhancedReportShell({
      schoolName: school?.name || 'School',
      subtitle: `Results Analysis${classLabel} — ${term?.name || ''} (${term?.academicYear?.name || ''})`,
      title: 'Analytics Summary',
      content: this.buildMetaBar([
        { label: 'Scope', value: className || 'School' },
        { label: 'Term', value: term?.name || '' },
        { label: 'Year', value: term?.academicYear?.name || '' },
        { label: 'Exam', value: request.examType || 'END_TERM' },
        { label: 'Date', value: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) },
      ]) + content,
      orientation: 'landscape',
    });

    const buffer = await this.renderHtmlToPdf(html, request.schoolId);
    const result = await this.cloudinary.uploadBuffer(buffer, {
      folder: `${FOLDERS.system}/reports`,
      publicId: `analytics-${request.termId}-${Date.now()}`,
      resourceType: 'raw',
    });

    return { buffer, url: result.secureUrl, publicId: result.publicId };
  }

  private async generateMarkSchedule(request: ReportGenerationRequest) {
    const school = await this.prisma.school.findUnique({ where: { id: request.schoolId } });
    const term = await this.prisma.term.findUnique({
      where: { id: request.termId },
      include: { academicYear: true },
    });
    if (!term) throw new BadRequestException('Term not found');

    const classInfo = await this.prisma.class.findUnique({
      where: { id: request.classId },
      select: { name: true, classTeacher: true },
    });

    const [classSubjects, specialRows] = await Promise.all([
      this.prisma.classSubject.findMany({
        where: { classId: request.classId },
        include: { subject: true },
      }),
      this.prisma.studentSubject.findMany({
        where: {
          classId: request.classId,
          schoolId: request.schoolId,
          isActive: true,
          OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }],
        },
        select: { subjectId: true, studentId: true },
        distinct: ['subjectId', 'studentId'],
      }),
    ]);
    const classSubjectIds = new Set(classSubjects.map((cs) => cs.subjectId));
    const specialSubjectIds = Array.from(new Set(specialRows.map((row) => row.subjectId)))
      .filter((id) => !classSubjectIds.has(id));
    const specialSubjects = specialSubjectIds.length > 0
      ? await this.prisma.subject.findMany({ where: { id: { in: specialSubjectIds }, schoolId: request.schoolId } })
      : [];
    const subjectOptions = [
      ...classSubjects.map((cs) => ({ subjectId: cs.subjectId, subject: cs.subject, isCompulsory: cs.isCore === true })),
      ...specialSubjects.map((subject) => ({ subjectId: subject.id, subject, isCompulsory: false })),
    ];
    const restrictedSubjectIdSet = new Set(
      subjectOptions.filter((option) => !option.isCompulsory).map((option) => option.subjectId),
    );
    const specialStudentsBySubject = new Map<string, Set<string>>();
    for (const row of specialRows) {
      if (!restrictedSubjectIdSet.has(row.subjectId)) continue;
      if (!specialStudentsBySubject.has(row.subjectId)) {
        specialStudentsBySubject.set(row.subjectId, new Set());
      }
      specialStudentsBySubject.get(row.subjectId)!.add(row.studentId);
    }
    const hasExplicitAssignments = specialRows.length > 0;

    const enrollments = await this.prisma.enrollment.findMany({
      where: { classId: request.classId, academicYearId: term.academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
      include: { student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, gender: true } } },
    });

    const studentIds = enrollments.map(e => e.studentId);
    const results = await this.prisma.computedResult.findMany({
      where: {
        studentId: { in: studentIds },
        termId: request.termId,
        classId: request.classId,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
    });

    const isSubjectAvailableForStudent = (subjectId: string, studentId: string) =>
      !hasExplicitAssignments ||
      subjectOptions.find((option) => option.subjectId === subjectId)?.isCompulsory === true ||
      (specialStudentsBySubject.get(subjectId)?.has(studentId) ?? false);

    const subjectHeaders = subjectOptions.map(cs =>
      `<th class="text-center">${cs.subject.name}</th>`
    ).join('');

    const studentRowsData = enrollments.map((e, idx) => {
      const studentResults = results.filter(r => r.studentId === e.studentId);
      const availableSubjectIds = (subjectId: string) =>
        isSubjectAvailableForStudent(subjectId, e.studentId);
      const cells = subjectOptions.map(cs => {
        if (!availableSubjectIds(cs.subjectId)) {
          return `<td class="text-center" style="background:#f8fafc"><span style="color:#cbd5e1">-</span></td>`;
        }
        const result = studentResults.find(r => r.subjectId === cs.subjectId);
        const pct = result?.finalPercentage ?? result?.totalRawScore ?? null;
        const grade = result?.finalGrade || null;
        const remark = result?.finalRemark || null;
        if (result?.isAbsent) {
          return `<td class="text-center" style="background:#fef3c7"><span style="display:inline-block;padding:1px 8px;border-radius:8px;font-size:11px;font-weight:600;background:#fef3c7;color:#92400e">ABSENT</span></td>`;
        }
        if (pct == null) {
          return `<td class="text-center" style="background:#fffbeb"><span style="color:#d1d5db">-</span></td>`;
        }
        const color = this.scoreColor(pct);
        return `<td class="text-center" style="background:${pct < 50 ? '#fef2f2' : 'transparent'}">
          <div style="font-weight:600;font-size:12px;color:${color}">${pct.toFixed(1)}%</div>
          <div style="font-size:10px;color:#6b7280">${grade || '-'}${remark ? ` (${remark})` : ''}</div>
        </td>`;
      }).join('');

      const scored = studentResults
        .filter(r => availableSubjectIds(r.subjectId))
        .map(r => r.finalPercentage ?? r.totalRawScore)
        .filter((p): p is number => p != null);
      const avg = scored.length > 0 ? scored.reduce((a, b) => a + b, 0) / scored.length : 0;
      const totalPoints = studentResults
        .filter(r => availableSubjectIds(r.subjectId))
        .reduce((sum, r) => sum + (r.points || 0), 0);
      const grade = avg >= 75 ? 'A' : avg >= 65 ? 'B' : avg >= 50 ? 'C' : avg >= 40 ? 'D' : 'E';

      return {
        idx: idx + 1,
        firstName: e.student.firstName,
        lastName: e.student.lastName,
        admissionNumber: e.student.admissionNumber,
        gender: e.student.gender || '-',
        cells,
        avg,
        totalPoints,
        grade,
      };
    });

    const ranked = [...studentRowsData].sort((a, b) => b.avg - a.avg);

    // Highest average first — consistent with the Class Teacher's mark schedule.
    const studentRows = ranked.map((s, i) => {
      const avgColor = this.scoreColor(s.avg);
      const gc = this.gradeColor(s.grade);
      const rank = i + 1;
      return `<tr style="background:${i % 2 === 0 ? 'white' : '#faf7f4'}">
        <td class="text-center" style="color:#6b7280;width:30px">${i + 1}</td>
        <td style="font-weight:600">${s.firstName} ${s.lastName}</td>
        <td style="color:#6b7280;font-size:11px">${s.admissionNumber || '-'}</td>
        <td class="text-center" style="color:#6b7280">${s.gender}</td>
        ${s.cells}
        <td class="text-center font-bold" style="color:${avgColor}">${s.avg.toFixed(1)}%</td>
        <td class="text-center font-semibold" style="color:#059669">${s.totalPoints}</td>
        <td class="text-center"><span class="grade-badge" style="background:${gc.bg};color:${gc.text}">${s.grade}</span></td>
        <td class="text-center font-semibold">${rank}</td>
      </tr>`;
    }).join('');

    const allScores = results
      .filter(r => isSubjectAvailableForStudent(r.subjectId, r.studentId))
      .map(r => r.finalPercentage ?? r.totalRawScore)
      .filter((p): p is number => p != null);
    const classAvg = allScores.length > 0 ? (allScores.reduce((a, b) => a + b, 0) / allScores.length).toFixed(1) : '0';
    const passRate = allScores.length > 0 ? (allScores.filter(p => p >= 50).length / allScores.length * 100).toFixed(1) : '0';
    const topScore = allScores.length > 0 ? Math.max(...allScores).toFixed(1) : '0';
    const expectedMarks = enrollments.reduce(
      (sum, enrollment) =>
        sum + subjectOptions.filter(cs => isSubjectAvailableForStudent(cs.subjectId, enrollment.studentId)).length,
      0,
    );
    const completionRate = expectedMarks > 0 ? (allScores.length / expectedMarks * 100).toFixed(1) : '0';
    const atRiskCount = studentRowsData.filter(s => s.avg < 40).length;
    const topStudent = ranked[0];

    const content = `
      <div class="summary-grid">
        <div class="summary-card"><div class="summary-value">${enrollments.length}</div><div class="summary-label">Total Students</div></div>
        <div class="summary-card"><div class="summary-value pass">${classAvg}%</div><div class="summary-label">Class Average</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#ea6645">${passRate}%</div><div class="summary-label">Pass Rate</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#7c3aed">${subjectOptions.length}</div><div class="summary-label">Subjects</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#2563eb">${topScore}%</div><div class="summary-label">Top Score</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#0f766e">${completionRate}%</div><div class="summary-label">Mark Completion</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#dc2626">${atRiskCount}</div><div class="summary-label">At Risk (&lt;40%)</div></div>
      </div>
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:12px 16px;margin-bottom:18px;color:#1e3a8a;font-size:12px;">
        <span><strong>Highest Student:</strong> ${topStudent ? `${topStudent.firstName} ${topStudent.lastName} (${topStudent.avg.toFixed(1)}%)` : '—'}</span>
        <span><strong>Assessment Coverage:</strong> ${allScores.length} of ${expectedMarks} marks entered</span>
        <span><strong>Quality Flag:</strong> ${Number(completionRate) >= 95 ? 'Ready for review' : 'Complete missing marks before publication'}</span>
      </div>
      <table>
        <thead><tr>
          <th class="text-center" style="width:30px">#</th>
          <th style="min-width:150px">Student Name</th>
          <th style="min-width:90px">Admission No.</th>
          <th class="text-center" style="width:50px">Gender</th>
          ${subjectHeaders}
          <th class="text-center" style="min-width:60px">Average</th>
          <th class="text-center" style="width:50px">Points</th>
          <th class="text-center" style="width:50px">Grade</th>
          <th class="text-center" style="width:40px">Rank</th>
        </tr></thead>
        <tbody>${studentRows}</tbody>
      </table>
      <div class="signatures">
        <div class="sig"><div class="sig-line">Class Teacher: ${classInfo?.classTeacher || '________________'}</div></div>
        <div class="sig"><div class="sig-line">Head of Department</div></div>
        <div class="sig"><div class="sig-line">Director / Principal</div></div>
      </div>`;

    const html = this.buildEnhancedReportShell({
      schoolName: school?.name || 'School',
      subtitle: `Mark Schedule — ${classInfo?.name || ''} — ${term.name} (${term.academicYear?.name || ''})`,
      title: 'Mark Schedule',
      content: this.buildMetaBar([
        { label: 'Class', value: classInfo?.name || '' },
        { label: 'Term', value: term.name },
        { label: 'Year', value: term.academicYear?.name || '' },
        { label: 'Exam', value: request.examType || 'END_TERM' },
        { label: 'Date', value: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) },
      ]) + content,
      orientation: 'landscape',
    });

    const buffer = await this.renderHtmlToPdf(html, request.schoolId);
    const result = await this.cloudinary.uploadBuffer(buffer, {
      folder: `${FOLDERS.system}/reports`,
      publicId: `mark-schedule-${request.classId}-${request.termId}-${Date.now()}`,
      resourceType: 'raw',
    });

    return { buffer, url: result.secureUrl, publicId: result.publicId };
  }

  private async generateResultsAnalysisReport(request: ReportGenerationRequest) {
    const [school, term, classInfo, sheets] = await Promise.all([
      this.prisma.school.findUnique({ where: { id: request.schoolId }, select: { name: true } }),
      this.prisma.term.findUnique({ where: { id: request.termId }, include: { academicYear: true } }),
      this.prisma.class.findUnique({ where: { id: request.classId }, select: { name: true } }),
      this.prisma.resultSheet.findMany({
        where: { classId: request.classId, termId: request.termId, schoolId: request.schoolId },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, examType: true },
      }),
    ]);
    if (!term) throw new BadRequestException('Term not found');

    const requestedExamType = normalizeExamType(request.examType);
    let sheet = sheets.find((candidate) => candidate.examType === requestedExamType) || sheets[0];
    if (!sheet) {
      if (!classInfo) throw new BadRequestException('Class not found');
      const totalStudents = await this.prisma.enrollment.count({
        where: { classId: request.classId!, academicYearId: term.academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
      });
      sheet = await this.prisma.resultSheet.create({
        data: {
          schoolId: request.schoolId,
          classId: request.classId!,
          termId: request.termId!,
          academicYearId: term.academicYearId,
          examType: requestedExamType,
          createdBy: request.options?.userId || 'SYSTEM',
          totalStudents,
        },
        select: { id: true, examType: true },
      });
    }

    const analysis: any = await this.resultsManagement.getAnalysis(sheet.id);
    const profile = analysis.gradingProfile;
    const quality = analysis.quality || { passed: 0, total: 0, rate: 0, failed: 0, label: 'Configured quality band' };
    const quantity = analysis.quantity || { passed: 0, total: 0, rate: 0, failed: 0, label: 'Configured quantity band' };
    const subjectRows = (analysis.subjectAnalysis || []).map((subject: any) => `<tr>
      <td style="font-weight:600">${subject.subjectName}</td>
      <td class="text-center">${Number(subject.average || 0).toFixed(1)}%</td>
      <td class="text-center pass">${Number(subject.highest || 0).toFixed(1)}%</td>
      <td class="text-center fail">${Number(subject.lowest || 0).toFixed(1)}%</td>
      <td class="text-center">${Number(subject.quantityPassRate ?? subject.passRate ?? 0).toFixed(1)}%</td>
      <td class="text-center">${Number(subject.qualityPassRate ?? subject.distinctionRate ?? 0).toFixed(1)}%</td>
      <td class="text-center">${subject.gradedCount || 0}</td>
    </tr>`).join('');
    const studentRows = [...(analysis.students || [])]
      .sort((a: any, b: any) => (b.percentage || 0) - (a.percentage || 0))
      .map((student: any, index: number) => `<tr>
        <td class="text-center">${index + 1}</td>
        <td style="font-weight:600">${student.firstName || ''} ${student.lastName || ''}</td>
        <td>${student.admissionNumber || '—'}</td>
        <td class="text-center">${Number(student.percentage || 0).toFixed(1)}%</td>
        <td class="text-center">${student.grade || '—'}</td>
        <td class="text-center">${student.subjectCount || 0}</td>
        <td class="text-center ${student.qualityPassed ? 'pass' : 'fail'}">${student.qualityPassed ? 'PASS' : 'BELOW'}</td>
        <td class="text-center ${student.quantityPassed ? 'pass' : 'fail'}">${student.quantityPassed ? 'PASS' : 'BELOW'}</td>
      </tr>`).join('');

    const content = `
      <div class="summary-grid">
        <div class="summary-card"><div class="summary-value">${analysis.totalStudents || 0}</div><div class="summary-label">Students</div></div>
        <div class="summary-card" style="border-top-color:#2563eb"><div class="summary-value" style="color:#2563eb">${Number(quantity.rate || 0).toFixed(1)}%</div><div class="summary-label">Quantity Pass</div></div>
        <div class="summary-card" style="border-top-color:#059669"><div class="summary-value" style="color:#059669">${Number(quality.rate || 0).toFixed(1)}%</div><div class="summary-label">Quality Pass</div></div>
        <div class="summary-card"><div class="summary-value">${Number(analysis.averagePercentage || 0).toFixed(1)}%</div><div class="summary-label">Class Average</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#7c3aed">${Number(analysis.qualityStudentRate || 0).toFixed(1)}%</div><div class="summary-label">Students Passing Quality</div></div>
        <div class="summary-card"><div class="summary-value fail">${analysis.atRiskCount || 0}</div><div class="summary-label">At Risk</div></div>
      </div>
      <div class="section-title">Class-Based Grading Profile</div>
      <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:14px 18px;margin-bottom:18px;color:#1e3a8a;font-size:12px;line-height:1.7;">
        <strong>System:</strong> ${profile?.systemName || 'Not configured'} (${profile?.source === 'CLASS' ? 'Assigned to class' : 'School default fallback'})<br/>
        <strong>Quality:</strong> ${profile?.quality?.description || quality.label}<br/>
        <strong>Quantity:</strong> ${profile?.quantity?.description || quantity.label}
      </div>
      <div class="section-title">Quality and Quantity Summary</div>
      <table><thead><tr><th>Measure</th><th>Definition</th><th class="text-center">Passed</th><th class="text-center">Assessed</th><th class="text-center">Rate</th><th class="text-center">Below Standard</th></tr></thead>
        <tbody>
          <tr><td class="font-semibold">Quality</td><td>${quality.label}</td><td class="text-center pass">${quality.passed}</td><td class="text-center">${quality.total}</td><td class="text-center font-bold">${Number(quality.rate || 0).toFixed(1)}%</td><td class="text-center fail">${quality.failed}</td></tr>
          <tr><td class="font-semibold">Quantity</td><td>${quantity.label}</td><td class="text-center pass">${quantity.passed}</td><td class="text-center">${quantity.total}</td><td class="text-center font-bold">${Number(quantity.rate || 0).toFixed(1)}%</td><td class="text-center fail">${quantity.failed}</td></tr>
        </tbody>
      </table>
      <div class="section-title">Subject-Level Analysis</div>
      <table><thead><tr><th>Subject</th><th class="text-center">Average</th><th class="text-center">Highest</th><th class="text-center">Lowest</th><th class="text-center">Quantity%</th><th class="text-center">Quality%</th><th class="text-center">Assessed</th></tr></thead>
        <tbody>${subjectRows || '<tr><td colspan="7" class="text-center">No subject data available</td></tr>'}</tbody>
      </table>
      <div class="section-title">Student Outcome Register</div>
      <table><thead><tr><th class="text-center">Rank</th><th>Student</th><th>Admission No.</th><th class="text-center">Average</th><th class="text-center">Grade</th><th class="text-center">Subjects</th><th class="text-center">Quality</th><th class="text-center">Quantity</th></tr></thead>
        <tbody>${studentRows || '<tr><td colspan="8" class="text-center">No student data available</td></tr>'}</tbody>
      </table>`;

    const html = this.buildEnhancedReportShell({
      schoolName: school?.name || 'School',
      subtitle: `Results Analysis — ${classInfo?.name || ''} — ${term.name} (${term.academicYear?.name || ''})`,
      title: 'Results Analysis Report',
      content: this.buildMetaBar([
        { label: 'Class', value: classInfo?.name || '' },
        { label: 'Term', value: term.name },
        { label: 'Year', value: term.academicYear?.name || '' },
        { label: 'Exam', value: request.examType || sheet.examType || 'END_TERM' },
        { label: 'Date', value: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) },
      ]) + content,
      orientation: 'landscape',
    });
const buffer = await this.renderHtmlToPdf(html, request.schoolId);
    const result = await this.cloudinary.uploadBuffer(buffer, {
      folder: `${FOLDERS.system}/reports`,
      publicId: `results-analysis-${request.classId}-${request.termId}-${Date.now()}`,
      resourceType: 'raw',
    });
    return { buffer, url: result.secureUrl, publicId: result.publicId };
  }

private async prepareTeacherAnalysisData(request: ReportGenerationRequest) {
    const userId = request.userId || request.options?.userId;
    if (!userId) throw new BadRequestException('Teacher userId is required to generate this report');

    const term = await this.prisma.term.findUnique({
      where: { id: request.termId },
      include: { academicYear: true },
    });
    if (!term) throw new BadRequestException('Term not found');

    const teacherUser = { id: userId, schoolId: request.schoolId, roles: [] };
    const report = await this.teacherAnalytics.getReportData(teacherUser, {
      termId: request.termId,
      examType: request.examType,
    });
    const overview = await this.teacherAnalytics.getOverview(teacherUser, request.termId).catch(() => null);
    const insights = overview ? await this.teacherAnalyticsAi.generateInsights(overview) : null;
    return { userId, term, report, overview, insights };
  }

  private gradePieColor(grade: string): string {
    const map: Record<string, string> = {
      '1': '#059669', '2': '#10b981', '3': '#2563eb', '4': '#3b82f6',
      '5': '#d97706', '6': '#f59e0b', '7': '#dc2626', '8': '#b91c1c', '9': '#7f1d1d',
      'A+': '#059669', 'A': '#10b981', 'B+': '#2563eb', 'B': '#3b82f6',
      'C+': '#d97706', 'C': '#f59e0b', 'D': '#dc2626', 'E': '#b91c1c', 'F': '#7f1d1d',
    };
    return map[grade] || '#9ca3af';
  }

  private buildGradePie(distribution: Array<{ grade: string; count: number }>, total: number): string {
    const slices = distribution.filter((d) => d.count > 0);
    if (total <= 0 || slices.length === 0) {
      return '<div style="width:190px;height:100px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:8px;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:12px">No graded learners</div>';
    }
    let cumulative = 0;
    const paths = slices.map((d) => {
      const start = (cumulative / total) * 360;
      cumulative += d.count;
      const end = (cumulative / total) * 360;
      const startRad = ((start - 90) * Math.PI) / 180;
      const endRad = ((end - 90) * Math.PI) / 180;
      const r = 66;
      const x1 = 80 + r * Math.cos(startRad);
      const y1 = 80 + r * Math.sin(startRad);
      const x2 = 80 + r * Math.cos(endRad);
      const y2 = 80 + r * Math.sin(endRad);
      const largeArc = d.count / total > 0.5 ? 1 : 0;
      const color = this.gradePieColor(d.grade);
      return `<path d="M80,80 L${x1.toFixed(2)},${y1.toFixed(2)} A${r},${r} 0 ${largeArc},1 ${x2.toFixed(2)},${y2.toFixed(2)} Z" fill="${color}" stroke="#ffffff" stroke-width="1"/>`;
    }).join('');
    return `<svg viewBox="0 0 160 160" width="190" height="190" style="flex-shrink:0">${paths}<text x="80" y="78" text-anchor="middle" font-size="20" font-weight="700" fill="#123b5d">${total}</text><text x="80" y="96" text-anchor="middle" font-size="10" fill="#6b7280">learners</text></svg>`;
  }

  private buildGradeDistributionHtml(assignments: any[], summary: any): string {
    const profiles: any[] = summary?.gradingProfiles || [];
    if (profiles.length === 0) return '';
    const blocks = profiles.map((profile) => {
      const rows = (assignments || []).filter((a) => a.gradingProfile?.systemId === profile.systemId);
      const totalAssessed = rows.reduce((sum: number, r: any) => sum + (r.assessedStudents || 0), 0);
      const gradeCounts = new Map<string, { count: number; males: number; females: number; remark: string | null }>();
      for (const r of rows) {
        for (const d of r.gradeScaleDistribution || []) {
          const existing = gradeCounts.get(d.grade) || {
            count: 0,
            males: 0,
            females: 0,
            remark: (profile.gradeBreakdown || []).find((g: any) => g.grade === d.grade)?.remark || null,
          };
          existing.count += d.count || 0;
          existing.males += d.males || 0;
          existing.females += d.females || 0;
          gradeCounts.set(d.grade, existing);
        }
      }
      const scaleByGrade = new Map<string, any>((profile.gradeBreakdown || []).map((g: any) => [g.grade, g]));
      const ordered = (profile.grades || []).map((g: string) => {
        const scale = scaleByGrade.get(g);
        const b = gradeCounts.get(g);
        return {
          grade: g,
          count: b?.count || 0,
          males: b?.males || 0,
          females: b?.females || 0,
          remark: b?.remark || scale?.remark || null,
          range: scale?.minScore != null && scale?.maxScore != null ? `${scale.minScore}-${scale.maxScore}` : null,
        };
      });
      const legendRows = ordered.map(({ grade, count, males, females, remark, range }) => `
        <tr>
          <td class="text-center font-bold" style="color:${this.gradePieColor(grade)};font-size:13px">${grade}</td>
          <td style="color:#64748b;font-size:12px">${range || '—'}</td>
          <td style="color:#6b7280;font-size:12px">${remark || '—'}</td>
          <td class="text-center">${males}</td>
          <td class="text-center">${females}</td>
          <td class="text-center font-semibold">${count}</td>
          <td class="text-center">${totalAssessed > 0 ? ((count / totalAssessed) * 100).toFixed(1) : '0.0'}%</td>
          <td class="text-center"><div style="width:14px;height:14px;border-radius:3px;background:${this.gradePieColor(grade)};display:inline-block;vertical-align:middle"></div></td>
        </tr>`).join('');
      const distribution = ordered.map(({ grade, count }) => ({ grade, count }));
      return `
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:14px">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:4px">
            <strong style="color:#123b5d">${profile.systemName}</strong>
            <span class="grade-badge" style="background:${profile.source === 'CLASS' ? '#d1fae5' : '#dbeafe'};color:${profile.source === 'CLASS' ? '#047857' : '#1d4ed8'};font-size:11px">${profile.source}</span>
          </div>
          <div style="font-size:12px;color:#64748b;margin-bottom:10px">
            <strong>Quality</strong> (pass): ${profile.qualityBands?.description || '—'} ·
            <strong>Quantity</strong> (pass): ${profile.quantityBands?.description || '—'}
          </div>
          <div style="display:flex;gap:22px;align-items:center;flex-wrap:wrap">
            ${this.buildGradePie(distribution, totalAssessed)}
            <table style="width:auto;min-width:320px;font-size:13px">
              <thead><tr><th class="text-center">Grade</th><th class="text-center">Score Range</th><th>Remark</th><th class="text-center">M</th><th class="text-center">F</th><th class="text-center">Total</th><th class="text-center">%</th><th class="text-center">Colour</th></tr></thead>
              <tbody>${legendRows}</tbody>
            </table>
          </div>
        </div>`;
    }).join('');
    return `<div class="section-title">Grading Legend &amp; Grade Distribution (per grading system)</div>${blocks}`;
  }

  private buildTeacherAnalysisHtml(args: {
    report: any;
    overview: any;
    insights: any;
    term: any;
    schoolName: string;
    subtitle: string;
  }): { html: string; title: string; orientation: 'landscape' } {
    const { report, overview, insights } = args;
    const summary = report.summary;

    const pct = (v: number | null | undefined): string =>
      v == null ? '—' : `${Number(v).toFixed(1)}%`;
    const dash = (v: any): string => (v == null || v === '' ? '—' : String(v));

    // Consolidated fail rate (re-weighted across assignment row counts)
    const assessedTotal = (report.assignments || []).reduce((s, a) => s + (a.stats?.count || 0), 0);
    const failedTotal = (report.assignments || []).reduce(
      (s, a) => s + ((a.stats?.count || 0) * (a.stats?.failRate ?? 0)) / 100,
      0,
    );
    const overallFailRate = assessedTotal > 0 ? (failedTotal / assessedTotal) * 100 : null;

    // Summary cards
    const summaryCards = `
      <div class="summary-grid">
        <div class="summary-card"><div class="summary-value">${summary.classesCount}</div><div class="summary-label">Classes</div></div>
        <div class="summary-card"><div class="summary-value">${summary.subjectsCount}</div><div class="summary-label">Subjects</div></div>
        <div class="summary-card"><div class="summary-value">${summary.totalStudentsTaught}</div><div class="summary-label">Students</div></div>
        <div class="summary-card"><div class="summary-value">${summary.assessmentsAnalysed}</div><div class="summary-label">Assessments Analysed</div></div>
        <div class="summary-card" style="border-top-color:#2563eb"><div class="summary-value" style="color:#2563eb">${pct(summary.overallAverage)}</div><div class="summary-label">Overall Average</div></div>
        <div class="summary-card" style="border-top-color:#059669"><div class="summary-value" style="color:${summary.overallPassRate != null && summary.overallPassRate >= 60 ? '#059669' : '#dc2626'}">${pct(summary.overallPassRate)}</div><div class="summary-label">Pass Rate</div></div>
        <div class="summary-card" style="border-top-color:#dc2626"><div class="summary-value fail">${pct(overallFailRate)}</div><div class="summary-label">Fail Rate</div></div>
        <div class="summary-card" style="border-top-color:#7c3aed"><div class="summary-value" style="color:#7c3aed">${pct(summary.overallQualityPassRate)}</div><div class="summary-label">Quality Pass</div></div>
        <div class="summary-card" style="border-top-color:#0d9488"><div class="summary-value" style="color:#0d9488">${pct(summary.overallQuantityPassRate)}</div><div class="summary-label">Quantity Pass</div></div>
        <div class="summary-card" style="border-top-color:#f59e0b"><div class="summary-value" style="color:#d97706">${summary.assessedForGrading ?? 0}</div><div class="summary-label">Graded Learners</div></div>
        <div class="summary-card"><div class="summary-value fail">${summary.studentsAtRisk}</div><div class="summary-label">At Risk (&lt;40%)</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#dc2626">${summary.studentsRequiringIntervention}</div><div class="summary-label">Require Support</div></div>
      </div>`;

    const gradingBlock = this.buildGradeDistributionHtml(report.assignments || [], summary);

    // Per-class independent analysis sections (each assigned class, then consolidated)
    const byClass = new Map<string, any[]>();
    for (const a of report.assignments || []) {
      if (!byClass.has(a.classId)) byClass.set(a.classId, []);
      byClass.get(a.classId)!.push(a);
    }
    const perClassSections = Array.from(byClass.entries()).map(([classId, rows]) => {
      const first = rows[0];
      const profile = first?.gradingProfile;
      const totalEnrolled = rows.reduce((s, r) => s + (r.enrolledStudents || 0), 0);
      const totalAssessed = rows.reduce((s, r) => s + (r.assessedStudents || 0), 0);
      const averages = rows.map((r) => r.stats?.average).filter((v): v is number => v != null);
      const passRates = rows.map((r) => r.stats?.passRate).filter((v): v is number => v != null);
      const gapValues = rows.map((r) => r.gender?.gap?.averageGap).filter((v): v is number => v != null);
      const classAverage = averages.length ? averages.reduce((s, v) => s + v, 0) / averages.length : null;
      const classPassRate = passRates.length ? passRates.reduce((s, v) => s + v, 0) / passRates.length : null;
      const assessCount = rows.reduce((s, r) => s + (r.stats?.count || 0), 0);
      const failCount = rows.reduce(
        (s, r) => s + ((r.stats?.count || 0) * (r.stats?.failRate ?? 0)) / 100,
        0,
      );
      const classFailRate = assessCount > 0 ? (failCount / assessCount) * 100 : null;
      const gradedRows = rows.filter((r) => r.assessedStudents > 0);
      const gradedTotal = gradedRows.reduce((s, r) => s + r.assessedStudents, 0);
      const qualityPassed = gradedRows.reduce((s, r) => s + (r.qualityPassed || 0), 0);
      const quantityPassed = gradedRows.reduce((s, r) => s + (r.quantityPassed || 0), 0);
      const classQualityRate = gradedTotal > 0 ? (qualityPassed / gradedTotal) * 100 : null;
      const classQuantityRate = gradedTotal > 0 ? (quantityPassed / gradedTotal) * 100 : null;
      const atRisk = rows.reduce((s, r) => s + (r.atRiskCount || 0), 0);
      const classGap = gapValues.length ? gapValues.reduce((s, v) => s + v, 0) / gapValues.length : null;
      const trendDelta = rows.reduce((s, r) => s + (r.trendDelta ?? 0), 0) / (rows.length || 1);

      const gradeCounts = new Map<string, number>();
      const gradeMales = new Map<string, number>();
      const gradeFemales = new Map<string, number>();
      for (const r of rows) {
        for (const d of r.gradeScaleDistribution || []) {
          gradeCounts.set(d.grade, (gradeCounts.get(d.grade) || 0) + (d.count || 0));
          gradeMales.set(d.grade, (gradeMales.get(d.grade) || 0) + (d.males || 0));
          gradeFemales.set(d.grade, (gradeFemales.get(d.grade) || 0) + (d.females || 0));
        }
      }
      const scaleByGrade = new Map<string, any>((profile?.gradeBreakdown || []).map((s: any) => [s.grade, s]));
      const orderedGrades: string[] = [...(profile?.grades || [])];
      for (const g of Array.from(gradeCounts.keys())) {
        if (!orderedGrades.includes(g)) orderedGrades.push(g);
      }
      const maxCount = Math.max(1, ...Array.from(gradeCounts.values()));
      const legendRows = orderedGrades.map((g) => {
        const scale = scaleByGrade.get(g);
        const count = gradeCounts.get(g) || 0;
        const males = gradeMales.get(g) || 0;
        const females = gradeFemales.get(g) || 0;
        const range = scale?.minScore != null && scale?.maxScore != null ? `${scale.minScore}-${scale.maxScore}` : null;
        const pctVal = gradedTotal > 0 ? ((count / gradedTotal) * 100).toFixed(1) : '0.0';
        return `
          <tr>
            <td class="text-center font-bold" style="color:${this.gradePieColor(g)};font-size:13px">${g}</td>
            <td style="color:#64748b;font-size:12px">${range || '—'}</td>
            <td style="color:#6b7280;font-size:12px">${scale?.remark || '—'}</td>
            <td class="text-center">${males}</td>
            <td class="text-center">${females}</td>
            <td class="text-center"><div style="display:flex;align-items:center;gap:6px"><div style="height:11px;width:${Math.max((count / maxCount) * 100, count ? 3 : 0)}%;max-width:150px;background:${this.gradePieColor(g)};border-radius:3px"></div><span style="font-size:12px">${count}</span></div></td>
            <td class="text-center">${pctVal}%</td>
          </tr>`;
      }).join('');

      const subjectRows = rows.map((a: any) => `
        <tr>
          <td style="font-weight:600">${dash(a.subjectName)}</td>
          <td class="text-center">${dash(a.stats?.count ?? 0)}</td>
          <td class="text-center font-bold" style="color:${this.scoreColor(a.stats?.average ?? 0)}">${pct(a.stats?.average)}</td>
          <td class="text-center">${pct(a.stats?.passRate)}</td>
          <td class="text-center" style="color:#dc2626">${pct(a.stats?.failRate)}</td>
          <td class="text-center">${pct(a.qualityPassRate)}</td>
          <td class="text-center">${pct(a.quantityPassRate)}</td>
        </tr>`).join('');

      return `
        <div class="section-title">Independent Analysis — ${dash(first?.className)}${profile?.systemName ? ` (${profile.systemName})` : ''}</div>
        <div class="summary-grid">
          <div class="summary-card"><div class="summary-value">${totalEnrolled}</div><div class="summary-label">Enrolled</div></div>
          <div class="summary-card"><div class="summary-value">${totalAssessed}</div><div class="summary-label">Assessed</div></div>
          <div class="summary-card"><div class="summary-value" style="color:#2563eb">${classAverage != null ? classAverage.toFixed(1) : '—'}${classAverage != null ? '%' : ''}</div><div class="summary-label">Average</div></div>
          <div class="summary-card"><div class="summary-value pass">${classPassRate != null ? classPassRate.toFixed(1) : '—'}${classPassRate != null ? '%' : ''}</div><div class="summary-label">Pass Rate</div></div>
          <div class="summary-card"><div class="summary-value fail">${classFailRate != null ? classFailRate.toFixed(1) : '—'}${classFailRate != null ? '%' : ''}</div><div class="summary-label">Fail Rate</div></div>
          <div class="summary-card" style="border-top-color:#7c3aed"><div class="summary-value" style="color:#7c3aed">${classQualityRate != null ? classQualityRate.toFixed(1) : '—'}${classQualityRate != null ? '%' : ''}</div><div class="summary-label">Quality Pass</div></div>
          <div class="summary-card" style="border-top-color:#0d9488"><div class="summary-value" style="color:#0d9488">${classQuantityRate != null ? classQuantityRate.toFixed(1) : '—'}${classQuantityRate != null ? '%' : ''}</div><div class="summary-label">Quantity Pass</div></div>
          <div class="summary-card"><div class="summary-value fail">${atRisk}</div><div class="summary-label">At Risk</div></div>
          <div class="summary-card"><div class="summary-value">${classGap != null ? Math.abs(classGap).toFixed(1) : '—'}</div><div class="summary-label">Gender Gap (pts)</div></div>
          <div class="summary-card"><div class="summary-value">${trendDelta > 3 ? 'Improving' : trendDelta < -3 ? 'Declining' : trendDelta == null ? '—' : 'Stable'}</div><div class="summary-label">Trend</div></div>
        </div>
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:14px">
          <div style="font-size:12px;color:#64748b;margin-bottom:8px">
            <strong>Grading Legend &amp; Distribution</strong> (${dash(profile?.systemName)}) —
            <strong>Quality</strong> (pass): ${dash(profile?.qualityBands?.description)} ·
            <strong>Quantity</strong> (pass): ${dash(profile?.quantityBands?.description)}
          </div>
          <table>
            <thead><tr><th class="text-center">Grade</th><th class="text-center">Score Range</th><th>Remark</th><th class="text-center">M</th><th class="text-center">F</th><th class="text-center">Learners</th><th class="text-center">%</th></tr></thead>
            <tbody>${legendRows || '<tr><td colspan="7" class="text-center">No graded learners.</td></tr>'}</tbody>
          </table>
        </div>
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:6px 10px;margin-bottom:14px">
          <table>
            <thead><tr><th>Subject</th><th class="text-center">Assessed</th><th class="text-center">Average</th><th class="text-center">Pass %</th><th class="text-center">Fail %</th><th class="text-center">Quality %</th><th class="text-center">Quantity %</th></tr></thead>
            <tbody>${subjectRows}</tbody>
          </table>
        </div>`;
    }).join('');

    // Assignment performance table (now includes grading-system Quality/Quantity)
    const assignmentRows = (report.assignments || [])
      .map((a: any) => `
        <tr>
          <td style="font-weight:600">${dash(a.className)}</td>
          <td>${dash(a.subjectName)}</td>
          <td style="color:#6b7280;font-size:11px">${dash(a.gradingProfile?.systemName)}</td>
          <td class="text-center">${dash(a.stats?.count ?? 0)}</td>
          <td class="text-center font-bold" style="color:${this.scoreColor(a.stats?.average ?? 0)}">${pct(a.stats?.average)}</td>
          <td class="text-center">${pct(a.stats?.highest)}</td>
          <td class="text-center">${pct(a.stats?.lowest)}</td>
          <td class="text-center">${pct(a.stats?.passRate)}</td>
          <td class="text-center" style="color:#dc2626">${pct(a.stats?.failRate)}</td>
          <td class="text-center"><span class="grade-badge" style="background:${(a.qualityPassRate ?? 0) >= 60 ? '#d1fae5' : '#fee2e2'};color:${(a.qualityPassRate ?? 0) >= 60 ? '#047857' : '#dc2626'}">${pct(a.qualityPassRate)}</span></td>
          <td class="text-center"><span class="grade-badge" style="background:${(a.quantityPassRate ?? 0) >= 60 ? '#dbeafe' : '#fee2e2'};color:${(a.quantityPassRate ?? 0) >= 60 ? '#1d4ed8' : '#dc2626'}">${pct(a.quantityPassRate)}</span></td>
          <td class="text-center">${dash(a.trend)}</td>
        </tr>`)
      .join('');

    // Gender analysis rows
    const genderRows = (report.assignments || [])
      .filter((a: any) => a.gender?.available)
      .map((a: any) => `
        <tr>
          <td style="font-weight:600">${dash(a.className)}</td>
          <td>${dash(a.subjectName)}</td>
          <td class="text-center">${pct(a.gender.female?.average)}</td>
          <td class="text-center">${pct(a.gender.male?.average)}</td>
          <td class="text-center font-bold">${a.gender.gap?.averageGap != null ? Math.abs(a.gender.gap.averageGap).toFixed(1) : '—'}</td>
          <td class="text-center">${dash(a.gender.gap?.classification)}</td>
        </tr>`)
      .join('');

    // Competency rows
    const competencyBody = (report.competency?.classCompetency?.length || 0) > 0
      ? report.competency.classCompetency
          .slice(0, 20)
          .map((c: any) => `
            <tr>
              <td>${dash(c.className)}</td>
              <td>${dash(c.subjectName)}</td>
              <td style="font-weight:600">${dash(c.competencyName)}</td>
              <td class="text-center font-bold">${pct(c.averageMastery)}</td>
              <td class="text-center"><span class="grade-badge" style="color:${this.gradeColor(c.status === 'MASTERED' ? 'A' : c.status === 'DEVELOPING' ? 'C' : 'E').text};background:${this.gradeColor(c.status === 'MASTERED' ? 'A' : c.status === 'DEVELOPING' ? 'C' : 'E').bg}">${dash(c.status)}</span></td>
            </tr>`)
          .join('')
      : `<tr><td colspan="5" class="text-center">${dash(report.competency?.dataRequired || 'No competency data available.')}</td></tr>`;

    // At-risk summary (concise for print — full per-learner details stay in the dashboard)
    const atRiskRowsData = report.atRisk || [];
    const riskLevelCounts = atRiskRowsData.reduce((m: Record<string, number>, s: any) => {
      m[s.riskLevel] = (m[s.riskLevel] || 0) + 1;
      return m;
    }, {} as Record<string, number>);
    const highCount = riskLevelCounts.HIGH || 0;
    const moderateCount = riskLevelCounts.MODERATE || 0;
    const otherRiskCount = Math.max(0, atRiskRowsData.length - highCount - moderateCount);
    const classesAffected = new Set(atRiskRowsData.map((s) => s.className)).size;
    const subjectsAffected = new Set(atRiskRowsData.map((s) => s.subjectName)).size;
    const atRiskAverages = atRiskRowsData.map((s) => s.currentAverage).filter((v): v is number => v != null);
    const avgAtRisk = atRiskAverages.length ? atRiskAverages.reduce((a, b) => a + b, 0) / atRiskAverages.length : null;
    const focusLearners = [...atRiskRowsData]
      .sort(
        (a, b) =>
          (b.riskLevel === 'HIGH' ? 1 : 0) - (a.riskLevel === 'HIGH' ? 1 : 0) ||
          (a.currentAverage ?? 101) - (b.currentAverage ?? 101),
      )
      .slice(0, 12);
    const focusRows = focusLearners
      .map(
        (s: any) => `
          <tr>
            <td style="font-weight:600">${dash(s.studentName)}</td>
            <td>${dash(s.className)}</td>
            <td>${dash(s.subjectName)}</td>
            <td class="text-center font-bold" style="color:${this.scoreColor(s.currentAverage ?? 0)}">${pct(s.currentAverage)}</td>
            <td class="text-center"><span class="grade-badge" style="color:${this.gradeColor(s.grade || 'F').text};background:${this.gradeColor(s.grade || 'F').bg}">${dash(s.grade)}</span></td>
            <td class="text-center">${dash(s.trend)}</td>
            <td class="text-center"><span class="grade-badge" style="color:#fff;background:${s.riskLevel === 'HIGH' ? '#dc2626' : s.riskLevel === 'MODERATE' ? '#d97706' : '#16a34a'}">${dash(s.riskLevel)}</span></td>
          </tr>`,
      )
      .join('');
    const uniqueActions = [...new Set(atRiskRowsData.map((s) => s.recommendedIntervention).filter(Boolean))].slice(0, 8);
    const actionItems = uniqueActions
      .map((a) => `<li>${a}</li>`)
      .join('') || '<li>No recommended actions recorded yet.</li>';

    const atRiskSummary = `
      <div class="section-title">Learners Requiring Support — Summary</div>
      <div class="summary-grid">
        <div class="summary-card"><div class="summary-value fail">${atRiskRowsData.length}</div><div class="summary-label">Learners Flagged</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#dc2626">${highCount}</div><div class="summary-label">HIGH Risk</div></div>
        <div class="summary-card"><div class="summary-value" style="color:#d97706">${moderateCount}</div><div class="summary-label">Moderate Risk</div></div>
        <div class="summary-card"><div class="summary-value">${otherRiskCount}</div><div class="summary-label">Watch List</div></div>
        <div class="summary-card"><div class="summary-value">${classesAffected}</div><div class="summary-label">Classes Affected</div></div>
        <div class="summary-card"><div class="summary-value">${subjectsAffected}</div><div class="summary-label">Subjects Affected</div></div>
        <div class="summary-card"><div class="summary-value fail">${pct(avgAtRisk)}</div><div class="summary-label">Avg. Score (flagged)</div></div>
      </div>
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:14px">
        <div style="font-weight:600;color:#123b5d;margin-bottom:8px">Focus Learners (highest risk)</div>
        <table>
          <thead><tr><th>Student</th><th>Class</th><th>Subject</th><th class="text-center">Average</th><th class="text-center">Grade</th><th class="text-center">Trend</th><th class="text-center">Risk</th></tr></thead>
          <tbody>${focusRows || '<tr><td colspan="7" class="text-center">No learners currently require support.</td></tr>'}</tbody>
        </table>
      </div>
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:14px">
        <div style="font-weight:600;color:#123b5d;margin-bottom:8px">Recommended Actions</div>
        <ul style="margin:0 0 8px 20px;line-height:1.7;color:#374151">${actionItems}</ul>
        <p style="margin:0;font-size:11px;color:#94a3b8">Full per-learner details, flags and personalised interventions are available in the My Teaching Analysis dashboard.</p>
      </div>`;

    // Action plan rows
    const actionPlan = (insights?.actionPlan || []).map((a: any) => `
        <tr>
          <td style="font-weight:600">${dash(a.problem)}</td>
          <td>${dash(a.evidence)}</td>
          <td>${dash(a.intervention)}</td>
          <td class="text-center">${dash(a.duration)}</td>
          <td>${dash(a.successIndicator)}</td>
          <td>${dash(a.followUp)}</td>
        </tr>`).join('');

    const insightsBlock = insights ? `
      <div class="section-title">Intelligence Summary</div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 18px;margin-bottom:14px;line-height:1.7;">
        <p style="margin:0 0 8px"><strong>What is happening:</strong> ${dash(insights.whatIsHappening)}</p>
        ${insights.howSerious?.text ? `<p style="margin:0 0 8px"><strong>Seriousness:</strong> ${dash(insights.howSerious.text)}</p>` : ''}
        <p style="margin:0"><strong>Where the problem sits:</strong> ${dash(insights.whereIsTheProblem)}</p>
      </div>
      <div class="section-title">Contributing Factors (hypotheses, not proven causes)</div>
      <ul style="margin:0 0 16px 20px;line-height:1.7;">${(insights.whatMayBeContributing || []).map((c: string) => `<li>${c}</li>`).join('') || '<li>No consistent contributing factor detected.</li>'}</ul>
      <div class="section-title">Strengths</div>
      <ul style="margin:0 0 16px 20px;line-height:1.7;">${(insights.strengths || []).map((s: string) => `<li>${s}</li>`).join('') || '<li>Baseline data available.</li>'}</ul>
      <div class="section-title">Action Plan</div>
      <table><thead><tr><th>Problem</th><th>Evidence</th><th>Intervention</th><th class="text-center">Duration</th><th>Success Indicator</th><th>Follow-up</th></tr></thead>
        <tbody>${actionPlan || '<tr><td colspan="6" class="text-center">No action plan yet.</td></tr>'}</tbody>
      </table>
      <div class="section-title">Evidence &amp; Fact Check</div>
      <ul style="margin:0 0 16px 20px;line-height:1.7;">${(insights.factCheck || []).map((f: any) => `<li><strong>${dash(f.type)}:</strong> ${dash(f.text)} <em style="color:#64748b">(${dash(f.evidence)})</em></li>`).join('') || '<li>No fact-check records.</li>'}</ul>`
      : '';

    const content = `${this.buildMetaBar([
        { label: 'Teacher', value: report.header.teacherName },
        { label: 'Department', value: report.header.department || '' },
        { label: 'Term', value: `${args.term.name} (${args.term.academicYear?.name || ''})` },
        { label: 'Exam Type', value: report.header.examType },
        { label: 'Generated', value: new Date(report.header.generatedDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) },
      ])}
      ${summaryCards}
      ${perClassSections}
      <div class="section-title">Consolidated Analysis — Grading Legend &amp; Grade Distribution (per grading system)</div>
      ${gradingBlock}
      ${insightsBlock}
      <div class="section-title">Consolidated Class &amp; Subject Performance (with Quality/Quantity pass per grading system)</div>
      <table><thead><tr><th>Class</th><th>Subject</th><th>Grading System</th><th class="text-center">Assessed</th><th class="text-center">Average</th><th class="text-center">Highest</th><th class="text-center">Lowest</th><th class="text-center">Pass %</th><th class="text-center">Fail %</th><th class="text-center">Quality %</th><th class="text-center">Quantity %</th><th class="text-center">Trend</th></tr></thead>
        <tbody>${assignmentRows || '<tr><td colspan="12" class="text-center">No class/subject data available.</td></tr>'}</tbody>
      </table>
      ${(genderRows ? `<div class="section-title">Gender Analysis</div>
      <table><thead><tr><th>Class</th><th>Subject</th><th class="text-center">Female Avg</th><th class="text-center">Male Avg</th><th class="text-center">Gap (pts)</th><th class="text-center">Classification</th></tr></thead>
        <tbody>${genderRows}</tbody></table>` : '')}
      <div class="section-title">Competency / Topic Mastery</div>
      <table><thead><tr><th>Class</th><th>Subject</th><th>Competency</th><th class="text-center">Mastery</th><th class="text-center">Status</th></tr></thead>
        <tbody>${competencyBody}</tbody></table>
      ${atRiskSummary}`;

    const html = this.buildEnhancedReportShell({
      schoolName: args.schoolName,
      subtitle: args.subtitle,
      title: 'Teacher Analysis and Intelligence Report',
      content,
      orientation: 'landscape',
    });
    return { html, title: 'Teacher Analysis and Intelligence Report', orientation: 'landscape' as const };
  }

  async previewTeacherAnalysisHtml(request: ReportGenerationRequest): Promise<{ html: string; data: any }> {
    const { userId, term, report, overview, insights } = await this.prepareTeacherAnalysisData(request);
    const { html } = this.buildTeacherAnalysisHtml({
      report,
      overview,
      insights,
      term,
      schoolName: report.header.schoolName,
      subtitle: `${report.header.title} — ${report.header.teacherName} — ${term.name} (${term.academicYear?.name || ''})`,
    });
    return { html, data: { teacherName: report.header.teacherName, term: term.name, academicYear: term.academicYear?.name || '' } };
  }

  private async generateTeacherAnalysisReport(request: ReportGenerationRequest) {
    const { userId, term, report, overview, insights } = await this.prepareTeacherAnalysisData(request);

    const { html } = this.buildTeacherAnalysisHtml({
      report,
      overview,
      insights,
      term,
      schoolName: report.header.schoolName,
      subtitle: `${report.header.title} — ${report.header.teacherName} — ${term.name} (${term.academicYear?.name || ''})`,
    });

    const buffer = await this.renderHtmlToPdf(html, request.schoolId, true);
    const result = await this.cloudinary.uploadBuffer(buffer, {
      folder: `${FOLDERS.system}/reports`,
      publicId: `teacher-analysis-${userId}-${request.termId}-${Date.now()}`,
      resourceType: 'raw',
    });
    return { buffer, url: result.secureUrl, publicId: result.publicId };
  }

  private async generateRankingReport(request: ReportGenerationRequest) {
    const [school, term, classInfo] = await Promise.all([
      this.prisma.school.findUnique({ where: { id: request.schoolId } }),
      this.prisma.term.findUnique({ where: { id: request.termId }, include: { academicYear: true } }),
      this.prisma.class.findUnique({ where: { id: request.classId }, select: { name: true } }),
    ]);
    if (!term) throw new BadRequestException('Term not found');

    const rankings = await this.rankingService.computeClassRankings(
      request.classId!, request.termId!, request.schoolId, request.examType,
    );
    const validRankings = rankings || [];
    const average = validRankings.length > 0
      ? validRankings.reduce((sum: number, row: any) => sum + (row.average || 0), 0) / validRankings.length
      : 0;
    const passCount = validRankings.filter((row: any) => (row.average || 0) >= 50).length;
    const distinctionCount = validRankings.filter((row: any) => (row.average || 0) >= 75).length;
    const atRiskCount = validRankings.filter((row: any) => (row.average || 0) < 40).length;
    const topThree = validRankings.slice(0, 3);
    const podium = topThree.map((row: any, index: number) => `<div class="summary-card" style="border-top-color:${['#d97706', '#64748b', '#b45309'][index]}"><div style="font-size:24px">${['🥇', '🥈', '🥉'][index]}</div><div style="font-weight:700;color:#123b5d">${row.firstName} ${row.lastName}</div><div class="summary-value" style="font-size:20px;color:${this.scoreColor(row.average)}">${Number(row.average || 0).toFixed(1)}%</div><div class="summary-label">Rank ${row.rank}</div></div>`).join('');
    const rows = validRankings.map((row: any, index: number) => {
      const grade = row.grade || (row.average >= 75 ? 'A' : row.average >= 65 ? 'B' : row.average >= 50 ? 'C' : row.average >= 40 ? 'D' : 'E');
      const gc = this.gradeColor(grade);
      const percentile = validRankings.length > 1 ? ((validRankings.length - (row.rank || index + 1)) / (validRankings.length - 1) * 100) : 100;
      return `<tr><td class="text-center font-bold" style="color:${index < 3 ? '#d97706' : '#64748b'}">${index < 3 ? ['🥇', '🥈', '🥉'][index] : index + 1}</td><td style="font-weight:600">${row.firstName} ${row.lastName}</td><td>${row.admissionNumber || '—'}</td><td class="text-center">${row.gender || '—'}</td><td class="text-center font-bold" style="color:${this.scoreColor(row.average)}">${Number(row.average || 0).toFixed(1)}%</td><td class="text-center"><span class="grade-badge" style="color:${gc.text};background:${gc.bg}">${grade}</span></td><td class="text-center">${row.subjectCount || 0}</td><td class="text-center">${percentile.toFixed(0)}th</td></tr>`;
    }).join('');

    const html = this.buildEnhancedReportShell({
      schoolName: school?.name || 'School',
      subtitle: `Class Ranking Report — ${classInfo?.name || ''} — ${term.name} (${term.academicYear?.name || ''})`,
      title: 'Class Ranking Report',
      content: this.buildMetaBar([
        { label: 'Class', value: classInfo?.name || '' },
        { label: 'Term', value: term.name },
        { label: 'Year', value: term.academicYear?.name || '' },
        { label: 'Exam', value: request.examType || 'END_TERM' },
        { label: 'Ranking Basis', value: 'Average subject performance' },
      ]) + `<div class="summary-grid"><div class="summary-card"><div class="summary-value">${validRankings.length}</div><div class="summary-label">Students Ranked</div></div><div class="summary-card"><div class="summary-value">${average.toFixed(1)}%</div><div class="summary-label">Class Average</div></div><div class="summary-card"><div class="summary-value pass">${validRankings.length ? (passCount / validRankings.length * 100).toFixed(1) : '0.0'}%</div><div class="summary-label">Pass Rate</div></div><div class="summary-card"><div class="summary-value" style="color:#7c3aed">${distinctionCount}</div><div class="summary-label">Distinction (75%+)</div></div><div class="summary-card"><div class="summary-value fail">${atRiskCount}</div><div class="summary-label">At Risk (&lt;40%)</div></div></div><div class="section-title">Top Three Performers</div><div class="summary-grid">${podium || '<p>No ranked students available.</p>'}</div><div class="section-title">Full Class Ranking</div><table><thead><tr><th class="text-center">Rank</th><th>Student</th><th>Admission No.</th><th class="text-center">Gender</th><th class="text-center">Average</th><th class="text-center">Grade</th><th class="text-center">Subjects</th><th class="text-center">Percentile</th></tr></thead><tbody>${rows || '<tr><td colspan="8" class="text-center">No ranking data available.</td></tr>'}</tbody></table>`,
      orientation: 'portrait',
    });
    const buffer = await this.renderHtmlToPdf(html, request.schoolId);
    const result = await this.cloudinary.uploadBuffer(buffer, { folder: `${FOLDERS.system}/reports`, publicId: `ranking-${request.classId}-${request.termId}-${Date.now()}`, resourceType: 'raw' });
    return { buffer, url: result.secureUrl, publicId: result.publicId };
  }

  private async renderHtmlToPdf(html: string, schoolId: string, includeDefaultSignature = false): Promise<Buffer> {
    const puppeteer = await import('puppeteer');
    const os = await import('os');
    const crypto = await import('crypto');
    const path = await import('path');

    const userDataDir = path.join(os.tmpdir(), `puppeteer_${crypto.randomBytes(8).toString('hex')}`);
    const browser = await puppeteer.launch({
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      userDataDir,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      headless: true,
      timeout: 120000,
    });

    const page = await browser.newPage();
    page.setDefaultTimeout(60000);
    let stampedHtml = await this.templateRenderer.applyDefaultStamp(schoolId, html);
    if (stampedHtml === html) {
      stampedHtml = await this.attachLegacyDefaultStamp(schoolId, html);
    }
    const reportHtml = includeDefaultSignature
      ? await this.attachDefaultSignature(schoolId, stampedHtml)
      : stampedHtml;
    await page.setContent(this.enforceMinimumFontSize(reportHtml), { waitUntil: 'networkidle0' as any });

    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
    });

    await browser.close();
    return Buffer.from(pdf);
  }

  private async attachDefaultSignature(schoolId: string, html: string): Promise<string> {
    try {
      const signature = await this.prisma.digitalSignature.findFirst({
        where: { schoolId, isDefault: true, status: 'ACTIVE' },
        orderBy: { updatedAt: 'desc' },
        select: { imageUrl: true, signatureData: true, transparentImageUrl: true, processedImageUrl: true },
      });
      const source = signature?.transparentImageUrl || signature?.processedImageUrl || signature?.imageUrl || signature?.signatureData;
      if (!source) {
        this.logger.warn(`Teacher analysis signature skipped: no active default signature for school ${schoolId}`);
        return html;
      }
      if (!/^https:\/\/|^data:image\/(png|jpe?g|webp);base64,/i.test(source)) {
        if (/^<svg[\s>]/i.test(source) && !/<script\b/i.test(source)) {
          const svgSource = `data:image/svg+xml;base64,${Buffer.from(source, 'utf8').toString('base64')}`;
          const svgBlock = `<div style="page-break-inside:avoid;margin-top:26px;display:flex;justify-content:flex-end;"><div style="width:220px;text-align:center;color:#475569;font-size:11px;"><img src="${svgSource}" alt="Digital signature" style="display:block;max-width:190px;max-height:70px;margin:0 auto 6px;object-fit:contain;" /><div style="border-top:1px solid #64748b;padding-top:5px;">Digitally signed</div></div></div>`;
          return html.includes('</body>') ? html.replace('</body>', `${svgBlock}</body>`) : `${html}${svgBlock}`;
        }
        this.logger.warn(`Teacher analysis signature skipped: unsupported signature asset for school ${schoolId}`);
        return html;
      }
      const block = `<div style="page-break-inside:avoid;margin-top:26px;display:flex;justify-content:flex-end;"><div style="width:220px;text-align:center;color:#475569;font-size:11px;"><img src="${source}" alt="Digital signature" style="display:block;max-width:190px;max-height:70px;margin:0 auto 6px;object-fit:contain;" /><div style="border-top:1px solid #64748b;padding-top:5px;">Digitally signed</div></div></div>`;
      return html.includes('</body>') ? html.replace('</body>', `${block}</body>`) : `${html}${block}`;
    } catch (error: any) {
      this.logger.warn(`Teacher analysis signature rendering failed: ${error?.message || error}`);
      return html;
    }
  }

  private async attachLegacyDefaultStamp(schoolId: string, html: string): Promise<string> {
    try {
      const stamp = await this.prisma.digitalStamp.findFirst({
        where: { schoolId, isDefault: true, isActive: true, status: 'ACTIVE' },
        orderBy: { updatedAt: 'desc' },
        select: { imageUrl: true, svgContent: true, width: true, height: true, opacity: true },
      });
      if (!stamp) return html;
      const svg = stamp.svgContent?.trim();
      const image = stamp.imageUrl?.trim();
      const visual = svg && /^<svg[\s>]/i.test(svg) && !/<script\b/i.test(svg)
        ? svg
        : image && /^https:\/\//i.test(image)
          ? `<img src="${image}" alt="Digital stamp" style="width:100%;height:100%;object-fit:contain;opacity:${stamp.opacity ?? 1};" />`
          : '';
      if (!visual) return html;
      const overlay = `<div style="position:fixed;right:18mm;bottom:18mm;width:${stamp.width || 150}px;height:${stamp.height || 150}px;z-index:9999;pointer-events:none;">${visual}</div>`;
      return html.includes('</body>') ? html.replace('</body>', `${overlay}</body>`) : `${html}${overlay}`;
    } catch (error: any) {
      this.logger.warn(`Legacy default stamp rendering failed: ${error?.message || error}`);
      return html;
    }
  }

  private enforceMinimumFontSize(html: string): string {
    return html
      .replace(/(font-size\s*:\s*)(\d+(?:\.\d+)?)(px)/gi, (_match, prefix, value, unit) =>
        `${prefix}${Math.max(14, Number(value))}${unit}`,
      )
      .replace(/(font-size\s*=\s*["'])(\d+(?:\.\d+)?)(["'])/gi, (_match, prefix, value, suffix) =>
        `${prefix}${Math.max(14, Number(value))}${suffix}`,
      );
  }

  private computeGrade(score: number, categories: any[]): string {
    if (categories.length > 0) {
      for (const cat of categories) {
        if (score >= cat.minScore) return cat.name;
      }
      return categories[categories.length - 1].name;
    }
    if (score >= 75) return 'A';
    if (score >= 65) return 'B';
    if (score >= 50) return 'C';
    if (score >= 40) return 'D';
    return 'E';
  }

  // ===== Enhanced report shell (matches Web Platform Results Management templates) =====

  private scoreColor(pct: number | null | undefined): string {
    if (pct == null) return '#9ca3af';
    if (pct >= 75) return '#059669';
    if (pct >= 50) return '#3b82f6';
    if (pct >= 40) return '#d97706';
    return '#dc2626';
  }

  private gradeColor(grade?: string | null): { text: string; bg: string } {
    const map: Record<string, [string, string]> = {
      'A+': ['#059669', '#d1fae5'], 'A': ['#059669', '#d1fae5'], 'A-': ['#059669', '#d1fae5'],
      'B+': ['#2563eb', '#dbeafe'], 'B': ['#2563eb', '#dbeafe'], 'B-': ['#2563eb', '#dbeafe'],
      'C+': ['#d97706', '#fef3c7'], 'C': ['#d97706', '#fef3c7'], 'C-': ['#d97706', '#fef3c7'],
      'D+': ['#dc2626', '#fee2e2'], 'D': ['#dc2626', '#fee2e2'], 'D-': ['#dc2626', '#fee2e2'],
      'E': ['#dc2626', '#fee2e2'], 'F': ['#dc2626', '#fee2e2'],
      '1': ['#059669', '#d1fae5'], '2': ['#2563eb', '#dbeafe'], '3': ['#d97706', '#fef3c7'], '4': ['#dc2626', '#fee2e2'], '5': ['#dc2626', '#fee2e2'],
    };
    const entry = grade ? map[grade.trim()] : undefined;
    return entry ? { text: entry[0], bg: entry[1] } : { text: '#9ca3af', bg: '#f3f4f6' };
  }

  private enhancedReportStyles(orientation: 'landscape' | 'portrait' = 'portrait'): string {
    return `
      @page { margin: 15mm; size: A4 ${orientation}; }
      * { box-sizing: border-box; margin: 0; padding: 0; }
       body { font-family: 'Segoe UI', system-ui, -apple-system, Arial, sans-serif; font-size: 14px; color: #1f2937; background: white; padding: 24px; line-height: 1.4; }
       .report-header { text-align: center; margin-bottom: 24px; padding: 20px 24px; background: linear-gradient(135deg, #123b5d 0%, #0f766e 52%, #2563eb 100%); border-radius: 12px; color: white; box-shadow: 0 8px 20px rgba(15,118,110,0.16); }
      .school-name { font-size: 22px; font-weight: 700; color: white; text-transform: uppercase; letter-spacing: 1px; text-shadow: 0 1px 2px rgba(0,0,0,0.2); }
       .school-sub { font-size: 12px; color: #dbeafe; margin-top: 4px; }
      .report-title { font-size: 16px; font-weight: 600; color: white; margin-top: 8px; text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.95; }
       .report-meta { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-bottom: 20px; font-size: 13px; color: #334155; background: #f0fdfa; padding: 12px 16px; border-radius: 8px; border: 1px solid #99f6e4; }
       .report-meta strong { color: #115e59; }
      table { width: 100%; border-collapse: collapse; font-size: 14px; }
        th { background: #123b5d; color: white; padding: 9px 10px; text-align: left; font-size: 14px; text-transform: uppercase; letter-spacing: 0.4px; border: 1px solid #1e4d70; }
       td { padding: 6px 10px; border: 1px solid #e5e7eb; font-size: 14px; }
       tr:nth-child(even) { background: #f8fafc; }
      .text-center { text-align: center; }
      .text-right { text-align: right; }
      .font-bold { font-weight: 700; }
      .font-semibold { font-weight: 600; }
      .pass { color: #059669; }
      .fail { color: #dc2626; }
      .warn { color: #d97706; }
      .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 20px; }
       .summary-card { background: linear-gradient(180deg, #ffffff, #f0fdfa); border: 1px solid #cbd5e1; border-top: 3px solid #0f766e; border-radius: 10px; padding: 14px 16px; text-align: center; box-shadow: 0 2px 7px rgba(15,23,42,0.05); }
       .summary-value { font-size: 24px; font-weight: 700; color: #123b5d; }
       .summary-label { font-size: 13px; color: #6b7280; margin-top: 2px; text-transform: uppercase; letter-spacing: 0.5px; }
       .grade-badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 13px; font-weight: 700; }
      .signatures { margin-top: 40px; display: flex; justify-content: space-between; }
      .sig { text-align: center; flex: 1; }
       .sig-line { width: 180px; border-top: 1px solid #1f2937; margin: 40px auto 0; padding-top: 6px; font-size: 13px; color: #6b7280; }
       .footer { text-align: center; margin-top: 20px; padding-top: 12px; border-top: 1px solid #e5e7eb; font-size: 13px; color: #9ca3af; }
       .section-title { font-size: 14px; font-weight: 700; color: #123b5d; margin: 22px 0 12px; padding: 0 0 7px 10px; border-bottom: 2px solid #99f6e4; border-left: 4px solid #0f766e; }
      .chart-bar { height: 18px; border-radius: 4px; }
      .bar-track { background: #f3f4f6; border-radius: 4px; height: 18px; overflow: hidden; }
    `;
  }

  private buildEnhancedReportShell(opts: {
    schoolName: string;
    subtitle?: string;
    title: string;
    content: string;
    orientation?: 'landscape' | 'portrait';
  }): string {
    return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>${opts.title}</title>
<style>${this.enhancedReportStyles(opts.orientation || 'portrait')}</style>
</head>
<body>
<div class="report-header">
  <div class="school-name">${opts.schoolName}</div>
  ${opts.subtitle ? `<div class="report-title">${opts.subtitle}</div>` : ''}
</div>
${opts.content}
<div class="footer">Smart Tech SaaS - Results Management System | Confidential</div>
</body></html>`;
  }

  private buildMetaBar(meta: Array<{ label: string; value: string }>): string {
    const spans = meta
      .filter(m => m.value)
      .map(m => `<span><strong>${m.label}:</strong> ${m.value}</span>`)
      .join('');
    return `<div class="report-meta">${spans}</div>`;
  }
}
