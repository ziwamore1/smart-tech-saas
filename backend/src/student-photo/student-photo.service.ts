import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CloudinaryService, FOLDERS } from '../cloudinary/cloudinary.service';
import ExcelJS from 'exceljs';
import unzipper from 'unzipper';
import sharp from 'sharp';
import * as path from 'path';
import * as fs from 'fs';

@Injectable()
export class StudentPhotoService {
  private readonly logger = new Logger(StudentPhotoService.name);

  constructor(
    private prisma: PrismaService,
    private cloudinary: CloudinaryService,
  ) {}

  private normalizeFileKey(value: string): string {
    return value
      .trim()
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[^a-z0-9]/g, '');
  }

  private async assertBulkClassAccess(
    classId: string,
    user: {
      id: string;
      schoolId: string;
      roles?: string[];
      isSuperAdmin?: boolean;
    },
  ) {
    const roleNames = (user.roles || []).map((role) =>
      role.toUpperCase().replace(/[^A-Z0-9]/g, ''),
    );
    const administrator =
      user.isSuperAdmin ||
      roleNames.some((role) =>
        [
          'DIRECTOR',
          'DEPUTYDIRECTOR',
          'HEADTEACHER',
          'DEPUTYHEAD',
          'HOD',
        ].includes(role),
      );
    if (administrator) return;
    const [directClass, assignment] = await Promise.all([
      this.prisma.class.findFirst({
        where: {
          id: classId,
          schoolId: user.schoolId,
          classTeacherId: user.id,
        },
        select: { id: true },
      }),
      this.prisma.classTeacherAssignment.findFirst({
        where: {
          classId,
          schoolId: user.schoolId,
          teacherId: user.id,
          isActive: true,
        },
        select: { id: true },
      }),
    ]);
    if (!directClass && !assignment)
      throw new ForbiddenException(
        'You can only upload photos for an assigned class',
      );
  }

  private async classRoster(classId: string, schoolId: string) {
    const classRecord = await this.prisma.class.findFirst({
      where: { id: classId, schoolId },
      select: { id: true, name: true },
    });
    if (!classRecord) throw new NotFoundException('Class not found');
    const students = await this.prisma.student.findMany({
      where: {
        schoolId,
        deletedAt: null,
        status: 'ACTIVE',
        enrollments: { some: { classId, status: 'ACTIVE' } },
      },
      select: {
        id: true,
        admissionNumber: true,
        firstName: true,
        lastName: true,
        photoUrl: true,
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    return { classRecord, students };
  }

  async createPhotoRoster(
    classId: string,
    user: {
      id: string;
      schoolId: string;
      roles?: string[];
      isSuperAdmin?: boolean;
    },
  ) {
    await this.assertBulkClassAccess(classId, user);
    const { classRecord, students } = await this.classRoster(
      classId,
      user.schoolId,
    );
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Smart Tech SaaS';
    const sheet = workbook.addWorksheet('Student Photos');
    sheet.mergeCells('A1:E1');
    sheet.getCell('A1').value =
      `${classRecord.name} | Student Passport Photo Roster`;
    sheet.getCell('A1').font = {
      bold: true,
      size: 16,
      color: { argb: 'FFFFFFFF' },
    };
    sheet.getCell('A1').fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: '17365D' },
    };
    sheet.getRow(3).values = [
      'Student ID',
      'Admission Number',
      'Student Name',
      'Class',
      'Photo Filename',
    ];
    sheet.getRow(3).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(3).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: '17365D' },
    };
    students.forEach((student) =>
      sheet.addRow([
        student.id,
        student.admissionNumber,
        `${student.firstName} ${student.lastName}`.trim(),
        classRecord.name,
        `${student.admissionNumber}.jpg`,
      ]),
    );
    sheet.views = [{ state: 'frozen', ySplit: 3 }];
    sheet.autoFilter = { from: 'A3', to: 'E3' };
    [38, 20, 30, 18, 28].forEach((width, index) => {
      sheet.getColumn(index + 1).width = width;
    });
    const instructions = workbook.addWorksheet('Instructions');
    instructions.getColumn(1).width = 115;
    instructions.getCell('A1').value = 'Bulk Student Photo Upload';
    instructions.getCell('A1').font = {
      bold: true,
      size: 16,
      color: { argb: 'FFFFFFFF' },
    };
    instructions.getCell('A1').fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: '17365D' },
    };
    [
      'Use the Photo Filename column when naming the image files in your ZIP folder.',
      'Only upload passport photos for students listed in this workbook.',
      'Accepted image formats are JPG, JPEG, PNG, and WEBP. Maximum size is 5 MB per photo.',
      'The Student ID, admission number, name, and class are reference data and must not be changed.',
      'Upload the ZIP folder in the Bulk Student Photos screen, review the matches, then confirm.',
    ].forEach((line, index) => {
      instructions.getCell(index + 3, 1).value = line;
    });
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  private async parsePhotoZip(
    file: Express.Multer.File,
    classId: string,
    schoolId: string,
  ) {
    if (!file || !file.buffer)
      throw new BadRequestException('No ZIP file provided');
    if (!/\.zip$/i.test(file.originalname))
      throw new BadRequestException('Only ZIP photo folders are accepted');
    if (file.size > 50 * 1024 * 1024)
      throw new BadRequestException('The ZIP file cannot exceed 50 MB');
    const { students } = await this.classRoster(classId, schoolId);
    const byAdmission = new Map(
      students.map((student) => [
        this.normalizeFileKey(student.admissionNumber),
        student,
      ]),
    );
    const byId = new Map(
      students.map((student) => [this.normalizeFileKey(student.id), student]),
    );
    const directory = await unzipper.Open.buffer(file.buffer);
    const imageEntries = directory.files.filter(
      (entry) =>
        entry.type === 'File' && /\.(jpe?g|png|webp)$/i.test(entry.path),
    );
    if (!imageEntries.length)
      throw new BadRequestException(
        'The ZIP file contains no JPG, PNG, or WEBP images',
      );
    if (imageEntries.length > 500)
      throw new BadRequestException(
        'A single ZIP file cannot contain more than 500 photos',
      );
    const seenStudents = new Set<string>();
    const rows: Array<{
      fileName: string;
      studentId: string | null;
      studentName: string | null;
      admissionNumber: string | null;
      status: string;
      error?: string;
      buffer?: Buffer;
    }> = [];
    for (const entry of imageEntries) {
      const fileName = path.basename(entry.path);
      const key = this.normalizeFileKey(fileName);
      const student = byAdmission.get(key) || byId.get(key);
      if (!student) {
        rows.push({
          fileName,
          studentId: null,
          studentName: null,
          admissionNumber: null,
          status: 'ERROR',
          error: 'Filename does not match a student admission number or ID',
        });
        continue;
      }
      if (seenStudents.has(student.id)) {
        rows.push({
          fileName,
          studentId: student.id,
          studentName: `${student.firstName} ${student.lastName}`.trim(),
          admissionNumber: student.admissionNumber,
          status: 'ERROR',
          error: 'More than one photo matches this student',
        });
        continue;
      }
      const buffer = await entry.buffer();
      if (buffer.length > 5 * 1024 * 1024) {
        rows.push({
          fileName,
          studentId: student.id,
          studentName: `${student.firstName} ${student.lastName}`.trim(),
          admissionNumber: student.admissionNumber,
          status: 'ERROR',
          error: 'Photo exceeds the 5 MB limit',
        });
        continue;
      }
      try {
        const metadata = await sharp(buffer).metadata();
        if (!metadata.width || !metadata.height)
          throw new Error('Image dimensions could not be read');
        seenStudents.add(student.id);
        rows.push({
          fileName,
          studentId: student.id,
          studentName: `${student.firstName} ${student.lastName}`.trim(),
          admissionNumber: student.admissionNumber,
          status: 'VALID',
          buffer,
        });
      } catch (error: any) {
        rows.push({
          fileName,
          studentId: student.id,
          studentName: `${student.firstName} ${student.lastName}`.trim(),
          admissionNumber: student.admissionNumber,
          status: 'ERROR',
          error: error.message || 'Invalid image file',
        });
      }
    }
    return {
      rows,
      counts: {
        total: rows.length,
        valid: rows.filter((row) => row.status === 'VALID').length,
        errors: rows.filter((row) => row.status === 'ERROR').length,
      },
    };
  }

  async previewBulkPhotos(
    classId: string,
    file: Express.Multer.File,
    user: {
      id: string;
      schoolId: string;
      roles?: string[];
      isSuperAdmin?: boolean;
    },
  ) {
    await this.assertBulkClassAccess(classId, user);
    const result = await this.parsePhotoZip(file, classId, user.schoolId);
    return {
      counts: result.counts,
      rows: result.rows.map(({ buffer, ...row }) => row),
    };
  }

  async commitBulkPhotos(
    classId: string,
    file: Express.Multer.File,
    user: {
      id: string;
      schoolId: string;
      roles?: string[];
      isSuperAdmin?: boolean;
    },
  ) {
    await this.assertBulkClassAccess(classId, user);
    const parsed = await this.parsePhotoZip(file, classId, user.schoolId);
    if (parsed.counts.errors)
      throw new BadRequestException({
        message: 'Fix the photo errors before confirming the upload',
        counts: parsed.counts,
        rows: parsed.rows.map(({ buffer, ...row }) => row),
      });
    const results = [];
    for (const row of parsed.rows) {
      try {
        const upload = await this.cloudinaryUpload(
          row.buffer!,
          user.id,
          row.studentId!,
        );
        results.push({
          studentId: row.studentId,
          fileName: row.fileName,
          success: Boolean(upload),
        });
      } catch (error: any) {
        results.push({
          studentId: row.studentId,
          fileName: row.fileName,
          success: false,
          error: error.message || 'Upload failed',
        });
      }
    }
    return {
      counts: {
        ...parsed.counts,
        uploaded: results.filter((result) => result.success).length,
        failed: results.filter((result) => !result.success).length,
      },
      results,
    };
  }

  private async cloudinaryUpload(
    buffer: Buffer,
    uploadedById: string,
    studentId: string,
  ) {
    const image = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: { photoPublicId: true, schoolId: true },
    });
    if (!image) throw new NotFoundException('Student not found');
    const result = await this.cloudinary.upload(
      {
        buffer,
        originalname: `${studentId}.jpg`,
        mimetype: 'image/jpeg',
        size: buffer.length,
      } as Express.Multer.File,
      FOLDERS.users.students,
    );
    const { oldPublicId } = await this.uploadStudentPhoto(
      studentId,
      uploadedById,
      result.secureUrl,
      result.publicId,
      image.schoolId,
    );
    if (oldPublicId) await this.cloudinary.delete(oldPublicId).catch(() => {});
    return result;
  }

  async uploadStudentPhoto(
    studentId: string,
    uploadedById: string,
    imageUrl: string,
    imagePublicId: string,
    schoolId: string,
  ): Promise<{
    id: string;
    studentId: string;
    imageUrl: string;
    thumbnailUrl: string;
    oldPublicId: string | null;
  }> {
    if (!imageUrl) throw new BadRequestException('No image URL provided');

    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
    });
    if (!student || student.schoolId !== schoolId) {
      throw new NotFoundException('Student not found');
    }

    const oldPublicId = student.photoPublicId;

    const thumbnailUrl = imageUrl;

    const photo = await this.prisma.studentPhoto.create({
      data: {
        studentId,
        imageUrl,
        thumbnailUrl,
        uploadedById,
        photoPublicId: imagePublicId,
      },
    });

    await this.prisma.student.update({
      where: { id: studentId },
      data: { photoUrl: imageUrl, photoPublicId: imagePublicId },
    });

    return {
      id: photo.id,
      studentId,
      imageUrl,
      thumbnailUrl,
      oldPublicId,
    };
  }

  async getStudentPhoto(studentId: string) {
    const resolvedId = await this.resolveStudentId(studentId);

    const photo = await this.prisma.studentPhoto.findFirst({
      where: { studentId: resolvedId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, imageUrl: true, thumbnailUrl: true, createdAt: true },
    });

    if (photo) return photo;

    const student = await this.prisma.student.findUnique({
      where: { id: resolvedId },
      select: { photoUrl: true },
    });

    return {
      studentId: resolvedId,
      imageUrl: student?.photoUrl || null,
      thumbnailUrl: student?.photoUrl || null,
    };
  }

  private async resolveStudentId(id: string): Promise<string> {
    const student = await this.prisma.student.findUnique({ where: { id } });
    if (student) return id;
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (user?.studentId) return user.studentId;
    return id;
  }

  async getBatchStudentPhotos(studentIds: string[]) {
    const photos = await this.prisma.studentPhoto.findMany({
      where: { studentId: { in: studentIds } },
      orderBy: { createdAt: 'desc' },
      select: { studentId: true, imageUrl: true, thumbnailUrl: true },
    });

    const latestPerStudent = new Map<
      string,
      { imageUrl: string | null; thumbnailUrl: string | null }
    >();
    for (const p of photos) {
      if (!latestPerStudent.has(p.studentId)) {
        latestPerStudent.set(p.studentId, {
          imageUrl: p.imageUrl,
          thumbnailUrl: p.thumbnailUrl,
        });
      }
    }

    const studentsWithPhoto = await this.prisma.student.findMany({
      where: { id: { in: studentIds }, photoUrl: { not: null } },
      select: { id: true, photoUrl: true },
    });

    for (const s of studentsWithPhoto) {
      if (!latestPerStudent.has(s.id)) {
        latestPerStudent.set(s.id, {
          imageUrl: s.photoUrl,
          thumbnailUrl: s.photoUrl,
        });
      }
    }

    return Object.fromEntries(latestPerStudent);
  }

  async deleteStudentPhoto(studentId: string, schoolId: string) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
    });
    if (!student || student.schoolId !== schoolId) {
      throw new NotFoundException('Student not found');
    }

    const photos = await this.prisma.studentPhoto.findMany({
      where: { studentId },
      select: { imageUrl: true, thumbnailUrl: true },
    });

    for (const p of photos) {
      if (p.imageUrl) {
        const imagePath = path.join(
          __dirname,
          '../../',
          p.imageUrl.replace(/^\//, ''),
        );
        try {
          await fs.promises.unlink(imagePath);
        } catch {}
      }
      if (p.thumbnailUrl) {
        const thumbPath = path.join(
          __dirname,
          '../../',
          p.thumbnailUrl.replace(/^\//, ''),
        );
        try {
          await fs.promises.unlink(thumbPath);
        } catch {}
      }
    }

    await this.prisma.studentPhoto.deleteMany({ where: { studentId } });
    await this.prisma.student.update({
      where: { id: studentId },
      data: { photoUrl: null },
    });

    return { success: true };
  }
}
