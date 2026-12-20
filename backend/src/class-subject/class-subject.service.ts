import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ClassSubjectService {
  constructor(private prisma: PrismaService) {}

  private async assertAcademicYearInSchool(academicYearId: string | null | undefined, schoolId: string) {
    if (!academicYearId) return null;
    const year = await this.prisma.academicYear.findUnique({ where: { id: academicYearId } });
    if (!year || year.schoolId !== schoolId) throw new NotFoundException('Academic year not found');
    return year.id;
  }

  async addSubjectToClass(
    classId: string,
    subjectId: string,
    schoolId: string,
    config: { isCore?: boolean; isActive?: boolean; sortOrder?: number; academicYearId?: string | null } = {},
  ) {
    const classEntity = await this.prisma.class.findUnique({ where: { id: classId } });
    if (!classEntity) throw new NotFoundException('Class not found');
    if (classEntity.schoolId !== schoolId) throw new NotFoundException('Class not found');

    const subject = await this.prisma.subject.findUnique({ where: { id: subjectId } });
    if (!subject) throw new NotFoundException('Subject not found');
    if (subject.schoolId !== schoolId) throw new NotFoundException('Subject not found');
    const academicYearId = await this.assertAcademicYearInSchool(config.academicYearId, schoolId);

    const existing = await this.prisma.classSubject.findFirst({
      where: { classId, subjectId },
    });
    if (existing) throw new ConflictException('Subject already assigned to this class');

    return this.prisma.classSubject.create({
      data: {
        classId,
        subjectId,
        schoolId,
        isCore: config.isCore !== false,
        isActive: config.isActive !== false,
        sortOrder: Number.isFinite(config.sortOrder) ? Number(config.sortOrder) : 0,
        academicYearId,
      },
      include: { subject: true, class: true },
    });
  }

  async removeSubjectFromClass(classId: string, subjectId: string, schoolId: string) {
    const classSubject = await this.prisma.classSubject.findFirst({
      where: { classId, subjectId, schoolId },
    });
    if (!classSubject) throw new NotFoundException('Subject not assigned to this class');

    return this.prisma.classSubject.delete({ where: { id: classSubject.id } });
  }

  async updateSubjectType(classId: string, subjectId: string, isCore: boolean, schoolId: string) {
    const classSubject = await this.prisma.classSubject.findFirst({
      where: { classId, subjectId, schoolId },
    });
    if (!classSubject) throw new NotFoundException('Subject not assigned to class');
    return this.prisma.classSubject.update({
      where: { id: classSubject.id },
      data: { isCore },
      include: { subject: true },
    });
  }

  async updateSubjectTypeById(id: string, isCore: boolean, schoolId: string) {
    const classSubject = await this.prisma.classSubject.findFirst({
      where: { id, schoolId },
    });
    if (!classSubject) throw new NotFoundException('Subject not assigned to class');
    return this.prisma.classSubject.update({
      where: { id: classSubject.id },
      data: { isCore },
      include: { subject: true },
    });
  }

  async updateClassSubjectConfig(
    id: string,
    schoolId: string,
    config: { isCore?: boolean; isActive?: boolean; sortOrder?: number; academicYearId?: string | null },
  ) {
    const classSubject = await this.prisma.classSubject.findFirst({
      where: { id, schoolId },
    });
    if (!classSubject) throw new NotFoundException('Subject not assigned to class');
    const academicYearId =
      config.academicYearId !== undefined
        ? await this.assertAcademicYearInSchool(config.academicYearId, schoolId)
        : undefined;
    return this.prisma.classSubject.update({
      where: { id: classSubject.id },
      data: {
        ...(config.isCore !== undefined ? { isCore: config.isCore === true } : {}),
        ...(config.isActive !== undefined ? { isActive: config.isActive !== false } : {}),
        ...(config.sortOrder !== undefined && Number.isFinite(Number(config.sortOrder))
          ? { sortOrder: Number(config.sortOrder) }
          : {}),
        ...(config.academicYearId !== undefined ? { academicYearId } : {}),
      },
      include: { subject: true, class: true },
    });
  }

  async getSubjectsByClass(classId: string, schoolId: string, termId?: string) {
    const classEntity = await this.prisma.class.findUnique({ where: { id: classId } });
    if (!classEntity) throw new NotFoundException('Class not found');
    if (classEntity.schoolId !== schoolId) throw new NotFoundException('Class not found');

    const where: any = { classId, isActive: true };
    if (termId) {
      where.subject = {
        assessmentConfigs: {
          some: { classId, termId },
        },
      };
    }

    return this.prisma.classSubject.findMany({
      where,
      include: { subject: true },
      orderBy: [{ sortOrder: 'asc' }, { subject: { name: 'asc' } }],
    });
  }

  async getClassesBySubject(subjectId: string, schoolId: string) {
    const subject = await this.prisma.subject.findUnique({ where: { id: subjectId } });
    if (!subject) throw new NotFoundException('Subject not found');
    if (subject.schoolId !== schoolId) throw new NotFoundException('Subject not found');

    return this.prisma.classSubject.findMany({
      where: { subjectId },
      include: { class: true },
      orderBy: { class: { order: 'asc' } },
    });
  }

  async getAllClassSubjects(schoolId: string) {
    return this.prisma.classSubject.findMany({
      where: { schoolId },
      include: {
        class: true,
        subject: true,
      },
      orderBy: [
        { class: { order: 'asc' } },
        { subject: { name: 'asc' } },
      ],
    });
  }
}
