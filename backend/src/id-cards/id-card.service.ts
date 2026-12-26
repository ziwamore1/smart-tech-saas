import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { IdCardPrintFormat, IdCardTemplateStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { IdCardDesign, idCardDesignSchema } from './id-card.types';
import { STARTER_TEMPLATES } from './starter-templates';
import { PDFDocument, rgb } from 'pdf-lib';
import QRCode from 'qrcode';

const ADMIN_ROLES = ['Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Deputy', 'HOD'];

const STUDENT_CARD_INCLUDE = {
  school: true,
  parents: { include: { parent: true }, take: 1 },
  enrollments: { include: { academicYear: true }, orderBy: { academicYear: { startDate: 'desc' as const } }, take: 1 },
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
    }
    return templates;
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
    body: { name: string; description?: string; orientation?: 'PORTRAIT' | 'LANDSCAPE'; widthMm?: number; heightMm?: number; designJson: unknown; thumbnailUrl?: string },
    schoolId: string,
    userId: string,
  ) {
    const design = this.validate(body.designJson);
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
    return { template, student: this.safeStudent(student, schoolId) };
  }

  async generate(templateId: string, studentIds: string[], format: 'PNG' | 'PDF_SINGLE' | 'PDF_BULK', schoolId: string, userId: string) {
    const template = await this.get(templateId, schoolId);
    const students = await this.prisma.student.findMany({
      where: { id: { in: studentIds }, schoolId },
      include: STUDENT_CARD_INCLUDE,
    });
    if (students.length !== studentIds.length) throw new BadRequestException('One or more students are invalid');
    await this.prisma.idCardPrintLog.createMany({
      data: students.map((student) => ({ templateId, studentId: student.id, printedById: userId, format: format as IdCardPrintFormat })),
    });

    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595, 842]);
    const backPage = pdf.addPage([595, 842]);
    const cardWidth = 242;
    const cardHeight = 153;
    for (const [index, student] of students.entries()) {
      const x = 55 + (index % 2) * 270;
      const y = 635 - Math.floor(index / 2) * 190;
      page.drawRectangle({ x, y, width: cardWidth, height: cardHeight, borderColor: rgb(0.08, 0.22, 0.37), borderWidth: 1, color: rgb(0.98, 0.99, 1) });
      page.drawText(student.school.name, { x: x + 12, y: y + cardHeight - 25, size: 9, color: rgb(0.08, 0.22, 0.37), maxWidth: cardWidth - 24 });
      page.drawText(`${student.firstName} ${student.lastName}`, { x: x + 70, y: y + 92, size: 12, color: rgb(0.05, 0.1, 0.16), maxWidth: 155 });
      page.drawText(`ID  ${student.admissionNumber}`, { x: x + 70, y: y + 73, size: 9, color: rgb(0.24, 0.32, 0.42) });
      page.drawText(student.className || 'Student', { x: x + 70, y: y + 57, size: 9, color: rgb(0.24, 0.32, 0.42) });
      backPage.drawRectangle({ x, y, width: cardWidth, height: cardHeight, borderColor: rgb(0.08, 0.22, 0.37), borderWidth: 1, color: rgb(1, 1, 1) });
      backPage.drawText('EMERGENCY CONTACT', { x: x + 14, y: y + cardHeight - 28, size: 9, color: rgb(0.08, 0.22, 0.37) });
      backPage.drawText('Present this card when assistance is required.', { x: x + 14, y: y + cardHeight - 48, size: 8, color: rgb(0.24, 0.32, 0.42) });
      const verificationUrl = `${process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || 'http://localhost:3000'}/verify/student/${student.studentUuid}`;
      const qrDataUrl = await QRCode.toDataURL(verificationUrl, { margin: 0, width: 120 });
      const qrImage = await pdf.embedPng(Buffer.from(qrDataUrl.split(',')[1], 'base64'));
      page.drawImage(qrImage, { x: x + cardWidth - 48, y: y + 10, width: 36, height: 36 });
      backPage.drawImage(qrImage, { x: x + cardWidth - 48, y: y + 10, width: 36, height: 36 });
    }
    return {
      template,
      students: students.map((student) => this.safeStudent(student, schoolId)),
      format,
      fileName: `${template.name.replace(/\s+/g, '-').toLowerCase()}.pdf`,
      pdfBase64: Buffer.from(await pdf.save()).toString('base64'),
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

  private safeStudent(student: CardStudentRecord, schoolId: string) {
    const guardian = student.parents?.[0]?.parent;
    const guardianName = guardian ? `${guardian.firstName} ${guardian.lastName}`.trim() : undefined;
    const className = student.className || student.grade || undefined;
    const academicYear = student.enrollments?.[0]?.academicYear?.name;
    const dateOfBirth = student.dateOfBirth
      ? student.dateOfBirth.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
      : undefined;
    return {
      id: student.id,
      fullName: `${student.firstName} ${student.lastName}`,
      idNumber: student.admissionNumber,
      photoUrl: student.photoUrl,
      className,
      schoolName: student.school.name,
      verificationUrl: `${process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || 'http://localhost:3000'}/verify/student/${student.studentUuid}`,
      schoolId,
      course: className,
      academicYear,
      dateOfBirth,
      emergencyContact: guardian?.phone || undefined,
      guardian: guardian ? { name: guardianName, phone: guardian.phone || undefined } : undefined,
      school: {
        name: student.school.name,
        logo: student.school.logo || undefined,
        address: student.school.address || undefined,
        phone: student.school.phone || undefined,
        email: student.school.email || undefined,
        website: student.school.website || undefined,
        motto: student.school.motto || undefined,
      },
    };
  }

  private validate(value: unknown): IdCardDesign {
    const parsed = idCardDesignSchema.safeParse(value);
    if (!parsed.success) throw new BadRequestException(`Invalid ID card design: ${parsed.error.issues[0]?.message || 'invalid design'}`);
    return parsed.data;
  }
}
