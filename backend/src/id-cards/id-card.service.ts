import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { IdCardPrintFormat, IdCardTemplateStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { IdCardDesign, idCardDesignSchema } from './id-card.types';
import { STARTER_TEMPLATE_VERSION, STARTER_TEMPLATES, findStarterTemplate } from './starter-templates';
import { computeCardValidity, MINISTRY_HEADER_NAME, MINISTRY_HEADER_SUBTITLE, MINISTRY_LOGO_PATH } from './id-card-data';
import { renderIdCardPdf } from './id-card-renderer';

const ADMIN_ROLES = ['Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Deputy', 'HOD'];

const STUDENT_CARD_INCLUDE = {
  school: true,
  parents: { include: { parent: true }, take: 1 },
  enrollments: { include: { academicYear: true, class: { select: { name: true } } }, orderBy: { academicYear: { startDate: 'desc' as const } }, take: 1 },
} satisfies Prisma.StudentInclude;

type CardStudentRecord = Prisma.StudentGetPayload<{ include: typeof STUDENT_CARD_INCLUDE }>;

const TEMPLATE_LIST_SELECT = {
  id: true,
  name: true,
  description: true,
  orientation: true,
  widthMm: true,
  heightMm: true,
  status: true,
  isDefault: true,
  thumbnailUrl: true,
  designJson: true,
  starterVersion: true,
  updatedAt: true,
  _count: { select: { versions: true, printLogs: true } },
} satisfies Prisma.IdCardTemplateSelect;

@Injectable()
export class IdCardService {
  private readonly provisioning = new Map<string, Promise<number>>();

  constructor(private readonly prisma: PrismaService) {}

  assertAdmin(roles: string[] = []): void {
    if (!roles.some((role) => ADMIN_ROLES.some((admin) => admin.toLowerCase() === role.toLowerCase()))) {
      throw new ForbiddenException('Administrator permission required');
    }
  }

  async list(schoolId: string, userId?: string) {
    let templates = await this.findTemplates(schoolId);
    if (templates.length === 0) {
      await this.addStarterGallery(schoolId, userId, 'fill-empty');
      templates = await this.findTemplates(schoolId);
    } else if (await this.upgradeStarterTemplates(schoolId)) {
      templates = await this.findTemplates(schoolId);
    }
    return templates;
  }

  private hasModernStarterElements(designJson: unknown): boolean {
    const design = designJson as Partial<IdCardDesign> | null;
    if (!design || !Array.isArray(design.front?.elements) || !Array.isArray(design.back?.elements)) return false;
    const bindings = new Set<string>();
    for (const element of [...design.front.elements, ...design.back.elements]) {
      if ('binding' in element && typeof element.binding === 'string') bindings.add(element.binding);
    }
    const frontHasHeadTeacherSignature = design.front.elements.some((element) => element.type === 'image' && element.binding === 'headTeacher.signature');
    const backHasHeadTeacherSignature = design.back.elements.some((element) => element.type === 'image' && element.binding === 'headTeacher.signature');
    return bindings.has('ministry.name') && bindings.has('student.examNumber') && bindings.has('student.validityPeriod') && backHasHeadTeacherSignature && !frontHasHeadTeacherSignature;
  }

  private async upgradeStarterTemplates(schoolId: string): Promise<number> {
    const stale = await this.prisma.idCardTemplate.findMany({
      where: { schoolId, OR: [{ starterVersion: null }, { starterVersion: { lt: STARTER_TEMPLATE_VERSION } }] },
      select: { id: true, name: true, designJson: true, starterVersion: true, _count: { select: { versions: true } } },
    });
    let upgraded = 0;
    for (const template of stale) {
      const starter = findStarterTemplate(template.name);
      if (!starter) continue;
      if (template._count.versions > 1 && this.hasModernStarterElements(template.designJson)) {
        await this.prisma.idCardTemplate.update({ where: { id: template.id }, data: { starterVersion: STARTER_TEMPLATE_VERSION } });
        continue;
      }
      const design = starter.designJson as Prisma.InputJsonValue;
      const templateUpdate = this.prisma.idCardTemplate.update({
        where: { id: template.id },
        data: {
          orientation: starter.orientation,
          widthMm: starter.designJson.card.widthMm,
          heightMm: starter.designJson.card.heightMm,
          designJson: design,
          starterVersion: STARTER_TEMPLATE_VERSION,
        },
      });
      let versionUpdate: Prisma.PrismaPromise<unknown>;
      if (template._count.versions > 1) {
        const latest = await this.prisma.idCardTemplateVersion.findFirst({
          where: { templateId: template.id },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
        versionUpdate = this.prisma.idCardTemplateVersion.create({
          data: {
            templateId: template.id,
            version: (latest?.version || 0) + 1,
            designJson: design,
          },
        });
      } else {
        versionUpdate = this.prisma.idCardTemplateVersion.updateMany({
          where: { templateId: template.id, version: 1 },
          data: { designJson: design },
        });
      }
      await this.prisma.$transaction([templateUpdate, versionUpdate]);
      upgraded += 1;
    }
    return upgraded;
  }

  private findTemplates(schoolId: string) {
    return this.prisma.idCardTemplate.findMany({
      where: { schoolId },
      orderBy: { createdAt: 'asc' },
      select: TEMPLATE_LIST_SELECT,
    });
  }

  async addStarterGallery(schoolId: string, userId?: string, mode: 'missing' | 'fill-empty' = 'missing'): Promise<number> {
    const inFlight = this.provisioning.get(schoolId);
    if (inFlight) {
      await inFlight.catch(() => undefined);
    }
    const task = this.provisionStarterTemplates(schoolId, userId, mode);
    this.provisioning.set(schoolId, task);
    try {
      return await task;
    } finally {
      if (this.provisioning.get(schoolId) === task) {
        this.provisioning.delete(schoolId);
      }
    }
  }

  private async provisionStarterTemplates(schoolId: string, userId: string | undefined, mode: 'missing' | 'fill-empty'): Promise<number> {
    const existing = await this.prisma.idCardTemplate.findMany({
      where: { schoolId },
      select: { name: true, isDefault: true },
    });
    if (mode === 'fill-empty' && existing.length > 0) return 0;

    const existingNames = new Set(existing.map((item) => item.name));
    let hasDefault = existing.some((item) => item.isDefault);
    const validUser = userId
      ? await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
      : null;
    const createdById = validUser?.id ?? null;
    let created = 0;

    for (const starter of STARTER_TEMPLATES) {
      if (existingNames.has(starter.name)) continue;
      const makeDefault = starter.isDefault && !hasDefault;
      const design = starter.designJson as Prisma.InputJsonValue;
      await this.prisma.idCardTemplate.create({
        data: {
          schoolId,
          name: starter.name,
          description: starter.description,
          orientation: starter.orientation,
          widthMm: starter.designJson.card.widthMm,
          heightMm: starter.designJson.card.heightMm,
          status: 'ACTIVE',
          isDefault: makeDefault,
          starterVersion: starter.starterVersion,
          designJson: design,
          createdById,
          versions: { create: { version: 1, designJson: design, createdById } },
        },
      });
      if (makeDefault) hasDefault = true;
      existingNames.add(starter.name);
      created += 1;
    }
    return created;
  }

  async get(id: string, schoolId: string) {
    const item = await this.prisma.idCardTemplate.findFirst({ where: { id, schoolId } });
    if (!item) throw new NotFoundException('ID card template not found');
    return item;
  }

  async create(
    body: { name: string; description?: string; orientation?: 'PORTRAIT' | 'LANDSCAPE'; widthMm?: number; heightMm?: number; designJson?: unknown; thumbnailUrl?: string },
    schoolId: string,
    userId: string,
  ) {
    const design = this.resolveNewDesign(body.designJson);
    return this.prisma.idCardTemplate.create({
      data: {
        name: body.name,
        description: body.description,
        orientation: body.orientation || 'LANDSCAPE',
        widthMm: body.widthMm || design.card.widthMm,
        heightMm: body.heightMm || design.card.heightMm,
        thumbnailUrl: body.thumbnailUrl,
        designJson: design as Prisma.InputJsonValue,
        schoolId,
        createdById: userId,
        versions: { create: { version: 1, designJson: design as Prisma.InputJsonValue, createdById: userId } },
      },
    });
  }

  async update(
    id: string,
    body: { name?: string; description?: string; status?: IdCardTemplateStatus; isDefault?: boolean; designJson?: unknown; thumbnailUrl?: string },
    schoolId: string,
    userId: string,
  ) {
    await this.get(id, schoolId);
    const data: Prisma.IdCardTemplateUpdateInput = {
      name: body.name,
      description: body.description,
      status: body.status,
      isDefault: body.isDefault,
      thumbnailUrl: body.thumbnailUrl,
    };
    if (body.designJson !== undefined) {
      const design = this.validate(body.designJson);
      data.designJson = design as Prisma.InputJsonValue;
      const latest = await this.prisma.idCardTemplateVersion.findFirst({ where: { templateId: id }, orderBy: { version: 'desc' } });
      data.versions = {
        create: {
          version: (latest?.version || 0) + 1,
          designJson: design as Prisma.InputJsonValue,
          createdById: userId,
        },
      };
    }
    return this.prisma.idCardTemplate.update({ where: { id }, data });
  }

  async remove(id: string, schoolId: string) {
    await this.get(id, schoolId);
    return this.prisma.idCardTemplate.delete({ where: { id } });
  }

  async duplicate(id: string, schoolId: string, userId: string) {
    const source = await this.get(id, schoolId);
    return this.create(
      {
        name: `${source.name} Copy`,
        description: source.description || undefined,
        orientation: source.orientation,
        widthMm: source.widthMm,
        heightMm: source.heightMm,
        designJson: source.designJson,
      },
      schoolId,
      userId,
    );
  }

  async preview(templateId: string, studentId: string, schoolId: string) {
    const template = await this.get(templateId, schoolId);
    const student = await this.student(studentId, schoolId);
    const headTeacherSignature = await this.resolveHeadTeacherSignature(schoolId, templateId);
    return { template, student: this.safeStudent(student, schoolId, headTeacherSignature) };
  }

  async previewBulk(templateId: string, studentIds: string[], schoolId: string) {
    const template = await this.get(templateId, schoolId);
    const uniqueStudentIds = [...new Set(studentIds.filter(Boolean))];
    const students = await this.prisma.student.findMany({
      where: { id: { in: uniqueStudentIds }, schoolId },
      include: STUDENT_CARD_INCLUDE,
    });
    if (students.length !== uniqueStudentIds.length) throw new BadRequestException('One or more students are invalid');
    const headTeacherSignature = await this.resolveHeadTeacherSignature(schoolId, templateId);
    return { template, students: students.map((student) => this.safeStudent(student, schoolId, headTeacherSignature)) };
  }

  async generate(templateId: string, studentIds: string[], format: 'PNG' | 'PDF_SINGLE' | 'PDF_BULK', schoolId: string, userId: string, layout: 'front-back' | 'front-only' = 'front-back') {
    const template = await this.get(templateId, schoolId);
    const design = this.validate(template.designJson);
    this.assertPrintableDesign(design, layout);
    const students = await this.prisma.student.findMany({
      where: { id: { in: studentIds }, schoolId },
      include: STUDENT_CARD_INCLUDE,
    });
    if (students.length !== studentIds.length) throw new BadRequestException('One or more students are invalid');
    const notReady = students.filter((student) => student.status !== 'ACTIVE' || Boolean(student.deletedAt) || !student.photoUrl);
    if (notReady.length > 0) {
      const names = notReady.map((student) => `${student.firstName} ${student.lastName}`.trim()).join(', ');
      throw new BadRequestException(`Printing requires active, verified students with passport photos. Not ready: ${names}`);
    }
    await this.prisma.idCardPrintLog.createMany({
      data: students.map((student) => ({ templateId, studentId: student.id, printedById: userId, format: format as IdCardPrintFormat })),
    });

    const headTeacherSignature = await this.resolveHeadTeacherSignature(schoolId, templateId);
    if (!headTeacherSignature) throw new BadRequestException('Printing requires an active authorised Headteacher signature. Add one before printing.');
    const cardData = students.map((student) => this.safeStudent(student, schoolId, headTeacherSignature));
    const pdfBase64 = await renderIdCardPdf({
      design,
      students: cardData,
      layout,
    });
    return {
      template,
      students: cardData,
      format,
      fileName: `${template.name.replace(/\s+/g, '-').toLowerCase()}.pdf`,
      pdfBase64,
    };
  }

  async verify(studentUuid: string) {
    const student = await this.prisma.student.findUnique({ where: { studentUuid }, include: { school: true } });
    if (!student) return { valid: false };
    return {
      valid: student.status === 'ACTIVE' && !student.deletedAt,
      student: {
        photoUrl: student.photoUrl,
        fullName: `${student.firstName} ${student.lastName}`,
        idNumber: student.admissionNumber,
        schoolName: student.school.name,
        status: student.status,
      },
    };
  }

  private async student(id: string, schoolId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id, schoolId },
      include: STUDENT_CARD_INCLUDE,
    });
    if (!student) throw new NotFoundException('Student not found');
    return student;
  }

  private async resolveHeadTeacherSignature(schoolId: string, templateId: string): Promise<string | undefined> {
    const bound = await this.prisma.templateSignatory.findMany({
      where: { templateId },
      include: { signature: { select: { transparentImageUrl: true, processedImageUrl: true, imageUrl: true, signatureData: true } } },
    });
    const head = bound.find((slot) => `${slot.role || ''} ${slot.label || ''}`.toLowerCase().replace(/[_-]/g, ' ').includes('head teacher'));
    const boundUrl = head?.signature
      ? head.signature.transparentImageUrl || head.signature.processedImageUrl || head.signature.imageUrl || head.signature.signatureData
      : undefined;
    if (boundUrl) return boundUrl;

    const fallback = await this.prisma.digitalSignature.findFirst({
      where: { schoolId, status: 'ACTIVE', isDefault: true },
      orderBy: { updatedAt: 'desc' },
      select: { transparentImageUrl: true, processedImageUrl: true, imageUrl: true, signatureData: true },
    });
    return fallback?.transparentImageUrl || fallback?.processedImageUrl || fallback?.imageUrl || fallback?.signatureData || undefined;
  }

  private assertPrintableDesign(design: IdCardDesign, layout: 'front-back' | 'front-only'): void {
    if (layout !== 'front-back') throw new BadRequestException('Professional ID-card printing requires both front and reverse sides.');
    const front = design.front.elements;
    const back = design.back.elements;
    const hasVisibleBinding = (elements: IdCardDesign['front']['elements'], type: string, binding: string) => elements.some((element) => element.visible && element.type === type && 'binding' in element && element.binding === binding);
    const hasQr = [...front, ...back].some((element) => element.visible && element.type === 'qr' && element.binding === 'student.verificationUrl');
    if (design.card.settings?.showStudentPhoto === false || !hasVisibleBinding(front, 'image', 'student.photo')) {
      throw new BadRequestException('The selected design must include a visible student passport photo on the front.');
    }
    if (design.card.settings?.showQrCode === false || !hasQr) {
      throw new BadRequestException('The selected design must include a visible student verification QR code.');
    }
    if (!hasVisibleBinding(back, 'image', 'headTeacher.signature')) {
      throw new BadRequestException('The selected design must include an authorised signature on the reverse.');
    }
  }

  private safeStudent(student: CardStudentRecord, schoolId: string, headTeacherSignature?: string) {
    const guardian = student.parents?.[0]?.parent;
    const guardianName = guardian ? `${guardian.firstName} ${guardian.lastName}`.trim() : undefined;
    const className = student.enrollments?.[0]?.class?.name || student.className || student.grade || undefined;
    const academicYear = student.enrollments?.[0]?.academicYear?.name;
    const academicStart = student.enrollments?.[0]?.academicYear?.startDate;
    const dateOfBirth = student.dateOfBirth
      ? student.dateOfBirth.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
      : undefined;
    const verificationUrl = `${process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || 'http://localhost:3000'}/verify/student/${student.studentUuid}`;
    const validity = computeCardValidity({
      className: student.className,
      grade: student.grade,
      academicYearName: academicYear,
      startDate: academicStart,
    });
    const schoolLogo = student.school.logoUrl || student.school.logo || undefined;
    const examNumber = student.examNumber || undefined;
    const school = {
      name: student.school.name,
      logo: schoolLogo,
      address: student.school.address || undefined,
      phone: student.school.phone || undefined,
      email: student.school.email || undefined,
      website: student.school.website || undefined,
      motto: student.school.motto || undefined,
      showMinistryHeader: student.school.showMinistryHeader,
    };
    const ministry = {
      enabled: Boolean(student.school.showMinistryHeader),
      name: MINISTRY_HEADER_NAME,
      subtitle: MINISTRY_HEADER_SUBTITLE,
      logo: MINISTRY_LOGO_PATH,
    };
    const cardStudent = {
      fullName: `${student.firstName} ${student.lastName}`,
      idNumber: student.admissionNumber,
      examNumber,
      photo: student.photoUrl || undefined,
      course: className,
      className,
      academicYear,
      dateOfBirth,
      emergencyContact: guardian?.phone || undefined,
      verificationUrl,
      validFrom: validity.validFrom,
      validUntil: validity.validUntil,
      validityPeriod: validity.validityPeriod,
    };
    return {
      id: student.id,
      fullName: cardStudent.fullName,
      idNumber: student.admissionNumber,
      examNumber,
      photoUrl: student.photoUrl,
      className,
      schoolName: student.school.name,
      verificationUrl,
      schoolId,
      course: className,
      academicYear,
      dateOfBirth,
      emergencyContact: guardian?.phone || undefined,
      validFrom: validity.validFrom,
      validUntil: validity.validUntil,
      validityPeriod: validity.validityPeriod,
      school,
      ministry,
      headTeacher: { signature: headTeacherSignature },
      student: cardStudent,
      guardian: guardian ? { name: guardianName, phone: guardian.phone || undefined } : undefined,
    };
  }

  private resolveNewDesign(value: unknown): IdCardDesign {
    if (value === undefined || value === null) return STARTER_TEMPLATES[0].designJson;
    const parsed = idCardDesignSchema.safeParse(value);
    if (parsed.success && parsed.data.front.elements.length === 0 && parsed.data.back.elements.length === 0) {
      return STARTER_TEMPLATES[0].designJson;
    }
    return this.validate(value);
  }

  private validate(value: unknown): IdCardDesign {
    const parsed = idCardDesignSchema.safeParse(value);
    if (!parsed.success) throw new BadRequestException(`Invalid ID card design: ${parsed.error.issues[0]?.message || 'invalid design'}`);
    return parsed.data as IdCardDesign;
  }
}
