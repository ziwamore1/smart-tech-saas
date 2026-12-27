import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterSchoolDto } from './dto/register-school.dto';
import { UnifiedMessagingService } from '../messaging/unified-messaging.service';
import { GradingSystemService } from '../grading-system/grading-system.service';
import * as bcrypt from 'bcrypt';
import { ConfigService } from '@nestjs/config';
import { InstitutionProvisioningService } from '../institution/institution-provisioning.service';
import { NotificationService } from '../notification/notification.service';
import { getCurriculumData } from '../common/curriculum-data';

@Injectable()
export class SchoolService {
  private readonly logger = new Logger(SchoolService.name);

  constructor(
    private prisma: PrismaService,
    private unifiedMessaging: UnifiedMessagingService,
    private configService: ConfigService,
    private gradingSystemService: GradingSystemService,
    private provisioningService: InstitutionProvisioningService,
    private notificationService: NotificationService,
  ) {}

  async registerSchool(dto: RegisterSchoolDto) {
    const institutionTypeCode = dto.institutionType || 'PRIMARY_SCHOOL';
    const institutionType = await this.prisma.institutionType.findUnique({
      where: { code: institutionTypeCode as any },
    });

    if (!institutionType) {
      throw new Error(`Institution type '${institutionTypeCode}' not found. Please run seed script.`);
    }

    const temporaryPassword = this.generateTempPassword();
    const hashedPassword = await bcrypt.hash(temporaryPassword, 10);
    const registrationNumber = await this.allocateSchoolRegistrationNumber();

    return this.prisma.$transaction(async (tx) => {
      const school = await tx.school.create({
        data: {
          name: dto.schoolName,
          email: dto.email,
          phone: dto.phone,
          institutionTypeId: institutionType.id,
          registrationNumber,
        },
      });

      let directorRole = await tx.role.findFirst({
        where: { name: { equals: 'Director', mode: 'insensitive' } },
      });

      if (!directorRole) {
        directorRole = await tx.role.create({ data: { name: 'Director' } });
        this.logger.warn('Director role not found - auto-created during school registration');
      }

      const director = await tx.user.create({
        data: {
          email: dto.email,
          password: hashedPassword,
          firstName: 'School',
          lastName: 'Director',
          schoolId: school.id,
        },
      });

      await tx.userRole.create({
        data: {
          userId: director.id,
          roleId: directorRole.id,
        },
      });

      await this.initializeSchool(school.id, institutionTypeCode);

      await this.provisioningService.provisionInstitution(school.id, institutionTypeCode);

      const frontendUrl = this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000';
      const schoolUrl = `${frontendUrl}/login?school=${school.id}`;

      this.unifiedMessaging
        .sendDirectorWelcome(
          {
            id: director.id,
            email: director.email,
            firstName: director.firstName,
            lastName: director.lastName,
          },
          { username: dto.email, password: temporaryPassword },
          { name: school.name, url: schoolUrl, type: institutionType.code },
        )
        .catch((err) => this.logger.error('Failed to send director welcome message:', err));

      this.notificationService.sendCredentials({
        schoolId: school.id,
        recipientName: 'School Director',
        email: dto.email,
        phone: dto.phone || '',
        username: dto.email,
        password: temporaryPassword,
        role: 'Director',
        schoolName: school.name,
        schoolUrl,
      }).catch((err) => this.logger.error('Failed to send credentials:', err));

      return {
        message: 'School registered successfully',
        schoolId: school.id,
        registrationNumber: school.registrationNumber,
        directorLogin: dto.email,
        temporaryPassword: temporaryPassword,
      };
    });
  }

  private async allocateSchoolRegistrationNumber(): Promise<string> {
    const sequence = await this.prisma.schoolRegistrationSequence.upsert({
      where: { key: 'SCHOOL' },
      create: { key: 'SCHOOL', nextValue: 2 },
      update: { nextValue: { increment: 1 } },
      select: { nextValue: true },
    });
    return `ST-AUTO-${new Date().getFullYear()}-${String(sequence.nextValue - 1).padStart(6, '0')}`;
  }

  private generateTempPassword(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let password = '';
    for (let i = 0; i < 8; i++) {
      password += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return password;
  }

  async initializeSchool(schoolId: string, institutionTypeCode: string = 'PRIMARY_SCHOOL') {
    const academicYear = await this.prisma.academicYear.create({
      data: {
        name: '2026',
        schoolId: schoolId,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        isCurrent: true,
      },
    });

    await this.prisma.term.createMany({
      data: [
        {
          name: 'Term 1',
          academicYearId: academicYear.id,
          startDate: new Date('2026-01-01'),
          endDate: new Date('2026-04-30'),
          isCurrent: true,
        },
        {
          name: 'Term 2',
          academicYearId: academicYear.id,
          startDate: new Date('2026-05-01'),
          endDate: new Date('2026-08-31'),
        },
        {
          name: 'Term 3',
          academicYearId: academicYear.id,
          startDate: new Date('2026-09-01'),
          endDate: new Date('2026-12-31'),
        },
      ],
    });

    await this.prisma.admissionSequence.create({
      data: {
        schoolId,
        academicYearId: academicYear.id,
        year: 2026,
        currentSequence: 0,
      },
    });

    const typeLabel = this.getLabelForInstitutionType(institutionTypeCode);
    const levelType = await this.prisma.levelType.create({
      data: {
        name: typeLabel,
        schoolId: schoolId,
      },
    });

    const classes = this.getClassesForInstitutionType(institutionTypeCode, levelType.id, schoolId);
    await this.prisma.class.createMany({ data: classes });

    await this.gradingSystemService.seedDefaultGradingSystems(schoolId);
    await this.gradingSystemService.seedG7GradingPolicy(schoolId);

    const gradingSystemCode = this.getGradingSystemForInstitutionType(institutionTypeCode);
    const gradingSystemName = this.getGradingSystemNameForCode(gradingSystemCode);

    // Assign the appropriate grading system to all seeded classes
    if (gradingSystemName) {
      const gradingSystem = await this.prisma.gradingSystem.findFirst({
        where: { schoolId, name: gradingSystemName },
      });
      if (gradingSystem) {
        await this.prisma.class.updateMany({
          where: { schoolId },
          data: { gradingSystemId: gradingSystem.id },
        });
      }
    }

    await this.prisma.schoolSetting.create({
      data: {
        schoolId,
        startTime: '07:30',
        periodDuration: 40,
        periodsPerDay: 7,
        daysPerWeek: 5,
        breakAfterPeriod: 3,
        gradingSystem: gradingSystemCode,
      },
    });

    this.logger.log(`School ${schoolId} initialized with ${institutionTypeCode} structure and admission sequence`);
  }

  private getGradingSystemForInstitutionType(typeCode: string): string {
    switch (typeCode) {
      case 'PRIMARY_SCHOOL': return 'PRIMARY_ECZ';
      case 'SECONDARY_SCHOOL': return 'SECONDARY_ECZ';
      case 'ADVANCED_SECONDARY': return 'ADVANCED_A_LEVEL';
      case 'COLLEGE': return 'COLLEGE_GPA';
      case 'UNIVERSITY': return 'UNIVERSITY_CGPA';
      default: return 'SECONDARY_ECZ';
    }
  }

  private getGradingSystemNameForCode(code: string): string | null {
    const codeToName: Record<string, string> = {
      PRIMARY_ECZ: 'Primary Grading System',
      GRADE7_ECZ: 'ECZ Grade 7 Grading System',
      SECONDARY_ECZ: 'ECZ Secondary Grading System',
      ADVANCED_A_LEVEL: 'ECZ Secondary Grading System',
      FORMS_ECZ: 'ECZ Forms Grading System',
      COLLEGE_GPA: 'College GPA Grading System',
      UNIVERSITY_CGPA: 'University CGPA Grading System',
    };
    return codeToName[code] || null;
  }

  private getLabelForInstitutionType(typeCode: string): string {
    switch (typeCode) {
      case 'PRIMARY_SCHOOL': return 'Grade';
      case 'SECONDARY_SCHOOL': return 'Form';
      case 'ADVANCED_SECONDARY': return 'Form';
      case 'COLLEGE': return 'Year';
      case 'UNIVERSITY': return 'Year';
      default: return 'Grade';
    }
  }

  private getClassesForInstitutionType(typeCode: string, levelTypeId: string, schoolId: string): any[] {
    switch (typeCode) {
      case 'PRIMARY_SCHOOL':
        return [
          { name: 'Grade 1', order: 1, levelTypeId, schoolId },
          { name: 'Grade 2', order: 2, levelTypeId, schoolId },
          { name: 'Grade 3', order: 3, levelTypeId, schoolId },
          { name: 'Grade 4', order: 4, levelTypeId, schoolId },
          { name: 'Grade 5', order: 5, levelTypeId, schoolId },
          { name: 'Grade 6', order: 6, levelTypeId, schoolId },
          { name: 'Grade 7', order: 7, levelTypeId, schoolId },
        ];
      case 'SECONDARY_SCHOOL':
        return [
          { name: 'Form 1', order: 1, levelTypeId, schoolId },
          { name: 'Form 2', order: 2, levelTypeId, schoolId },
          { name: 'Form 3', order: 3, levelTypeId, schoolId },
          { name: 'Form 4', order: 4, levelTypeId, schoolId },
          { name: 'Form 5', order: 5, levelTypeId, schoolId },
        ];
      case 'ADVANCED_SECONDARY':
        return [
          { name: 'Lower 6', order: 1, levelTypeId, schoolId },
          { name: 'Upper 6', order: 2, levelTypeId, schoolId },
        ];
      case 'COLLEGE':
        return [
          { name: 'Year 1', order: 1, levelTypeId, schoolId },
          { name: 'Year 2', order: 2, levelTypeId, schoolId },
          { name: 'Year 3', order: 3, levelTypeId, schoolId },
        ];
      case 'UNIVERSITY':
        return [
          { name: 'Year 1', order: 1, levelTypeId, schoolId },
          { name: 'Year 2', order: 2, levelTypeId, schoolId },
          { name: 'Year 3', order: 3, levelTypeId, schoolId },
          { name: 'Year 4', order: 4, levelTypeId, schoolId },
        ];
      default:
        return [
          { name: 'Grade 1', order: 1, levelTypeId, schoolId },
          { name: 'Grade 2', order: 2, levelTypeId, schoolId },
          { name: 'Grade 3', order: 3, levelTypeId, schoolId },
          { name: 'Grade 4', order: 4, levelTypeId, schoolId },
          { name: 'Grade 5', order: 5, levelTypeId, schoolId },
          { name: 'Grade 6', order: 6, levelTypeId, schoolId },
          { name: 'Grade 7', order: 7, levelTypeId, schoolId },
        ];
    }
  }

  async getProfile(schoolId?: string) {
    console.log(`[SchoolService] getProfile called with schoolId: ${schoolId}`);
    if (!schoolId) {
      return null;
    }
    
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        address: true,
        logo: true,
        logoUrl: true,
        showMinistryHeader: true,
        registrationNumber: true,
        website: true,
        motto: true,
        headTeacherName: true,
        deputyName: true,
        primaryColor: true,
        subscriptionStatus: true,
        subscriptionTier: true,
        createdAt: true,
        institutionType: {
          select: { code: true, name: true },
        },
      },
    });
    
    console.log(`[SchoolService] getProfile result:`, JSON.stringify(school));
    return school;
  }

  /**
   * School-specific branding (logo, name). ALWAYS resolved from the JWT-derived
   * schoolId — a school can only ever read its own branding, never another's.
   */
  async getBranding(schoolId?: string) {
    if (!schoolId) return null;
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        motto: true,
        logoUrl: true,
        logo: true,
        address: true,
        phone: true,
        email: true,
        website: true,
        showMinistryHeader: true,
      },
    });
    if (!school) return null;
    return { ...school, logoUrl: school.logoUrl || school.logo || null };
  }

  /**
   * Persist a new school logo. Returns the previous publicId so the caller can
   * clean up the replaced Cloudinary asset. Scoped strictly to schoolId.
   */
  async updateLogo(
    schoolId: string,
    logoUrl: string,
    logoPublicId: string,
  ): Promise<{ previousPublicId: string | null }> {
    if (!schoolId) throw new BadRequestException('School ID is required');
    const current = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { logoPublicId: true },
    });
    await this.prisma.school.update({
      where: { id: schoolId },
      data: { logoUrl, logoPublicId },
    });
    return { previousPublicId: current?.logoPublicId || null };
  }

  async removeLogo(schoolId: string): Promise<{ previousPublicId: string | null }> {
    if (!schoolId) throw new BadRequestException('School ID is required');
    const current = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { logoPublicId: true },
    });
    await this.prisma.school.update({
      where: { id: schoolId },
      data: { logoUrl: null, logoPublicId: null },
    });
    return { previousPublicId: current?.logoPublicId || null };
  }

  async updateProfile(
    schoolId: string,
    data: { name?: string; email?: string; phone?: string; address?: string; institutionType?: string; headTeacherName?: string; deputyName?: string; motto?: string; website?: string; registrationNumber?: string; showMinistryHeader?: boolean },
  ) {
    if (!schoolId) {
      throw new Error('School ID is required');
    }

    const updateData: any = { ...data };
    delete updateData.institutionType;
    if (data.showMinistryHeader !== undefined) {
      updateData.showMinistryHeader = Boolean(data.showMinistryHeader);
    }

    if (data.institutionType) {
      const instType = await this.prisma.institutionType.findUnique({
        where: { code: data.institutionType as any },
      });
      if (!instType) {
        throw new BadRequestException(`Institution type '${data.institutionType}' not found`);
      }
      updateData.institutionTypeId = instType.id;
    }

    return this.prisma.school.update({
      where: { id: schoolId },
      data: updateData,
    });
  }

  async getStats(schoolId: string) {
    if (!schoolId) {
      return {
        totalStudents: 0,
        totalTeachers: 0,
        totalClasses: 0,
        totalSubjects: 0,
        studentsByClass: [],
      };
    }

    const schoolType = await this.prisma.school.findUnique({ where: { id: schoolId }, select: { institutionType: { select: { code: true } } } });
    if (['SECONDARY_SCHOOL', 'ADVANCED_SECONDARY'].includes(schoolType?.institutionType?.code || '')) {
      const subjectCount = await this.prisma.subject.count({ where: { schoolId } });
      const expectedSubjectCount = getCurriculumData(schoolType.institutionType.code)?.subjects.length || 0;
      if (subjectCount < expectedSubjectCount) {
        try {
          await this.provisioningService.ensureCompleteProvisioning(schoolId, schoolType.institutionType.code);
        } catch (error: any) {
          this.logger.error(`Incomplete subject provisioning detected for ${schoolId}: ${error.message}`);
        }
      }
    }

    const academicYear = await this.prisma.academicYear.findFirst({
      where: { schoolId, isCurrent: true },
    });

    const [totalStudents, totalTeachers, totalClasses, totalSubjects, classes] =
      await Promise.all([
        this.prisma.student.count({ where: { schoolId } }),
        this.prisma.teacher.count({ where: { schoolId } }),
        this.prisma.class.count({ where: { schoolId } }),
        this.prisma.subject.count({ where: { schoolId } }),
        this.prisma.class.findMany({
          where: { schoolId },
          orderBy: { order: 'asc' },
        }),
      ]);

    let studentsByClass: { classId: string; className: string; count: number }[] = [];

    if (academicYear) {
      const enrollments = await this.prisma.enrollment.findMany({
        where: {
          schoolId,
          academicYearId: academicYear.id,
          status: 'ACTIVE',
        },
        select: {
          classId: true,
        },
      });

      const countByClass = enrollments.reduce((acc, e) => {
        acc[e.classId] = (acc[e.classId] || 0) + 1;
        return acc;
      }, {} as Record<string, number>);

      studentsByClass = classes.map((c) => ({
        classId: c.id,
        className: c.name,
        count: countByClass[c.id] || 0,
      }));
    }

    return {
      totalStudents,
      totalTeachers,
      totalClasses,
      totalSubjects,
      studentsByClass,
    };
  }

  async getTimeSettings(schoolId: string) {
    console.log('[SchoolService] Getting time settings for school:', schoolId);
    let settings = await this.prisma.schoolSetting.findUnique({
      where: { schoolId },
    });
    console.log('[SchoolService] Time settings from DB:', JSON.stringify(settings));

    if (!settings) {
      console.log('[SchoolService] No settings found, creating defaults');
      settings = await this.prisma.schoolSetting.create({
        data: {
          schoolId,
          startTime: "07:30",
          periodDuration: 40,
          periodsPerDay: 7,
          daysPerWeek: 5,
          breakAfterPeriod: 3,
          breakDuration: 15,
          breaks: [],
          periodDurations: [],
        },
      });
      console.log('[SchoolService] Created defaults:', JSON.stringify(settings));
    }

    return {
      ...settings,
      breaks: typeof settings.breaks === "string" ? JSON.parse(settings.breaks) : (settings.breaks || []),
      periodDurations: typeof settings.periodDurations === "string" ? JSON.parse(settings.periodDurations) : (settings.periodDurations || []),
    };
  }

  async updateTimeSettings(
    schoolId: string,
    data: {
      startTime?: string;
      periodDuration?: number;
      periodsPerDay?: number;
      daysPerWeek?: number;
      breakAfterPeriod?: number;
      breakDuration?: number;
      breaks?: any[];
      periodDurations?: number[];
      gradingSystem?: string;
    }
  ) {
    console.log('[SchoolService] Updating time settings for school:', schoolId, JSON.stringify(data));
    const result = await this.prisma.schoolSetting.upsert({
      where: { schoolId },
      update: {
        ...(data.startTime && { startTime: data.startTime }),
        ...(data.periodDuration && { periodDuration: data.periodDuration }),
        ...(data.periodsPerDay && { periodsPerDay: data.periodsPerDay }),
        ...(data.daysPerWeek && { daysPerWeek: data.daysPerWeek }),
        ...(data.breakAfterPeriod !== undefined && { breakAfterPeriod: data.breakAfterPeriod }),
        ...(data.breakDuration && { breakDuration: data.breakDuration }),
        ...(data.breaks && { breaks: JSON.stringify(data.breaks) as any }),
        ...(data.periodDurations && { periodDurations: JSON.stringify(data.periodDurations) as any }),
        ...(data.gradingSystem && { gradingSystem: data.gradingSystem }),
      },
      create: {
        schoolId,
        startTime: data.startTime ?? "07:30",
        periodDuration: data.periodDuration ?? 40,
        periodsPerDay: data.periodsPerDay ?? 7,
        daysPerWeek: data.daysPerWeek ?? 5,
        breakAfterPeriod: data.breakAfterPeriod ?? 3,
        breakDuration: data.breakDuration ?? 15,
        breaks: data.breaks ? (JSON.stringify(data.breaks) as any) : null,
        periodDurations: data.periodDurations ? (JSON.stringify(data.periodDurations) as any) : null,
        gradingSystem: data.gradingSystem ?? "SECONDARY_ECZ",
      },
    });
    console.log('[SchoolService] Upsert result:', JSON.stringify(result));
    return result;
  }

  async fixClassGradingSystems() {
    const codeToName: Record<string, string> = {
      PRIMARY_ECZ: 'Primary Grading System',
      GRADE7_ECZ: 'ECZ Grade 7 Grading System',
      SECONDARY_ECZ: 'ECZ Secondary Grading System',
      ADVANCED_A_LEVEL: 'ECZ Secondary Grading System',
      FORMS_ECZ: 'ECZ Forms Grading System',
      COLLEGE_GPA: 'College GPA Grading System',
      UNIVERSITY_CGPA: 'University CGPA Grading System',
    };

    const schools = await this.prisma.school.findMany({
      select: { id: true, name: true },
    });

    let totalFixed = 0;
    const results: string[] = [];

    for (const school of schools) {
      const classesWithoutGS = await this.prisma.class.findMany({
        where: { schoolId: school.id, gradingSystemId: null },
        select: { id: true, name: true },
      });

      if (classesWithoutGS.length === 0) continue;

      const schoolSetting = await this.prisma.schoolSetting.findUnique({
        where: { schoolId: school.id },
      });

      const preferredName = schoolSetting?.gradingSystem
        ? codeToName[schoolSetting.gradingSystem]
        : null;

      let gradingSystem: any = null;

      if (preferredName) {
        gradingSystem = await this.prisma.gradingSystem.findFirst({
          where: { schoolId: school.id, name: preferredName },
        });
      }

      if (!gradingSystem) {
        gradingSystem = await this.prisma.gradingSystem.findFirst({
          where: { schoolId: school.id, isDefault: true },
        });
      }

      if (!gradingSystem) {
        gradingSystem = await this.prisma.gradingSystem.findFirst({
          where: { schoolId: school.id },
        });
      }

      if (!gradingSystem) {
        results.push(`${school.name}: SKIP - no grading system found`);
        continue;
      }

      const result = await this.prisma.class.updateMany({
        where: { schoolId: school.id, gradingSystemId: null },
        data: { gradingSystemId: gradingSystem.id },
      });

      results.push(`${school.name}: ${result.count} class(es) → "${gradingSystem.name}"`);
      totalFixed += result.count;
    }

    return { totalFixed, schools: schools.length, details: results };
  }

  async diagnoseGradingForClass(className: string) {
    const classes = await this.prisma.class.findMany({
      where: { name: { contains: className, mode: 'insensitive' } },
      include: {
        gradingSystem: {
          include: { gradeScales: { orderBy: { minScore: 'asc' } } },
        },
        school: { select: { id: true, name: true, institutionType: { select: { code: true } } } },
      },
    });

    const results = [];
    for (const cls of classes) {
      const schoolSetting = await this.prisma.schoolSetting.findUnique({
        where: { schoolId: cls.schoolId },
      });
      results.push({
        className: cls.name,
        schoolName: cls.school.name,
        institutionType: cls.school.institutionType?.code,
        schoolSettingGradingCode: schoolSetting?.gradingSystem,
        assignedGradingSystem: cls.gradingSystem
          ? {
              id: cls.gradingSystem.id,
              name: cls.gradingSystem.name,
              isDefault: cls.gradingSystem.isDefault,
              gradeScales: cls.gradingSystem.gradeScales.map(s => ({
                grade: s.grade,
                min: s.minScore,
                max: s.maxScore,
                remark: s.remark,
                points: s.points,
              })),
            }
          : null,
      });
    }

    return { count: results.length, classes: results };
  }
}
