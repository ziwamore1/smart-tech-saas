import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  Optional,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as puppeteer from 'puppeteer';
import { AnalyticsService } from '../analytics/analytics.service';
import { ReportCardEngineService } from '../report-card-engine/report-card-engine.service';
import { TemplateRendererService } from '../report-template-builder/template-renderer.service';
import { canonicalSignatoryRole } from '../report-template-builder/signatory-role.util';
import { CloudinaryService, FOLDERS } from '../cloudinary/cloudinary.service';
import { SchoolEventsGateway } from '../common/school-events.gateway';
import { CompositeSubjectService } from '../composite-subject/composite-subject.service';
import { SchoolActivityService } from '../common/services/school-activity.service';
import { ActivityEventType, ActivityCategory, ActivitySeverity } from '../common/types/activity-event.types';
import { checkEczEligibility, detectEczGradingSystem, detectEczGradingSystemFromScales, ECZ_MAX_BEST_SIX_POINTS } from '../ecz-eligibility/ecz-eligibility.util';
import * as fs from 'fs';
import * as path from 'path';
import * as handlebars from 'handlebars';
import * as os from 'os';
import * as crypto from 'crypto';
import { normalizeExamType } from '../common/utils/exam-type.util';

handlebars.registerHelper('math', (lhs: any, operator: string, rhs: any) => {
  const a = parseFloat(lhs) || 0;
  const b = parseFloat(rhs) || 0;
  switch (operator) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return b !== 0 ? a / b : 0;
    default: return 0;
  }
});

handlebars.registerHelper('gte', (a: any, b: any) => {
  return parseFloat(a) >= parseFloat(b);
});

handlebars.registerHelper('lt', (a: any, b: any) => {
  return parseFloat(a) < parseFloat(b);
});

handlebars.registerHelper('minus', (a: any, b: any) => {
  return Math.abs(parseFloat(a) - parseFloat(b)).toFixed(1);
});

handlebars.registerHelper('ne', (a: any, b: any) => {
  return a !== b;
});

handlebars.registerHelper('present', function(value: any) {
  return value != null && value !== '';
});

@Injectable()
export class ReportCardService {
  private readonly logger = new Logger(ReportCardService.name);

  constructor(
    private prisma: PrismaService,
    private analyticsService: AnalyticsService,
    private reportCardEngineService: ReportCardEngineService,
    private cloudinary: CloudinaryService,
    private compositeSubjectService: CompositeSubjectService,
    private templateRenderer: TemplateRendererService,
    @Optional() private schoolEvents?: SchoolEventsGateway,
    @Optional() private readonly activityService?: SchoolActivityService,
  ) {}

  private async uploadToCloudinary(buffer: Buffer, publicId: string): Promise<{ url: string | null; publicId: string | null }> {
    try {
      const result = await this.cloudinary.uploadBuffer(buffer, {
        folder: `${FOLDERS.system}/report-cards`,
        publicId,
        resourceType: 'raw',
      });
      return { url: result.secureUrl, publicId: result.publicId };
    } catch {
      return { url: null, publicId: null };
    }
  }

  /**
   * Appends the stamp-engine authenticity block (digital stamp SVG, QR,
   * serial, verification code/URL, digital signature) to an enhanced report
   * card when its ReportTemplate opts in via includeStamp/includeSignature.
   * Mirrors report-engine.attachReportAuthenticity. Fail-safe: template opt-out
   * or any stamp-engine error returns the HTML unchanged (never a fake stamp).
   */
  private async attachAuthenticity(
    schoolId: string,
    templateId: string | null | undefined,
    html: string,
    classContext?: {
      classId?: string | null;
      className?: string | null;
      classTeacherId?: string | null;
      classTeacherName?: string | null;
      includeDigitalStamp?: boolean | null;
      includeDigitalSignature?: boolean | null;
    } | null,
    options?: { includeStamp?: boolean | null; includeSignature?: boolean | null },
  ): Promise<string> {
    if (!templateId) return html;
    try {
      const optIn = options ?? {
        includeStamp: classContext?.includeDigitalStamp,
        includeSignature: classContext?.includeDigitalSignature,
      };
      const auth = await this.templateRenderer.finalizeReportAuthenticity(
        schoolId,
        templateId,
        classContext ?? null,
        {
          includeStamp: optIn?.includeStamp ?? undefined,
          includeSignature: optIn?.includeSignature ?? undefined,
        } as any,
      );
      if (!auth) return html;

      const htmlWithPlaceholders = html
        .replace(/\{\{\s*digital_stamp\s*\}\}/g, auth.placeholders.digital_stamp || '')
        .replace(/\{\{\s*digital_signature\s*\}\}/g, auth.placeholders.digital_signature || '')
        .replace(/\{\{\s*verification_qr\s*\}\}/g, auth.placeholders.verification_qr || '')
        .replace(/\{\{\s*document_serial\s*\}\}/g, auth.placeholders.document_serial || '')
        .replace(/\{\{\s*document_hash\s*\}\}/g, auth.placeholders.document_hash || '')
        .replace(/\{\{\s*issued_date\s*\}\}/g, auth.placeholders.issued_date || '')
        .replace(/\{\{\s*issued_timestamp\s*\}\}/g, auth.placeholders.issued_timestamp || '');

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
          <div>Verify online: <a href="${auth.verificationUrl}">${auth.verificationUrl}</a></div>
        </div>
      </div>
      ${auth.placeholders.digital_signature || ''}`;
      return htmlWithPlaceholders.includes('</body>')
        ? htmlWithPlaceholders.replace('</body>', `${block}\n</body>`)
        : `${htmlWithPlaceholders}\n${block}`;
    } catch (e: any) {
      this.logger.warn(`Report card authenticity attach skipped: ${e?.message ?? e}`);
      return html;
    }
  }

  private buildAuthenticityClassContext(engineData: any) {
    return engineData?.class
      ? {
          classId: engineData.class.id ?? null,
          className: engineData.class.name ?? null,
          classTeacherId: engineData.class.classTeacherId ?? null,
          classTeacherName: engineData.class.classTeacherName ?? null,
          includeDigitalStamp: engineData.class.includeDigitalStamp ?? null,
          includeDigitalSignature: engineData.class.includeDigitalSignature ?? null,
        }
      : null;
  }

  private async getAuthenticityClassContext(schoolId: string, classId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { name: true },
    });
    const classInfo = await this.prisma.class.findUnique({
      where: { id: classId },
      select: {
        id: true,
        name: true,
        includeDigitalStamp: true,
        includeDigitalSignature: true,
        classTeacher: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });
    return classInfo
      ? {
          classId: classInfo.id,
          className: classInfo.name,
          classTeacherId: classInfo.classTeacher?.id ?? null,
          classTeacherName: classInfo.classTeacher
            ? `${classInfo.classTeacher.firstName} ${classInfo.classTeacher.lastName}`.trim()
            : null,
          includeDigitalStamp: classInfo.includeDigitalStamp ?? null,
          includeDigitalSignature: classInfo.includeDigitalSignature ?? null,
          _schoolName: school?.name ?? '',
        }
      : null;
  }

  private async resolveSignatoryImageUrls(
    schoolId: string,
    templateId: string | null | undefined,
    classId: string | null | undefined,
  ): Promise<{
    classTeacherSignatureUrl: string | null;
    headTeacherSignatureUrl: string | null;
    deputySignatureUrl: string | null;
    classTeacherName: string | null;
  }> {
    const result = {
      classTeacherSignatureUrl: null as string | null,
      headTeacherSignatureUrl: null as string | null,
      deputySignatureUrl: null as string | null,
      classTeacherName: null as string | null,
    };

    try {
      // 1. Resolve class teacher name + personal DigitalSignature from Class relation
      if (classId) {
        const cls = await this.prisma.class.findUnique({
          where: { id: classId },
          select: {
            classTeacherId: true,
            classTeacher: {
              select: { firstName: true, lastName: true },
            },
          },
        });
        if (cls?.classTeacher) {
          result.classTeacherName =
            `${cls.classTeacher.firstName} ${cls.classTeacher.lastName}`.trim();
        }
        if (cls?.classTeacherId) {
          const sig = await this.prisma.digitalSignature.findFirst({
            where: { schoolId, userId: cls.classTeacherId, status: 'ACTIVE' },
            orderBy: { isDefault: 'desc' },
            select: {
              transparentImageUrl: true,
              processedImageUrl: true,
              imageUrl: true,
              signatureData: true,
            },
          });
          if (sig) {
            result.classTeacherSignatureUrl =
              sig.transparentImageUrl || sig.processedImageUrl || sig.imageUrl || sig.signatureData || null;
          }
        }
      }

      // 2. Resolve per-role image URLs from TemplateSignatory bindings
      if (templateId) {
        const signatories = await this.prisma.templateSignatory.findMany({
          where: { templateId },
          include: {
            signature: {
              select: {
                transparentImageUrl: true,
                processedImageUrl: true,
                imageUrl: true,
                signatureData: true,
              },
            },
          },
        });

        const pickUrl = (s: typeof signatories[number]) =>
          s.signature
            ? s.signature.transparentImageUrl || s.signature.processedImageUrl || s.signature.imageUrl || s.signature.signatureData || null
            : null;

        for (const s of signatories) {
          const role = canonicalSignatoryRole(s.role, s.label);
          const url = pickUrl(s);
          if (!url) continue;
          // CLASS_TEACHER is intentionally not bound here: it is resolved per
          // class in step 1 from the class's assigned class teacher, so a
          // template binding can never make one teacher sign for classes they
          // do not lead.
          if (role === 'HEAD_TEACHER' && !result.headTeacherSignatureUrl) {
            result.headTeacherSignatureUrl = url;
          } else if (role === 'DEPUTY_HEAD_TEACHER' && !result.deputySignatureUrl) {
            result.deputySignatureUrl = url;
          }
        }
      }

      // 3. Fall back to the school's default DigitalSignature for the head
      // teacher slot. A school that uploaded/selected a default signature but
      // never explicitly bound it to a template position should still get a
      // signature on the document instead of an empty line.
      if (!result.headTeacherSignatureUrl) {
        const defaultSig = await this.prisma.digitalSignature.findFirst({
          where: { schoolId, status: 'ACTIVE', isDefault: true },
          orderBy: { updatedAt: 'desc' },
          select: {
            transparentImageUrl: true,
            processedImageUrl: true,
            imageUrl: true,
            signatureData: true,
          },
        });
        if (defaultSig) {
          result.headTeacherSignatureUrl =
            defaultSig.transparentImageUrl || defaultSig.processedImageUrl || defaultSig.imageUrl || defaultSig.signatureData || null;
        }
      }
    } catch {
      // Fail-safe: keep null URLs; HBS templates fall back to generic signatureUrl
    }

    return result;
  }

  private async getBrowser() {
    const userDataDir = path.join(os.tmpdir(), `puppeteer_${crypto.randomBytes(8).toString('hex')}`);
    return puppeteer.launch({
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      userDataDir,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      headless: true,
      timeout: 120000,
    });
  }

  private async getPage(browser: puppeteer.Browser): Promise<puppeteer.Page> {
    const page = await browser.newPage();
    page.setDefaultTimeout(60000);
    page.setDefaultNavigationTimeout(60000);
    return page;
  }

  private async getGradeFromScore(schoolId: string, score: number, classId?: string) {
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

    // Level 1: Check class-level grading system
    if (classId) {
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
    }

    // Level 2: Check school's default grading system (isDefault = true)
    if (!gradingSystem) {
      gradingSystem = await this.prisma.gradingSystem.findFirst({
        where: { schoolId, isDefault: true },
        include: { gradeScales: true },
      });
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
    }

    // Level 4: Any grading system for the school
    if (!gradingSystem) {
      gradingSystem = await this.prisma.gradingSystem.findFirst({
        where: { schoolId },
        include: { gradeScales: true },
      });
    }

    if (!gradingSystem) {
      throw new Error('No grading system configured');
    }

    const gradeScale = gradingSystem.gradeScales.find(
      (s) => score >= s.minScore && score < s.maxScore + 1,
    );

    if (!gradeScale) {
      throw new Error('Score not covered by grading scale');
    }

    return gradeScale;
  }

  private formatExamTypeLabel(examType?: string) {
    const normalized = normalizeExamType(examType);
    if (normalized === 'MID_TERM') return 'Mid-Term';
    if (normalized === 'END_TERM') return 'End-of-Term';
    return normalized
      .toLowerCase()
      .split('_')
      .map(part => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }

  async getReportCard(schoolId: string, studentId: string, termId: string, examType?: string) {
    const selectedExamType = normalizeExamType(examType);
    const selectedExamTypeLabel = this.formatExamTypeLabel(selectedExamType);
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
    });

    if (!student) {
      throw new NotFoundException('Student not found');
    }
    
    if (student.schoolId !== schoolId) {
      throw new ForbiddenException('Invalid student - student belongs to different school');
    }

    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new ForbiddenException('Invalid term');
    }

    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId,
        academicYearId: term.academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
    });

    if (!enrollment) {
      throw new Error('Student not enrolled in this academic year');
    }

    const classInfo = await this.prisma.class.findUnique({
      where: { id: enrollment.classId },
      include: {
        levelType: true,
        gradingSystem: { include: { gradeScales: true } },
      },
    });

    const classEnrollments = await this.prisma.enrollment.findMany({
      where: {
        classId: enrollment.classId,
        academicYearId: term.academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      select: {
        studentId: true,
      },
    });

    const studentIds = classEnrollments.map((e) => e.studentId);

    const assignmentRows = await this.prisma.studentSubject.findMany({
      where: {
        classId: enrollment.classId,
        schoolId,
        studentId: { in: studentIds },
        isActive: true,
        OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }],
      },
      select: { studentId: true, subjectId: true },
      distinct: ['studentId', 'subjectId'],
    });
    const assignedSubjectIdsByStudent = new Map<string, Set<string>>();
    for (const row of assignmentRows) {
      if (!assignedSubjectIdsByStudent.has(row.studentId)) assignedSubjectIdsByStudent.set(row.studentId, new Set());
      assignedSubjectIdsByStudent.get(row.studentId)!.add(row.subjectId);
    }
    const hasExplicitAssignments = assignmentRows.length > 0;
    const isAssignedSubject = (studentId: string, subjectId: string) =>
      !hasExplicitAssignments || assignedSubjectIdsByStudent.get(studentId)?.has(subjectId) === true;

    let allComputed = await this.prisma.computedResult.findMany({
      where: {
        studentId: { in: studentIds },
        termId,
        schoolId,
        examType: selectedExamType,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
    });
    if (hasExplicitAssignments) {
      allComputed = allComputed.filter((result) => isAssignedSubject(result.studentId, result.subjectId));
    }

    if (allComputed.length === 0 && selectedExamType === 'END_TERM') {
      const legacyResults = await this.prisma.result.findMany({
        where: {
          studentId: { in: studentIds },
          termId,
          schoolId,
          student: { status: 'ACTIVE' },
        },
      });
      allComputed = legacyResults.map(r => ({
        ...r,
        finalPercentage: r.score,
        finalGrade: r.grade,
        finalRemark: r.remark,
        points: null,
      })) as any;
      if (hasExplicitAssignments) {
        allComputed = allComputed.filter((result: any) => isAssignedSubject(result.studentId, result.subjectId));
      }
    }

    const pointsMap: Record<string, number> = {};

    for (const r of allComputed) {
      if (r.isAbsent) continue;
      const grade = r.points != null
        ? { points: r.points }
        : await this.getGradeFromScore(schoolId, r.finalPercentage ?? r.totalRawScore ?? (r as any).score, enrollment.classId);

      if (!pointsMap[r.studentId]) {
        pointsMap[r.studentId] = 0;
      }

      pointsMap[r.studentId] += grade.points;
    }

    const ranking = Object.entries(pointsMap)
      .map(([studentId, totalPoints]) => ({
        studentId,
        totalPoints,
      }))
      .sort((a, b) => a.totalPoints - b.totalPoints);

    const position = ranking.findIndex((r) => r.studentId === studentId) + 1;

    let results = await this.prisma.computedResult.findMany({
      where: {
        studentId,
        termId,
        schoolId,
        examType: selectedExamType,
        status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
        student: { status: 'ACTIVE' },
      },
      include: {
        subject: true,
      },
    });
    if (hasExplicitAssignments) {
      results = results.filter((result) => isAssignedSubject(studentId, result.subjectId));
    }

    if (results.length === 0 && selectedExamType === 'END_TERM') {
      const legacyResults = await this.prisma.result.findMany({
        where: {
          studentId,
          termId,
          schoolId,
          student: { status: 'ACTIVE' },
        },
        include: {
          subject: true,
        },
      });
      results = legacyResults.map(r => ({
        ...r,
        finalPercentage: r.score,
        finalGrade: r.grade,
        finalRemark: r.remark,
        points: null,
      })) as any;
      if (hasExplicitAssignments) {
        results = results.filter((result: any) => isAssignedSubject(studentId, result.subjectId));
      }
    }

    if (results.length === 0) {
      throw new NotFoundException('No results found');
    }

    // Apply composite subject transform: replace component subjects with composites
    const composites = await this.compositeSubjectService.getCompositeResultsForStudent(
      studentId, termId, enrollment.classId, schoolId,
    );
    if (composites.length > 0) {
      const componentIds = new Set<string>();
      for (const comp of composites) {
        for (const c of comp.components) componentIds.add(c.subjectId);
      }
      const filtered = results.filter((r: any) => !componentIds.has(r.subjectId));
      for (const comp of composites) {
        filtered.push({
          subject: { id: comp.composite.id, name: comp.composite.name, code: comp.composite.code },
          finalPercentage: comp.finalPercentage,
          finalGrade: comp.finalGrade,
          finalRemark: comp.finalRemark ?? null,
          points: comp.points ?? null,
          totalRawScore: comp.finalPercentage,
          isComposite: true,
        } as any);
      }
      results = filtered;
    }

    let totalMarks = 0;
    let totalPoints = 0;

    const subjectsWithGrades: {
      subject: string;
      score: number | null;
      grade: string;
      remark: string;
      points: number | null;
      isAbsent?: boolean;
      absentCode?: string | null;
    }[] = [];

    for (const r of results) {
      const isAbsent = r.isAbsent === true;
      const absentCode = String((r.metadata as any)?.absentCode || r.finalRemark?.match(/\(([XA])\)/i)?.[1] || 'X').toUpperCase();
      const gradeScale = isAbsent
        ? { grade: absentCode === 'A' ? 'A' : 'X', remark: 'Absent', points: null }
        : r.finalGrade != null && r.points != null
        ? { grade: r.finalGrade, remark: r.finalRemark ?? '', points: r.points }
        : await this.getGradeFromScore(schoolId, r.finalPercentage ?? r.totalRawScore ?? 0, enrollment.classId);

      if (!isAbsent) {
        totalMarks += r.finalPercentage ?? r.totalRawScore ?? 0;
        totalPoints += gradeScale.points ?? 0;
      }

      subjectsWithGrades.push({
        subject: r.subject.name,
        score: isAbsent ? null : r.finalPercentage ?? r.totalRawScore ?? 0,
        grade: gradeScale.grade,
        remark: gradeScale.remark,
        points: gradeScale.points,
        isAbsent,
        absentCode: isAbsent ? (absentCode === 'A' ? 'A' : 'X') : null,
      });
    }

    const scoredResults = results.filter((r: any) => !r.isAbsent && (r.finalPercentage ?? r.totalRawScore) != null);
    const average = scoredResults.length > 0 ? totalMarks / scoredResults.length : 0;

    const eligibility = checkEczEligibility(
      subjectsWithGrades.filter((s) => !s.isAbsent && s.score != null).map((s) => ({
        name: s.subject,
        score: s.score,
        grade: s.grade,
        points: s.points,
        remark: s.remark,
      })),
      detectEczGradingSystemFromScales(classInfo?.gradingSystem?.gradeScales) ??
        detectEczGradingSystem(classInfo?.levelType?.name ?? classInfo?.name ?? null),
    );

    const bestSixTotal = eligibility.bestSixTotal;

    const eligibleForUniversity = eligibility.universityEligible;

    return {
      student: {
        id: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        admissionNumber: student.admissionNumber,
      },
      term: {
        id: term.id,
        name: term.name,
        academicYear: term.academicYear.name,
      },
      subjects: subjectsWithGrades,
      summary: {
        totalMarks,
        totalPoints,
        average,
        numberOfSubjects: results.length,
        bestSixTotal,
        eligibleForUniversity,
        universityEligible: eligibility.universityEligible,
        certificateEligible: eligibility.certificateAwarded,
        eligibilityStatus: eligibility.status,
        certificateName: eligibility.certificateName,
        gradingSystem: eligibility.gradingSystem,
        maxBestSixPoints: ECZ_MAX_BEST_SIX_POINTS[eligibility.gradingSystem],
        englishPassed: eligibility.englishPassed,
        mathPassed: eligibility.mathPassed,
        sciencePassed: eligibility.sciencePassed,
        scienceSubject: eligibility.scienceSubject
          ? {
              name: eligibility.scienceSubject.name,
              score: eligibility.scienceSubject.score,
              grade: eligibility.scienceSubject.grade,
              points: eligibility.scienceSubject.points,
            }
          : null,
        bestSix: eligibility.bestSix.map((s) => ({
          subject: s.name,
          score: s.score,
          grade: s.grade,
          points: s.points,
          remark: s.remark,
        })),
        eligibilityDetails: eligibility.details,
        positionInClass: position,
        totalStudents: ranking.length,
      },
    };
  }

  async generateReportCardPdf(
    schoolId: string,
    studentId: string,
    termId: string,
  ): Promise<{ buffer: Buffer; url: string | null; publicId: string | null }> {
const report = await this.getReportCard(schoolId, studentId, termId);
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { studentId, academicYear: { terms: { some: { id: termId } } }, status: 'ACTIVE' },
      select: { classId: true },
    });
    const classContext = enrollment
      ? await this.getAuthenticityClassContext(schoolId, enrollment.classId)
      : null;
    const resultSheet = enrollment ? await this.prisma.resultSheet.findFirst({
      where: { schoolId, classId: enrollment.classId, termId },
      orderBy: { updatedAt: 'desc' },
      select: { examType: true },
    }) : null;

    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
    });

    if (!school) {
      throw new Error('School not found');
    }

    const template = await this.prisma.reportTemplate.findFirst({
      where: { schoolId, isDefault: true },
    });

    const reportTemplate = template || await this.prisma.reportTemplate.findFirst({
      where: { schoolId },
    });
    const primaryContext = await this.getPrimaryReportContext(studentId, termId, reportTemplate);

    const templatePath = path.join(
      process.cwd(),
      'src',
      'templates',
      'report-card.hbs',
    );

    let templateHtml = fs.readFileSync(templatePath, 'utf8');

    const commentData = await this.analyticsService.generateStudentComment(
      schoolId,
      studentId,
      termId,
      'ECZ',
      selectedExamType,
    );

    const teacherComment = commentData.teacherComment;
    const headComment = commentData.headComment;

    const signatoryUrls = await this.resolveSignatoryImageUrls(
      schoolId,
      reportTemplate?.id,
      enrollment?.classId,
    );

    const templateData = {
      schoolName: school.name,
      schoolLogo: reportTemplate?.includeLogo !== false ? (school.logoUrl || school.logo) : undefined,

      academicYear: report.term.academicYear,
      termName: report.term.name,
      examType: selectedExamType,
      examTypeLabel: selectedExamTypeLabel,

      student: report.student,

      class: {
        id: enrollment?.classId ?? null,
        name: classContext?.className ?? '',
        classTeacherId: classContext?.classTeacherId ?? null,
        classTeacherName: signatoryUrls.classTeacherName ?? classContext?.classTeacherName ?? null,
      },

      subjects: report.subjects,

      summary: {
        ...report.summary,
        average: report.summary.average.toFixed(2),
        eligibleForUniversity: report.summary.eligibleForUniversity
          ? 'YES'
          : 'NO',
        eligibilityStatus: report.summary.eligibilityStatus
          ?? (report.summary.eligibleForUniversity ? 'UNIVERSITY' : 'NONE'),
        eligibilityDisplay: report.summary.eligibilityDisplay
          ?? (report.summary.eligibilityStatus === 'CERTIFICATE'
            ? `${report.summary.certificateName ?? 'School Certificate'} Only`
            : (report.summary.eligibleForUniversity ? 'Eligible for University' : 'Not Eligible')),
      },

      teacherComment: reportTemplate?.includeComments !== false ? teacherComment : undefined,
      headComment: reportTemplate?.includeComments !== false ? headComment : undefined,

      includeStamp: reportTemplate?.includeStamp || false,
      includeSignature: reportTemplate?.includeSignature || false,
      stampUrl: reportTemplate?.stampUrl,
      signatureUrl: reportTemplate?.signatureUrl,
      classTeacherSignatureUrl: signatoryUrls.classTeacherSignatureUrl,
      headTeacherSignatureUrl: signatoryUrls.headTeacherSignatureUrl,
      deputySignatureUrl: signatoryUrls.deputySignatureUrl,
      directorName: reportTemplate?.directorName || '',
      headerText: reportTemplate?.headerText || '',
      footerText: reportTemplate?.footerText || '',

      primaryColor: reportTemplate?.primaryColor || '#1976d2',
      secondaryColor: reportTemplate?.secondaryColor || '#f5f5f5',

      showRankings: reportTemplate?.includeRankings !== false,
      showBestSix: reportTemplate?.includeBestSix !== false,
      showUniversity: reportTemplate?.includeUniversity !== false,
      showGrading: reportTemplate?.includeGrading !== false,
      showRemarks: reportTemplate?.remarksEnabled !== false,
    };

    const compiledTemplate = handlebars.compile(templateHtml);
    const html = await this.attachAuthenticity(
      schoolId,
      reportTemplate?.id,
      compiledTemplate(templateData),
      classContext,
    );

    const browser = await this.getBrowser();
    const page = await this.getPage(browser);

    await page.setContent(html);

    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
    });

    await browser.close();

    const buffer = Buffer.from(pdf);
    const { url, publicId } = await this.uploadToCloudinary(buffer, `report-card-${studentId}-${termId}`);
    return { buffer, url, publicId };
  }

  async generateClassReportCardsPdf(
    schoolId: string,
    classId: string,
    termId: string,
  ): Promise<{ buffer: Buffer; url: string | null; publicId: string | null }> {
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
    });

    if (!term) {
      throw new Error('Invalid term');
    }

    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
    });

    if (!school) {
      throw new Error('School not found');
    }

    const reportTemplate = await this.prisma.reportTemplate.findFirst({
      where: { schoolId, isDefault: true },
    }) || await this.prisma.reportTemplate.findFirst({
      where: { schoolId },
    });

    const classContext = await this.getAuthenticityClassContext(schoolId, classId);

    const templatePath = path.join(
      process.cwd(),
      'src',
      'templates',
      'report-card.hbs',
    );

    const templateHtml = fs.readFileSync(templatePath, 'utf8');

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        classId,
        academicYearId: term.academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      include: {
        student: true,
      },
    });

    if (enrollments.length === 0) {
      throw new Error('No students found in class');
    }

    const resultSheet = await this.prisma.resultSheet.findFirst({
      where: { schoolId, classId, termId },
      orderBy: { updatedAt: 'desc' },
      select: { examType: true },
    });
    const selectedClassExamType = resultSheet?.examType || 'END_TERM';

    const signatoryUrls = await this.resolveSignatoryImageUrls(
      schoolId,
      reportTemplate?.id,
      classId,
    );

    let allHtml = '';

    for (const e of enrollments) {
      const report = await this.getReportCard(schoolId, e.studentId, termId, selectedClassExamType);

      const commentData = await this.analyticsService.generateStudentComment(
        schoolId,
        e.studentId,
        termId,
        'ECZ',
        selectedClassExamType,
      );

      const teacherComment = commentData.teacherComment;
      const headComment = commentData.headComment;

      const templateData = {
        schoolName: school.name,
        schoolLogo: reportTemplate?.includeLogo !== false ? (school.logoUrl || school.logo) : undefined,

        academicYear: report.term.academicYear,
        termName: report.term.name,
        examType: selectedClassExamType,
        examTypeLabel: this.formatExamTypeLabel(selectedClassExamType),

        student: report.student,

        class: {
          id: classId,
          name: classContext?.className ?? '',
          classTeacherId: classContext?.classTeacherId ?? null,
          classTeacherName: signatoryUrls.classTeacherName ?? classContext?.classTeacherName ?? null,
        },

        subjects: report.subjects,

        summary: {
          ...report.summary,
          average: report.summary.average.toFixed(2),
          eligibleForUniversity: report.summary.eligibleForUniversity
            ? 'YES'
            : 'NO',
          eligibilityStatus: report.summary.eligibilityStatus
            ?? (report.summary.eligibleForUniversity ? 'UNIVERSITY' : 'NONE'),
          eligibilityDisplay: report.summary.eligibilityDisplay
            ?? (report.summary.eligibilityStatus === 'CERTIFICATE'
              ? `${report.summary.certificateName ?? 'School Certificate'} Only`
              : (report.summary.eligibleForUniversity ? 'Eligible for University' : 'Not Eligible')),
        },

        teacherComment: reportTemplate?.includeComments !== false ? teacherComment : undefined,
        headComment: reportTemplate?.includeComments !== false ? headComment : undefined,

        includeStamp: reportTemplate?.includeStamp || false,
        includeSignature: reportTemplate?.includeSignature || false,
        stampUrl: reportTemplate?.stampUrl,
        signatureUrl: reportTemplate?.signatureUrl,
        classTeacherSignatureUrl: signatoryUrls.classTeacherSignatureUrl,
        headTeacherSignatureUrl: signatoryUrls.headTeacherSignatureUrl,
        deputySignatureUrl: signatoryUrls.deputySignatureUrl,
        directorName: reportTemplate?.directorName || '',
        headerText: reportTemplate?.headerText || '',
        footerText: reportTemplate?.footerText || '',

        primaryColor: reportTemplate?.primaryColor || '#1976d2',
        secondaryColor: reportTemplate?.secondaryColor || '#f5f5f5',

        showRankings: reportTemplate?.includeRankings !== false,
        showBestSix: reportTemplate?.includeBestSix !== false,
        showUniversity: reportTemplate?.includeUniversity !== false,
        showGrading: reportTemplate?.includeGrading !== false,
        showRemarks: reportTemplate?.remarksEnabled !== false,
      };

      const compiledTemplate = handlebars.compile(templateHtml);
      const rawHtml = compiledTemplate(templateData);
      const certifiedHtml = await this.attachAuthenticity(
        schoolId,
        reportTemplate?.id,
        rawHtml,
        classContext,
      );
      const studentHtml = `<div style="page-break-after:always">${certifiedHtml}</div>`;

      allHtml += studentHtml;
    }

    const html = `
    <html>
    <body>
    ${allHtml}
    </body>
    </html>
    `;

    const browser = await this.getBrowser();
    const page = await this.getPage(browser);

    await page.setContent(html);

    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
    });

    await browser.close();

    const buffer = Buffer.from(pdf);
    const { url, publicId } = await this.uploadToCloudinary(buffer, `class-report-cards-${classId}-${termId}`);

    if (this.schoolEvents) {
      this.schoolEvents.emitReportCardGenerated(schoolId, { classId, termId });
    }

    this.activityService?.publish({
      type: ActivityEventType.REPORT_CARD_GENERATED,
      category: ActivityCategory.REPORTS,
      severity: ActivitySeverity.SUCCESS,
      schoolId,
      title: 'Report cards generated',
      description: `Report cards generated for class`,
      metadata: { classId, termId },
    });

    return { buffer, url, publicId };
  }

  async generateStudentTranscript(
    schoolId: string,
    studentId: string,
    examType?: string,
  ): Promise<{ buffer: Buffer; url: string | null; publicId: string | null }> {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
    });

    if (!student) {
      throw new NotFoundException('Student not found');
    }
    
    if (student.schoolId !== schoolId) {
      throw new ForbiddenException('Invalid student - student belongs to different school');
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        studentId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      include: {
        academicYear: {
          include: {
            terms: true,
          },
        },
        class: true,
      },
      orderBy: {
        academicYear: {
          startDate: 'asc',
        },
      },
    });

    let transcriptRows = '';
    const allScores: number[] = [];
    let totalPoints = 0;
    let rowCount = 0;
    const gradeDistribution: Record<string, number> = {};

    for (const enrollment of enrollments) {
      const assignmentRows = await this.prisma.studentSubject.findMany({
        where: {
          studentId,
          classId: enrollment.classId,
          schoolId,
          isActive: true,
          OR: [{ academicYearKey: enrollment.academicYearId }, { academicYearId: enrollment.academicYearId }],
        },
        select: { subjectId: true },
        distinct: ['subjectId'],
      });
      const assignedSubjectIds = new Set(assignmentRows.map((row) => row.subjectId));
      const hasExplicitAssignments = assignmentRows.length > 0;
      for (const term of enrollment.academicYear.terms) {
        let results = await this.prisma.computedResult.findMany({
          where: {
            studentId,
            termId: term.id,
            schoolId,
            status: { in: ['COMPUTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] },
            student: { status: 'ACTIVE' },
          },
          include: {
            subject: true,
          },
        });
        if (hasExplicitAssignments) {
          results = results.filter((result) => assignedSubjectIds.has(result.subjectId));
        }

        if (results.length === 0) {
          const legacyResults = await this.prisma.result.findMany({
            where: {
              studentId,
              termId: term.id,
              schoolId,
              student: { status: 'ACTIVE' },
            },
            include: { subject: true },
          });
          results = legacyResults.map(r => ({
            ...r,
            finalPercentage: r.score,
            finalGrade: r.grade,
            finalRemark: r.remark,
          }));
          if (hasExplicitAssignments) {
            results = results.filter((result: any) => assignedSubjectIds.has(result.subjectId));
          }
        }

        // Apply composite subject transform (Grades 10-12): render the composite
        // subject (e.g. Science, English, Mathematics) instead of its components.
        const composites = await this.compositeSubjectService.getCompositeResultsForStudent(
          studentId, term.id, enrollment.classId, schoolId,
        );
        if (composites.length > 0) {
          const componentIds = new Set<string>();
          for (const comp of composites) {
            for (const c of comp.components) componentIds.add(c.subjectId);
          }
          const filtered = results.filter((r: any) => !componentIds.has(r.subjectId));
          for (const comp of composites) {
            filtered.push({
              subject: { id: comp.composite.id, name: comp.composite.name, code: comp.composite.code },
              finalPercentage: comp.finalPercentage,
              finalGrade: comp.finalGrade,
              finalRemark: comp.finalRemark ?? null,
              points: comp.points ?? null,
              isComposite: true,
            } as any);
          }
          results = filtered;
        }

        for (const r of results) {
          if (r.finalPercentage == null && r.totalRawScore == null && (r as any).score == null) continue;
          const finalPercentage = r.finalPercentage ?? r.totalRawScore ?? (r as any).score ?? 0;
          const grade = (r.finalGrade != null && r.points != null)
            ? { grade: r.finalGrade, points: r.points }
            : await this.getGradeFromScore(schoolId, finalPercentage, enrollment.classId);

          allScores.push(finalPercentage);
          totalPoints += grade.points || 0;
          rowCount++;
          gradeDistribution[grade.grade] = (gradeDistribution[grade.grade] || 0) + 1;

          const pctColor = finalPercentage >= 75 ? '#059669' : finalPercentage >= 50 ? '#3b82f6' : finalPercentage >= 40 ? '#d97706' : '#dc2626';
          transcriptRows += `
            <tr>
              <td>${enrollment.academicYear.name}</td>
              <td>${term.name}</td>
              <td style="text-align:left">${enrollment.class.name}</td>
              <td style="text-align:left">${r.subject.name}</td>
              <td class="text-center font-bold" style="color:${pctColor}">${Number(finalPercentage).toFixed(1)}</td>
              <td class="text-center"><span class="grade-badge">${grade.grade}</span></td>
              <td class="text-center font-semibold">${grade.points}</td>
            </tr>
          `;
        }
      }
    }

    if (!transcriptRows) {
      transcriptRows = '<tr><td colspan="7" style="text-align:center;color:#9ca3af">No results found</td></tr>';
    }

    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
    });

    const schoolName = school?.name || 'SCHOOL NAME';
    const overallAvg = allScores.length > 0 ? (allScores.reduce((a, b) => a + b, 0) / allScores.length).toFixed(1) : '0';
    const highest = allScores.length > 0 ? Math.max(...allScores).toFixed(1) : '0';
    const lowest = allScores.length > 0 ? Math.min(...allScores).toFixed(1) : '0';
    const maxGradeCount = Math.max(...Object.values(gradeDistribution), 1);
    const gradeChart = Object.entries(gradeDistribution).map(([grade, count]) => {
      const width = Math.max(4, (count / maxGradeCount) * 100);
      const color = grade.startsWith('A') ? '#059669' : grade.startsWith('B') ? '#2563eb' : grade.startsWith('C') ? '#d97706' : '#dc2626';
      return `<div class="chart-row"><span class="chart-label">${grade}</span><div class="chart-track"><div class="chart-fill" style="width:${width}%;background:${color}"></div></div><strong>${count}</strong></div>`;
    }).join('');

    const latestClassId = enrollments[enrollments.length - 1]?.class?.id ?? null;
    const transcriptTemplate = await this.prisma.reportTemplate.findFirst({
      where: { schoolId, isDefault: true },
    }) || await this.prisma.reportTemplate.findFirst({
      where: { schoolId },
    });
    const signatoryUrls = await this.resolveSignatoryImageUrls(
      schoolId,
      transcriptTemplate?.id,
      latestClassId,
    );
    const transcriptSignatureBlock = `
    <div class="signatures">
      <div class="sig">
        ${signatoryUrls.classTeacherSignatureUrl ? `<img src="${signatoryUrls.classTeacherSignatureUrl}" style="max-height:50px;margin-bottom:4px" alt="Class Teacher signature" />` : ''}
        <div class="sig-line">${signatoryUrls.classTeacherName || 'Class Teacher'}</div>
      </div>
      <div class="sig">
        ${signatoryUrls.headTeacherSignatureUrl ? `<img src="${signatoryUrls.headTeacherSignatureUrl}" style="max-height:50px;margin-bottom:4px" alt="Head Teacher signature" />` : ''}
        <div class="sig-line">${transcriptTemplate?.directorName || 'Head Teacher'}</div>
      </div>
      <div class="sig">
        ${transcriptTemplate?.stampUrl ? `<img src="${transcriptTemplate.stampUrl}" style="max-height:60px;margin-bottom:4px" alt="School stamp" />` : ''}
        <div class="sig-line">School Stamp</div>
      </div>
    </div>`;

    const html = `
    <html>
    <head>
    <style>
      @page { margin: 15mm; size: A4 portrait; }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { font-family: 'Segoe UI', system-ui, -apple-system, Arial, sans-serif; color: #1f2937; background: white; padding: 24px; line-height: 1.4; }
      .report-header { text-align: center; margin-bottom: 24px; padding: 16px 20px; background: linear-gradient(135deg, #5f4b3a 0%, #7a6b5a 100%); border-radius: 8px; color: white; }
      .school-name { font-size: 22px; font-weight: 700; color: white; text-transform: uppercase; letter-spacing: 1px; text-shadow: 0 1px 2px rgba(0,0,0,0.2); }
      .report-title { font-size: 16px; font-weight: 600; color: white; margin-top: 8px; text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.95; }
      .report-meta { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; font-size: 13px; color: #374151; background: #f5f0eb; padding: 10px 16px; border-radius: 6px; border: 1px solid #e8ddd0; }
      .report-meta strong { color: #5f4b3a; }
      .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin: 20px 0; }
      .summary-card { background: #faf7f4; border: 1px solid #e8ddd0; border-radius: 8px; padding: 12px 16px; text-align: center; }
      .summary-value { font-size: 24px; font-weight: 700; color: #5f4b3a; }
      .summary-label { font-size: 11px; color: #6b7280; margin-top: 2px; text-transform: uppercase; letter-spacing: 0.5px; }
      table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 20px; }
      th { background: #5f4b3a; color: white; padding: 8px 10px; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border: 1px solid #7a6b5a; }
      td { padding: 6px 10px; border: 1px solid #e5e7eb; }
      tr:nth-child(even) { background: #faf7f4; }
      .text-center { text-align: center; }
      .font-bold { font-weight: 700; }
      .font-semibold { font-weight: 600; }
       .grade-badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 10px; font-weight: 700; background: #d1fae5; color: #059669; }
       .chart { margin: 20px 0; padding: 14px 16px; background: #faf7f4; border: 1px solid #e8ddd0; border-radius: 8px; }
       .chart-title { color: #5f4b3a; font-size: 13px; font-weight: 700; margin-bottom: 8px; }
       .chart-row { display: flex; align-items: center; gap: 8px; margin: 5px 0; font-size: 11px; }
       .chart-label { width: 32px; font-weight: 700; }
       .chart-track { flex: 1; height: 12px; background: #e5e7eb; border-radius: 4px; overflow: hidden; }
       .chart-fill { height: 100%; border-radius: 4px; }
      .signatures { margin-top: 50px; display: flex; justify-content: space-between; }
      .sig { text-align: center; flex: 1; }
      .sig-line { width: 200px; border-top: 1px solid #1f2937; margin: 40px auto 0; padding-top: 6px; font-size: 11px; color: #6b7280; }
      .footer { text-align: center; margin-top: 20px; padding-top: 12px; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; }
    </style>
    </head>
    <body>
    <div class="report-header">
      <div class="school-name">${schoolName}</div>
      <div class="report-title">Official Academic Transcript</div>
    </div>
    <div class="report-meta">
      <span><strong>Student:</strong> ${student.firstName} ${student.lastName}</span>
      <span><strong>Admission No:</strong> ${student.admissionNumber}</span>
       <span><strong>Exam Type:</strong> ${examType || 'END_TERM'}</span>
      <span><strong>Date:</strong> ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
    </div>
     <div class="summary-grid">
      <div class="summary-card"><div class="summary-value">${enrollments.length}</div><div class="summary-label">Academic Years</div></div>
      <div class="summary-card"><div class="summary-value">${rowCount}</div><div class="summary-label">Subject Entries</div></div>
      <div class="summary-card"><div class="summary-value" style="color:#059669">${overallAvg}%</div><div class="summary-label">Overall Average</div></div>
      <div class="summary-card"><div class="summary-value" style="color:#7c3aed">${highest}%</div><div class="summary-label">Highest Score</div></div>
      <div class="summary-card"><div class="summary-value" style="color:#dc2626">${lowest}%</div><div class="summary-label">Lowest Score</div></div>
       <div class="summary-card"><div class="summary-value" style="color:#2563eb">${totalPoints}</div><div class="summary-label">Total Points</div></div>
     </div>
     ${gradeChart ? `<div class="chart"><div class="chart-title">Grade Distribution</div>${gradeChart}</div>` : ''}
     <table>
      <thead><tr>
        <th>Academic Year</th>
        <th>Term</th>
        <th>Class</th>
        <th>Subject</th>
        <th class="text-center">Score</th>
        <th class="text-center">Grade</th>
        <th class="text-center">Points</th>
      </tr></thead>
      <tbody>
      ${transcriptRows}
      </tbody>
    </table>
    ${transcriptSignatureBlock}
    <div class="footer">Smart Tech SaaS - Results Management System | Confidential</div>
    </body>
    </html>
    `;

    const classContext = latestClassId
      ? await this.getAuthenticityClassContext(schoolId, latestClassId)
      : null;
    const certifiedHtml = await this.attachAuthenticity(
      schoolId,
      transcriptTemplate?.id,
      html,
      classContext,
      {
        includeStamp: transcriptTemplate?.includeStamp,
        includeSignature: transcriptTemplate?.includeSignature,
      },
    );

    const browser = await this.getBrowser();
    const page = await this.getPage(browser);

    await page.setContent(certifiedHtml);

    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
    });

    await browser.close();

    const buffer = Buffer.from(pdf);
    const { url, publicId } = await this.uploadToCloudinary(buffer, `transcript-${studentId}`);
    return { buffer, url, publicId };
  }

  async generateCurriculumReportCardPdf(
    schoolId: string,
    studentId: string,
    termId: string,
    examType?: string,
  ): Promise<{ buffer: Buffer; url: string | null; publicId: string | null }> {
    const engineData = await this.reportCardEngineService.generateReportCardData(
      studentId,
      termId,
      schoolId,
      examType,
    );

    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
    });
    if (!school) throw new Error('School not found');

    const template = await this.prisma.reportTemplate.findFirst({
      where: { schoolId, isDefault: true },
    });
    const reportTemplate = template || await this.prisma.reportTemplate.findFirst({
      where: { schoolId },
    });

    // Select enhanced template (always use enhanced for curriculum reports)
    const primaryContext = await this.getPrimaryReportContext(studentId, termId, reportTemplate);
    const templatePath = path.join(process.cwd(), 'src', 'templates', 'report-card-enhanced.hbs');
    let templateHtml = fs.readFileSync(templatePath, 'utf8');

    const commentData = await this.analyticsService.generateStudentComment(
      schoolId,
      studentId,
      termId,
      'ECZ',
      engineData.examType,
    );

    // Get enhanced data: mid-term comparison, class comparison, charts, grading legend
    const [midTermData, classComparison, classStats, gradingLegend] = await Promise.all([
      this.reportCardEngineService.getMidTermComparison(studentId, termId, schoolId, engineData.examType).catch(() => null),
      this.reportCardEngineService.getClassComparison(studentId, termId, engineData.class?.id, engineData.examType).catch(() => null),
      this.reportCardEngineService.getClassStatistics(termId, engineData.class?.id, schoolId, engineData.examType).catch(() => null),
      this.reportCardEngineService.getGradingLegend(schoolId, engineData.class?.id).catch(() => null),
    ]);
    const effectiveGradingLegend = primaryContext.isGrade7Ecz
      ? await this.getGrade7GradingLegend(schoolId)
      : gradingLegend;

    const now = new Date();
    const generatedAtFormatted = `${now.getDate().toString().padStart(2, '0')}/${(now.getMonth() + 1).toString().padStart(2, '0')}/${now.getFullYear()} ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

    const signatoryUrls = await this.resolveSignatoryImageUrls(
      schoolId,
      reportTemplate?.id,
      engineData.class?.id,
    );

    const templateData = {
      schoolName: school.name,
      schoolLogo: reportTemplate?.includeLogo !== false ? (school.logoUrl || school.logo) : undefined,
      primaryColor: reportTemplate?.primaryColor || '#1976d2',
      secondaryColor: reportTemplate?.secondaryColor || '#f5f5f5',
      academicYear: engineData.academicYear?.name || '',
      termName: engineData.term?.name || '',
      examType: engineData.examType || examType || 'END_TERM',
      examTypeLabel: this.formatExamTypeLabel(engineData.examType || examType),
      student: engineData.student,
      class: {
        ...engineData.class,
        classTeacherName: signatoryUrls.classTeacherName ?? engineData.class?.classTeacherName ?? null,
      },
      subjectBreakdown: engineData.subjectBreakdown || [],
      assessmentSummary: engineData.assessmentSummary,
      bestSubjects: engineData.bestSubjects || [],
      totalPoints: engineData.totalPoints ?? 0,
      bestSix: engineData.bestSix || null,
      bestSixTotal: engineData.bestSixTotal ?? null,
      universityEligible: engineData.universityEligible ?? null,
      certificateAwarded: engineData.certificateAwarded ?? null,
      eligibilityStatus: engineData.eligibilityStatus ?? null,
      eligibility: engineData.eligibility ?? null,
      bestSubjectsAverage: engineData.bestSubjectsAverage != null ? Math.round(engineData.bestSubjectsAverage * 100) / 100 : null,
      division: engineData.division,
      performanceCategory: engineData.performanceCategory,
      attendance: engineData.attendance || { totalDays: 0, presentDays: 0, attendanceRate: 0 },
      termSummary: engineData.termSummary,
      curriculum: engineData.curriculum || { version: null, bestSubjectRule: null },
      teacherComment: reportTemplate?.includeComments !== false ? commentData.teacherComment : undefined,
      headComment: reportTemplate?.includeComments !== false ? commentData.headComment : undefined,
      includeStamp: reportTemplate?.includeStamp || false,
      includeSignature: reportTemplate?.includeSignature || false,
      stampUrl: reportTemplate?.stampUrl,
      signatureUrl: reportTemplate?.signatureUrl,
      classTeacherSignatureUrl: signatoryUrls.classTeacherSignatureUrl,
      headTeacherSignatureUrl: signatoryUrls.headTeacherSignatureUrl,
      deputySignatureUrl: signatoryUrls.deputySignatureUrl,
      directorName: reportTemplate?.directorName || '',
      headerText: reportTemplate?.headerText || '',
      footerText: reportTemplate?.footerText || '',
      showRemarks: reportTemplate?.remarksEnabled !== false,
      reportTitle: this.getProfessionalReportTitle(reportTemplate),
      ...primaryContext,
      generatedAt: engineData.generatedAt,
      generatedAtFormatted,
      // Enhanced data for charts and analysis
      classAverage: classStats?.classAverage ?? null,
      midTermData,
      classComparison,
      gradeDistribution: classStats?.gradeDistribution ?? null,
      histogramData: classStats?.histogramData ?? null,
      gradingLegend: gradingLegend ?? [
        { grade: 'A', range: '80-100', label: 'Distinction', color: '#10b981' },
        { grade: 'B', range: '70-79', label: 'Merit', color: '#3b82f6' },
        { grade: 'C', range: '60-69', label: 'Credit', color: '#f59e0b' },
        { grade: 'D', range: '50-59', label: 'Pass', color: '#f97316' },
        { grade: 'E', range: '40-49', label: 'Marginal Pass', color: '#fb923c' },
        { grade: 'F', range: '0-39', label: 'Fail', color: '#ef4444' },
      ],
    };

const compiledTemplate = handlebars.compile(templateHtml);
    const html = await this.attachAuthenticity(
      schoolId,
      reportTemplate?.id,
      compiledTemplate(templateData),
      this.buildAuthenticityClassContext(engineData),
    );

    const browser = await this.getBrowser();
    const page = await this.getPage(browser);
    await page.setContent(html);
    const pdf = await page.pdf({ format: 'A4', printBackground: true });
    await browser.close();

    const buffer = Buffer.from(pdf);
    const { url, publicId } = await this.uploadToCloudinary(buffer, `curriculum-report-${studentId}-${termId}`);
    return { buffer, url, publicId };
  }

  /**
   * Render the enhanced HBS report card for in-app previews and the report engine.
   * Enhanced templates are document templates, not absolute-positioned builder canvases.
   */
  async generateEnhancedReportCardHtml(
    schoolId: string,
    studentId: string,
    termId: string,
    templateId?: string,
    examType?: string,
  ): Promise<{ html: string; data: any }> {
    const engineData = await this.reportCardEngineService.generateReportCardData(studentId, termId, schoolId, examType);
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new Error('School not found');

    const reportTemplate = (templateId
      ? await this.prisma.reportTemplate.findFirst({ where: { id: templateId, schoolId } })
      : null) || await this.prisma.reportTemplate.findFirst({
        where: { schoolId, isDefault: true },
      }) || await this.prisma.reportTemplate.findFirst({ where: { schoolId } });
    const primaryContext = await this.getPrimaryReportContext(studentId, termId, reportTemplate);
    const templatePath = path.join(process.cwd(), 'src', 'templates', 'report-card-enhanced.hbs');
    const templateHtml = fs.readFileSync(templatePath, 'utf8');
    const commentData = await this.analyticsService.generateStudentComment(
      schoolId,
      studentId,
      termId,
      'ECZ',
      engineData.examType,
    );

    const [midTermData, classComparison, classStats, gradingLegend] = await Promise.all([
      this.reportCardEngineService.getMidTermComparison(studentId, termId, schoolId, engineData.examType).catch(() => null),
      this.reportCardEngineService.getClassComparison(studentId, termId, engineData.class?.id, engineData.examType).catch(() => null),
      this.reportCardEngineService.getClassStatistics(termId, engineData.class?.id, schoolId, engineData.examType).catch(() => null),
      this.reportCardEngineService.getGradingLegend(schoolId, engineData.class?.id).catch(() => null),
    ]);
    const effectiveGradingLegend = primaryContext.isGrade7Ecz
      ? await this.getGrade7GradingLegend(schoolId)
      : gradingLegend;

    const now = new Date();
    const generatedAtFormatted = `${now.getDate().toString().padStart(2, '0')}/${(now.getMonth() + 1).toString().padStart(2, '0')}/${now.getFullYear()} ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    const signatoryUrls = await this.resolveSignatoryImageUrls(
      schoolId,
      reportTemplate?.id,
      engineData.class?.id,
    );
    const templateData = {
      schoolName: school.name,
      schoolLogo: reportTemplate?.includeLogo !== false ? (school.logoUrl || school.logo) : undefined,
      primaryColor: reportTemplate?.primaryColor || '#1976d2',
      secondaryColor: reportTemplate?.secondaryColor || '#f5f5f5',
      academicYear: engineData.academicYear?.name || '',
      termName: engineData.term?.name || '',
      examType: engineData.examType || examType || 'END_TERM',
      examTypeLabel: this.formatExamTypeLabel(engineData.examType || examType),
      student: engineData.student,
      class: {
        ...engineData.class,
        classTeacherName: signatoryUrls.classTeacherName ?? engineData.class?.classTeacherName ?? null,
      },
subjectBreakdown: engineData.subjectBreakdown || [],
      assessmentSummary: engineData.assessmentSummary,
      bestSubjects: engineData.bestSubjects || [],
      totalPoints: engineData.totalPoints ?? 0,
      bestSix: engineData.bestSix || null,
      bestSixTotal: engineData.bestSixTotal ?? null,
      universityEligible: engineData.universityEligible ?? null,
      certificateAwarded: engineData.certificateAwarded ?? null,
      eligibilityStatus: engineData.eligibilityStatus ?? null,
      eligibility: engineData.eligibility ?? null,
      bestSubjectsAverage: engineData.bestSubjectsAverage != null ? Math.round(engineData.bestSubjectsAverage * 100) / 100 : null,
      division: engineData.division,
      performanceCategory: engineData.performanceCategory,
      attendance: engineData.attendance || { totalDays: 0, presentDays: 0, attendanceRate: 0 },
      termSummary: engineData.termSummary,
      curriculum: engineData.curriculum || { version: null, bestSubjectRule: null },
      teacherComment: reportTemplate?.includeComments !== false ? commentData.teacherComment : undefined,
      headComment: reportTemplate?.includeComments !== false ? commentData.headComment : undefined,
      includeStamp: reportTemplate?.includeStamp || false,
      includeSignature: reportTemplate?.includeSignature || false,
      stampUrl: reportTemplate?.stampUrl,
      signatureUrl: reportTemplate?.signatureUrl,
      classTeacherSignatureUrl: signatoryUrls.classTeacherSignatureUrl,
      headTeacherSignatureUrl: signatoryUrls.headTeacherSignatureUrl,
      deputySignatureUrl: signatoryUrls.deputySignatureUrl,
      directorName: reportTemplate?.directorName || '',
      headerText: reportTemplate?.headerText || '',
      footerText: reportTemplate?.footerText || '',
      showRemarks: reportTemplate?.remarksEnabled !== false,
      reportTitle: this.getProfessionalReportTitle(reportTemplate),
      templateVariant: this.getProfessionalReportVariant(reportTemplate),
      isAssessmentVariant: this.getProfessionalReportVariant(reportTemplate).includes('assessment'),
      isSelectionVariant: this.getProfessionalReportVariant(reportTemplate).includes('selection'),
      isAdvancedVariant: ['form-5-report', 'form-6-report'].includes(this.getProfessionalReportVariant(reportTemplate)),
      isExaminationVariant: ['grade-7-ecz', 'grade-7-mock'].includes(this.getProfessionalReportVariant(reportTemplate)),
      isTranscriptVariant: this.getProfessionalReportVariant(reportTemplate).includes('transcript'),
      isForm1Variant: this.getProfessionalReportVariant(reportTemplate).includes('form-1'),
      isForm2Variant: this.getProfessionalReportVariant(reportTemplate).includes('form-2'),
      isGrade10Variant: this.getProfessionalReportVariant(reportTemplate).includes('grade-10'),
      isGrade11Variant: this.getProfessionalReportVariant(reportTemplate).includes('grade-11'),
      isGrade12Variant: this.getProfessionalReportVariant(reportTemplate).includes('grade-12'),
      ...primaryContext,
      generatedAt: engineData.generatedAt,
      generatedAtFormatted,
      classAverage: classStats?.classAverage ?? null,
      midTermData,
      classComparison,
      gradeDistribution: classStats?.gradeDistribution ?? null,
      histogramData: classStats?.histogramData ?? null,
      gradingLegend: effectiveGradingLegend ?? [
        { grade: 'A', range: '80-100', label: 'Distinction', color: '#10b981' },
        { grade: 'B', range: '70-79', label: 'Merit', color: '#3b82f6' },
        { grade: 'C', range: '60-69', label: 'Credit', color: '#f59e0b' },
        { grade: 'D', range: '50-59', label: 'Pass', color: '#f97316' },
        { grade: 'E', range: '40-49', label: 'Marginal Pass', color: '#fb923c' },
        { grade: 'F', range: '0-39', label: 'Fail', color: '#ef4444' },
      ],
    };

    return { html: handlebars.compile(templateHtml)(templateData), data: engineData };
  }

  private getProfessionalReportVariant(template: any): string {
    return String(template?.metadata?.hbsVariant || template?.name || 'secondary-report')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  private async getPrimaryReportContext(studentId: string, termId: string, template: any) {
    const variant = this.getProfessionalReportVariant(template);
    const isPrimarySchool = template?.metadata?.educationLevel === 'primary-school'
      || variant.includes('grade-1-6')
      || variant.includes('grade-7');
    const grade7Result = isPrimarySchool
      ? await this.prisma.grade7Result.findUnique({
        where: { studentId_termId: { studentId, termId } },
      })
      : null;

    return {
      isPrimarySchool,
      isGrade7Ecz: Boolean(grade7Result) || variant.includes('grade-7'),
      grade7Result,
    };
  }

  private async getGrade7GradingLegend(schoolId: string) {
    const gradingSystem = await this.prisma.gradingSystem.findFirst({
      where: { schoolId, name: 'ECZ Grade 7 Grading System' },
      include: { gradeScales: true },
    });
    if (!gradingSystem?.gradeScales?.length) return null;

    const colors: Record<string, string> = {
      One: '#16a34a',
      Two: '#2563eb',
      Three: '#ca8a04',
      Four: '#ea580c',
      Five: '#dc2626',
    };
    return [...gradingSystem.gradeScales]
      .sort((a, b) => (b.minScore ?? 0) - (a.minScore ?? 0))
      .map((scale) => ({
        grade: scale.grade,
        range: `${scale.minScore ?? 0}-${scale.maxScore ?? 100}`,
        label: scale.remark || scale.grade,
        color: colors[scale.grade] || '#6b7280',
      }));
  }

  private getProfessionalReportTitle(template: any): string {
    const variant = this.getProfessionalReportVariant(template);
    if (variant.includes('assessment')) return variant.includes('term') ? 'TERM ASSESSMENT SUMMARY' : 'CONTINUOUS ASSESSMENT REPORT';
    if (variant.includes('selection')) return 'GRADE 7 SELECTION REPORT';
    if (variant.includes('mock')) return 'GRADE 7 MOCK EXAMINATION REPORT';
    if (variant.includes('ecz')) return 'GRADE 7 ECZ EXAMINATION REPORT';
    if (variant.includes('transcript')) return variant.includes('abridged') ? 'ABRIDGED ACADEMIC TRANSCRIPT' : 'OFFICIAL ACADEMIC TRANSCRIPT';
    if (variant.includes('form-5') || variant.includes('form-6')) return 'ADVANCED SECONDARY REPORT CARD';
    if (variant.includes('form-1')) return 'FORM 1 ACADEMIC REPORT CARD';
    if (variant.includes('form-2')) return 'FORM 2 ACADEMIC REPORT CARD';
    if (variant.includes('grade-10')) return 'GRADE 10 ACADEMIC REPORT CARD';
    if (variant.includes('grade-11')) return 'GRADE 11 ACADEMIC REPORT CARD';
    if (variant.includes('grade-12')) return 'GRADE 12 ACADEMIC REPORT CARD';
    if (variant.includes('grade-1-6')) return 'GRADE 1-6 CONTINUOUS ASSESSMENT REPORT';
    return 'STUDENT REPORT CARD';
  }

  async generateClassCurriculumReportCardsPdf(
    schoolId: string,
    classId: string,
    termId: string,
    examType?: string,
  ): Promise<{ buffer: Buffer; url: string | null; publicId: string | null }> {
    const term = await this.prisma.term.findUnique({ where: { id: termId } });
    if (!term) throw new Error('Invalid term');

    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new Error('School not found');

    const enrollments = await this.prisma.enrollment.findMany({
      where: { classId, academicYearId: term.academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
      include: { student: true },
    });

    if (enrollments.length === 0) throw new Error('No students found in class');

    const reportTemplate = await this.prisma.reportTemplate.findFirst({
      where: { schoolId, isDefault: true },
    }) || await this.prisma.reportTemplate.findFirst({ where: { schoolId } });

    const templatePath = path.join(process.cwd(), 'src', 'templates', 'report-card-enhanced.hbs');
    const templateHtml = fs.readFileSync(templatePath, 'utf8');

    // Pre-fetch class-level data shared across all students
    const [classStats, gradingLegend] = await Promise.all([
      this.reportCardEngineService.getClassStatistics(termId, classId, schoolId, examType).catch(() => null),
      this.reportCardEngineService.getGradingLegend(schoolId, classId).catch(() => null),
    ]);
    const classPrimaryContext = await this.getPrimaryReportContext(
      enrollments[0].studentId,
      termId,
      reportTemplate,
    );
    const effectiveClassGradingLegend = classPrimaryContext.isGrade7Ecz
      ? await this.getGrade7GradingLegend(schoolId)
      : gradingLegend;

    const now = new Date();
    const generatedAtFormatted = `${now.getDate().toString().padStart(2, '0')}/${(now.getMonth() + 1).toString().padStart(2, '0')}/${now.getFullYear()} ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

    const signatoryUrls = await this.resolveSignatoryImageUrls(
      schoolId,
      reportTemplate?.id,
      classId,
    );

    let allHtml = '';

    for (const e of enrollments) {
      const engineData = await this.reportCardEngineService.generateReportCardData(
        e.studentId, termId, schoolId, examType,
      );
      const commentData = await this.analyticsService.generateStudentComment(
        schoolId,
        e.studentId,
        termId,
        'ECZ',
        engineData.examType,
      );
      const primaryContext = await this.getPrimaryReportContext(e.studentId, termId, reportTemplate);

      // Per-student enhanced data
      const [midTermData, classComparison] = await Promise.all([
        this.reportCardEngineService.getMidTermComparison(e.studentId, termId, schoolId, engineData.examType).catch(() => null),
        this.reportCardEngineService.getClassComparison(e.studentId, termId, classId, engineData.examType).catch(() => null),
      ]);

      const templateData = {
        schoolName: school.name,
        schoolLogo: reportTemplate?.includeLogo !== false ? (school.logoUrl || school.logo) : undefined,
        primaryColor: reportTemplate?.primaryColor || '#1976d2',
        secondaryColor: reportTemplate?.secondaryColor || '#f5f5f5',
        academicYear: engineData.academicYear?.name || '',
        termName: engineData.term?.name || '',
        examType: engineData.examType || examType || 'END_TERM',
        examTypeLabel: this.formatExamTypeLabel(engineData.examType || examType),
        student: engineData.student,
        class: {
          ...engineData.class,
          classTeacherName: signatoryUrls.classTeacherName ?? engineData.class?.classTeacherName ?? null,
        },
        subjectBreakdown: engineData.subjectBreakdown || [],
        assessmentSummary: engineData.assessmentSummary,
        bestSubjects: engineData.bestSubjects || [],
        totalPoints: engineData.totalPoints ?? 0,
        bestSubjectsAverage: engineData.bestSubjectsAverage != null ? Math.round(engineData.bestSubjectsAverage * 100) / 100 : null,
        division: engineData.division,
        performanceCategory: engineData.performanceCategory,
        attendance: engineData.attendance || { totalDays: 0, presentDays: 0, attendanceRate: 0 },
        termSummary: engineData.termSummary,
        curriculum: engineData.curriculum || { version: null, bestSubjectRule: null },
        teacherComment: reportTemplate?.includeComments !== false ? commentData.teacherComment : undefined,
        headComment: reportTemplate?.includeComments !== false ? commentData.headComment : undefined,
        includeStamp: reportTemplate?.includeStamp || false,
        includeSignature: reportTemplate?.includeSignature || false,
        stampUrl: reportTemplate?.stampUrl,
        signatureUrl: reportTemplate?.signatureUrl,
        classTeacherSignatureUrl: signatoryUrls.classTeacherSignatureUrl,
        headTeacherSignatureUrl: signatoryUrls.headTeacherSignatureUrl,
        deputySignatureUrl: signatoryUrls.deputySignatureUrl,
        directorName: reportTemplate?.directorName || '',
        headerText: reportTemplate?.headerText || '',
        footerText: reportTemplate?.footerText || '',
        showRemarks: reportTemplate?.remarksEnabled !== false,
        reportTitle: this.getProfessionalReportTitle(reportTemplate),
        ...primaryContext,
        generatedAt: engineData.generatedAt,
        generatedAtFormatted,
        // Enhanced data
        classAverage: classStats?.classAverage ?? null,
        midTermData,
        classComparison,
        gradeDistribution: classStats?.gradeDistribution ?? null,
        histogramData: classStats?.histogramData ?? null,
        gradingLegend: effectiveClassGradingLegend ?? [
          { grade: 'A', range: '80-100', label: 'Distinction', color: '#10b981' },
          { grade: 'B', range: '70-79', label: 'Merit', color: '#3b82f6' },
          { grade: 'C', range: '60-69', label: 'Credit', color: '#f59e0b' },
          { grade: 'D', range: '50-59', label: 'Pass', color: '#f97316' },
          { grade: 'E', range: '40-49', label: 'Marginal Pass', color: '#fb923c' },
          { grade: 'F', range: '0-39', label: 'Fail', color: '#ef4444' },
        ],
      };

      const compiledTemplate = handlebars.compile(templateHtml);
      const studentHtml = await this.attachAuthenticity(
        schoolId,
        reportTemplate?.id,
        compiledTemplate(templateData),
        this.buildAuthenticityClassContext(engineData),
      );
      allHtml += `<div style="page-break-after:always">${studentHtml}</div>`;
    }

    const html = `<html><body>${allHtml}</body></html>`;
    const browser = await this.getBrowser();
    const page = await this.getPage(browser);
    await page.setContent(html);
    const pdf = await page.pdf({ format: 'A4', printBackground: true });
    await browser.close();

    const buffer = Buffer.from(pdf);
    const { url, publicId } = await this.uploadToCloudinary(buffer, `class-curriculum-${classId}-${termId}`);
    return { buffer, url, publicId };
  }
}
