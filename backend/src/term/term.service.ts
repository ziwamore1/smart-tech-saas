// src/term/term.service.ts
import { BadRequestException, Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class TermService {
  constructor(private prisma: PrismaService) {}

  async create(data: any, schoolId: string) {
    const academicYear = await this.prisma.academicYear.findUnique({
      where: { id: data.academicYearId },
    });

    if (!academicYear || academicYear.schoolId !== schoolId) {
      throw new BadRequestException('Invalid academic year');
    }

    const startDate = new Date(data.startDate);
    const endDate = new Date(data.endDate);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('Invalid term dates');
    }
    if (endDate < startDate) {
      throw new BadRequestException('Term end date must be after start date');
    }

    const name = String(data.name || '').trim();
    if (!name) {
      throw new BadRequestException('Term name is required');
    }

    const existingTerm = await this.prisma.term.findFirst({
      where: {
        academicYearId: data.academicYearId,
        name: { equals: name, mode: 'insensitive' },
      },
    });
    if (existingTerm) {
      throw new BadRequestException('A term with this name already exists for the academic year');
    }

    return this.prisma.term.create({
      data: {
        name,
        startDate,
        endDate,
        academicYearId: data.academicYearId,
      },
    });
  }

  async getCurrent(schoolId: string) {
    if (!schoolId) {
      return null;
    }

    const term = await this.prisma.term.findFirst({
      where: {
        isCurrent: true,
        academicYear: { schoolId },
      },
      include: { academicYear: true },
      orderBy: { startDate: 'desc' },
    });
    return term;
  }

  async findAll(academicYearId: string, schoolId: string) {
    return this.prisma.term.findMany({
      where: { academicYearId, academicYear: { schoolId } },
      orderBy: { startDate: 'asc' },
    });
  }

  async findAllBySchool(schoolId: string) {
    if (!schoolId) return [];
    return this.prisma.term.findMany({
      where: {
        academicYear: { schoolId },
      },
      include: { academicYear: true },
      orderBy: { startDate: 'desc' },
    });
  }

  async findOne(id: string, schoolId: string) {
    const term = await this.prisma.term.findUnique({ where: { id }, include: { academicYear: true } });
    if (!term || term.academicYear.schoolId !== schoolId) throw new NotFoundException('Term not found');
    return term;
  }

  async update(id: string, data: any, schoolId: string) {
    const existing = await this.findOne(id, schoolId);
    const academicYearId = data.academicYearId || existing.academicYearId;

    if (academicYearId !== existing.academicYearId) {
      const academicYear = await this.prisma.academicYear.findUnique({ where: { id: academicYearId } });
      if (!academicYear || academicYear.schoolId !== schoolId) {
        throw new BadRequestException('Invalid academic year');
      }
    }

    const name = data.name !== undefined ? String(data.name || '').trim() : existing.name;
    if (!name) {
      throw new BadRequestException('Term name is required');
    }

    const startDate = data.startDate ? new Date(data.startDate) : existing.startDate;
    const endDate = data.endDate ? new Date(data.endDate) : existing.endDate;
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('Invalid term dates');
    }
    if (endDate < startDate) {
      throw new BadRequestException('Term end date must be after start date');
    }

    const duplicate = await this.prisma.term.findFirst({
      where: {
        academicYearId,
        name: { equals: name, mode: 'insensitive' },
        NOT: { id },
      },
    });
    if (duplicate) {
      throw new BadRequestException('A term with this name already exists for the academic year');
    }

    return this.prisma.term.update({
      where: { id },
      data: {
        name,
        startDate,
        endDate,
        academicYearId,
      },
      include: { academicYear: true },
    });
  }

  async delete(id: string, schoolId: string) {
    await this.findOne(id, schoolId);
    return this.prisma.term.delete({ where: { id } });
  }

  async setCurrent(id: string, schoolId: string) {
    const term = await this.prisma.term.findUnique({
      where: { id },
      include: { academicYear: true },
    });

    if (!term) {
      throw new NotFoundException('Term not found');
    }

    if (term.academicYear.schoolId !== schoolId)
      throw new ForbiddenException('Access denied');

    return this.prisma.$transaction(async tx => {
      await tx.term.updateMany({
        where: { academicYear: { schoolId } },
        data: { isCurrent: false },
      });

      return tx.term.update({
        where: { id },
        data: { isCurrent: true },
        include: { academicYear: true },
      });
    });
  }

  async finalizeResults(schoolId: string, termId: string) {
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new ForbiddenException('Invalid term');
    }

    if (term.resultsFinalized) {
      throw new ForbiddenException('Results already finalized');
    }

    return this.prisma.term.update({
      where: { id: termId },
      data: {
        resultsFinalized: true,
      },
    });
  }

  async unfinalizeResults(schoolId: string, termId: string) {
    const term = await this.prisma.term.findUnique({
      where: { id: termId },
      include: { academicYear: true },
    });

    if (!term || term.academicYear.schoolId !== schoolId) {
      throw new ForbiddenException('Invalid term');
    }

    return this.prisma.term.update({
      where: { id: termId },
      data: {
        resultsFinalized: false,
      },
    });
  }
}
