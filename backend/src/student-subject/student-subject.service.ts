import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type AssignmentActor = {
  id?: string;
  email?: string;
  roles?: string[];
};

export type ClassSubjectConfigItem = {
  id: string;
  subjectId: string;
  isCore: boolean;
  isActive: boolean;
  sortOrder: number;
  subject?: { id: string; name: string; code?: string | null };
};

export const SPECIAL_OPTIONAL_SOURCE = 'SPECIAL_OPTIONAL';

type OptionalMode = 'SET' | 'ADD' | 'REMOVE' | 'KEEP';

type SelectionInput = {
  existingRows: any[];
  configs: ClassSubjectConfigItem[];
  optionalMode: OptionalMode;
  optionalSubjectIds: string[];
  specialOptionalSubjectIds?: string[];
  subjectNameById?: Map<string, string>;
  source?: string;
  preserveLegacy?: boolean;
  removeNotOffered?: boolean;
  forceRemoveSubjectId?: string;
};

type PlanChange = {
  subjectId: string;
  subjectName?: string | null;
  action: 'ADD' | 'REMOVE' | 'REACTIVATE' | 'UPDATE' | 'DUPLICATE_REMOVE' | 'KEEP';
  previousState: string | null;
  newState: string;
  isCompulsory: boolean;
};

type BuiltPlan = {
  desired: Map<string, { isCompulsory: boolean; source: string }>;
  changes: PlanChange[];
  addSubjectIds: string[];
  removeSubjectIds: string[];
  reactivateSubjectIds: string[];
  notOfferedSubjectIds: string[];
  duplicateSubjectIds: string[];
};

@Injectable()
export class StudentSubjectService {
  private readonly logger = new Logger(StudentSubjectService.name);

  constructor(private prisma: PrismaService) {}

  // ---------------------------------------------------------------------------
  // Read helpers (backward compatible)
  // ---------------------------------------------------------------------------

  async getStudentSubjects(studentId: string, schoolId?: string) {
    return this.prisma.studentSubject.findMany({
      where: { studentId, isActive: true, ...(schoolId ? { schoolId } : {}) },
      include: { subject: { select: { id: true, name: true, code: true } } },
      orderBy: { subject: { name: 'asc' } },
    });
  }

  async getClassSubjectsForStudent(studentId: string, classId: string) {
    const explicit = await this.prisma.studentSubject.findMany({
      where: { studentId, classId, isActive: true },
      select: { subjectId: true },
    });
    if (explicit.length > 0) {
      return Array.from(new Set(explicit.map((e) => e.subjectId)));
    }
    const compulsory = await this.prisma.classSubject.findMany({
      where: { classId, isActive: true, isCore: true },
      select: { subjectId: true },
    });
    return Array.from(new Set(compulsory.map((cs) => cs.subjectId)));
  }

  async getClassSubjectsForStudents(studentIds: string[], classId: string) {
    const explicit = await this.prisma.studentSubject.findMany({
      where: { studentId: { in: studentIds }, classId, isActive: true },
      select: { studentId: true, subjectId: true },
    });
    const explicitMap = new Map<string, Set<string>>();
    for (const e of explicit) {
      if (!explicitMap.has(e.studentId)) explicitMap.set(e.studentId, new Set());
      explicitMap.get(e.studentId).add(e.subjectId);
    }
    const compulsory = await this.prisma.classSubject.findMany({
      where: { classId, isActive: true, isCore: true },
      select: { subjectId: true },
    });
    const fallback = compulsory.map((cs) => cs.subjectId);
    const result = new Map<string, string[]>();
    for (const sid of studentIds) {
      const set = explicitMap.get(sid);
      result.set(sid, set && set.size > 0 ? Array.from(set) : [...fallback]);
    }
    return result;
  }

  async getClassSubjectConfig(classId: string, schoolId: string, academicYearId?: string) {
    await this.assertClassInSchool(classId, schoolId);
    const configs = await this.prisma.classSubject.findMany({
      where: {
        classId,
        schoolId,
        isActive: true,
        ...(academicYearId ? { OR: [{ academicYearId: null }, { academicYearId }] } : {}),
      },
      include: { subject: { select: { id: true, name: true, code: true } } },
      orderBy: [{ sortOrder: 'asc' }, { subject: { name: 'asc' } }],
    });
    return this.mapConfigs(configs);
  }

  async getClassSubjectAssignments(classId: string, academicYearId?: string, schoolId?: string) {
    const assignments = await this.prisma.studentSubject.findMany({
      where: {
        classId,
        isActive: true,
        ...(schoolId ? { schoolId } : {}),
        ...(academicYearId ? { academicYearKey: academicYearId } : {}),
      },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } },
        subject: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ student: { lastName: 'asc' } }, { subject: { name: 'asc' } }],
    });
    return assignments;
  }

  async getStudentsWithoutSubjects(classId: string, schoolId?: string, academicYearId?: string) {
    const yearId = academicYearId ?? (schoolId ? await this.resolveAcademicYearId(schoolId, undefined) : null);
    const enrolled = await this.prisma.enrollment.findMany({
      where: {
        classId,
        status: 'ACTIVE',
        ...(schoolId ? { schoolId } : {}),
        ...(yearId ? { academicYearId: yearId } : {}),
      },
      select: { studentId: true },
    });
    const enrolledIds = enrolled.map((e) => e.studentId);
    const assigned = await this.prisma.studentSubject.findMany({
      where: {
        classId,
        isActive: true,
        ...(schoolId ? { schoolId } : {}),
        ...(yearId ? { academicYearKey: yearId } : {}),
      },
      select: { studentId: true },
      distinct: ['studentId'],
    });
    const assignedSet = new Set(assigned.map((a) => a.studentId));
    const missingIds = enrolledIds.filter((id) => !assignedSet.has(id));
    if (missingIds.length === 0) return [];
    return this.prisma.student.findMany({
      where: { id: { in: missingIds } },
      select: { id: true, firstName: true, lastName: true, admissionNumber: true },
    });
  }

  async hasExplicitAssignments(studentId: string, classId: string) {
    const count = await this.prisma.studentSubject.count({
      where: { studentId, classId, isActive: true },
    });
    return count > 0;
  }

  async getStudentAssignmentHistory(studentId: string, schoolId: string, classId?: string) {
    return this.prisma.studentSubjectHistory.findMany({
      where: {
        studentId,
        schoolId,
        ...(classId ? { classId } : {}),
      },
      include: {
        subject: { select: { id: true, name: true, code: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  // ---------------------------------------------------------------------------
  // Overview, statistics, individual editor
  // ---------------------------------------------------------------------------

  private async resolveAcademicYearId(schoolId: string, academicYearId?: string): Promise<string | null> {
    if (academicYearId) {
      const year = await this.prisma.academicYear.findUnique({ where: { id: academicYearId } });
      if (!year || year.schoolId !== schoolId) throw new NotFoundException('Academic year not found');
      return academicYearId;
    }
    const current = await this.prisma.academicYear.findFirst({
      where: { schoolId, isCurrent: true },
      select: { id: true },
    });
    if (current) return current.id;
    const latest = await this.prisma.academicYear.findFirst({
      where: { schoolId },
      orderBy: { startDate: 'desc' },
      select: { id: true },
    });
    return latest?.id ?? null;
  }

  private async assertClassInSchool(classId: string, schoolId: string) {
    if (!classId) throw new BadRequestException('classId is required');
    const classEntity = await this.prisma.class.findUnique({ where: { id: classId } });
    if (!classEntity || classEntity.schoolId !== schoolId) throw new NotFoundException('Class not found');
    return classEntity;
  }

  private async assertStudentInSchool(studentId: string, schoolId: string) {
    if (!studentId) throw new BadRequestException('studentId is required');
    const student = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!student || student.schoolId !== schoolId || student.deletedAt) throw new NotFoundException('Student not found');
    return student;
  }

  private mapConfigs(configs: any[]) {
    const items: ClassSubjectConfigItem[] = configs.map((cs) => ({
      id: cs.id,
      subjectId: cs.subjectId,
      isCore: cs.isCore === true,
      isActive: cs.isActive !== false,
      sortOrder: cs.sortOrder ?? 0,
      subject: cs.subject,
    }));
    return {
      items,
      compulsory: items.filter((item) => item.isCore),
      optional: items.filter((item) => !item.isCore),
      totals: {
        total: items.length,
        compulsory: items.filter((item) => item.isCore).length,
        optional: items.filter((item) => !item.isCore).length,
      },
    };
  }

  private async loadClassStudents(classId: string, schoolId: string, academicYearId: string | null) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        classId,
        schoolId,
        status: 'ACTIVE',
        ...(academicYearId ? { academicYearId } : {}),
      },
      include: { student: true },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
    });
    const seen = new Set<string>();
    const students: Array<{ id: string; firstName: string; lastName: string; admissionNumber: string; status: string; gender?: string | null }> = [];
    for (const enrollment of enrollments) {
      if (!enrollment.student || seen.has(enrollment.student.id)) continue;
      seen.add(enrollment.student.id);
      students.push(enrollment.student as any);
    }
    if (students.length === 0) {
      const fallback = await this.prisma.student.findMany({
        where: { classId, schoolId, deletedAt: null, status: { notIn: ['GRADUATED', 'TRANSFERRED', 'WITHDRAWN'] } },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      });
      for (const student of fallback) {
        if (!seen.has(student.id)) {
          seen.add(student.id);
          students.push(student as any);
        }
      }
    }
    return students;
  }

  private async assertStudentInClass(student: { id: string; classId?: string | null }, classId: string, schoolId: string, academicYearId: string | null) {
    if (student.classId === classId) return;
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId: student.id,
        schoolId,
        classId,
        status: 'ACTIVE',
        ...(academicYearId ? { academicYearId } : {}),
      },
      select: { id: true },
    });
    if (!enrollment) {
      throw new BadRequestException('Student is not actively enrolled in the selected class');
    }
  }

  private buildStudentStats(
    student: any,
    activeRows: any[],
    configs: ClassSubjectConfigItem[],
  ) {
    const activeConfigs = configs.filter((c) => c.isActive !== false);
    const compulsoryIds = new Set(activeConfigs.filter((c) => c.isCore).map((c) => c.subjectId));
    const optionalIds = new Set(activeConfigs.filter((c) => !c.isCore).map((c) => c.subjectId));
    const offeredIds = new Set(activeConfigs.map((c) => c.subjectId));

    const activeBySubject = new Map<string, any[]>();
    for (const row of activeRows) {
      if (!activeBySubject.has(row.subjectId)) activeBySubject.set(row.subjectId, []);
      activeBySubject.get(row.subjectId).push(row);
    }
    const uniqueSubjectIds = Array.from(activeBySubject.keys());
    const assignedCompulsory = uniqueSubjectIds.filter((id) => compulsoryIds.has(id));
    const assignedOptional = uniqueSubjectIds.filter((id) => optionalIds.has(id));
    const assignedSpecialOptional = uniqueSubjectIds.filter((id) =>
      !offeredIds.has(id) && activeBySubject.get(id).some((row) => row.source === SPECIAL_OPTIONAL_SOURCE),
    );
    const specialIdSet = new Set(assignedSpecialOptional);
    const notOffered = uniqueSubjectIds.filter((id) => !offeredIds.has(id) && !specialIdSet.has(id));
    const missingCompulsory = Array.from(compulsoryIds).filter((id) => !activeBySubject.has(id));
    const duplicateSubjectIds = uniqueSubjectIds.filter((id) => activeBySubject.get(id).length > 1);

    const flags: string[] = [];
    if (missingCompulsory.length > 0) flags.push('INCOMPLETE');
    if (duplicateSubjectIds.length > 0) flags.push('DUPLICATES');
    if (notOffered.length > 0) flags.push('NOT_OFFERED');
    const status = flags.length === 0 ? 'COMPLETE' : missingCompulsory.length > 0 ? 'INCOMPLETE' : duplicateSubjectIds.length > 0 ? 'DUPLICATES' : 'ANOMALY';

    const lastUpdated = activeRows.reduce((latest, row) => {
      const value = row.updatedAt ? new Date(row.updatedAt).getTime() : 0;
      return value > latest ? value : latest;
    }, 0);

    return {
      student: {
        id: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        admissionNumber: student.admissionNumber,
        status: student.status,
        gender: student.gender,
      },
      compulsoryAssigned: assignedCompulsory.length,
      optionalSelected: assignedOptional.length,
      specialOptionalSelected: assignedSpecialOptional.length,
      totalUniqueSubjects: uniqueSubjectIds.length,
      duplicateCount: duplicateSubjectIds.reduce((sum, id) => sum + activeBySubject.get(id).length - 1, 0),
      expectedCompulsory: compulsoryIds.size,
      missingCompulsorySubjectIds: missingCompulsory,
      duplicateSubjectIds,
      notOfferedSubjectIds: notOffered,
      specialOptionalSubjectIds: assignedSpecialOptional,
      subjects: activeRows.map((row) => ({
        id: row.id,
        subjectId: row.subjectId,
        name: row.subject?.name,
        code: row.subject?.code,
        isCompulsory: row.isCompulsory === true || compulsoryIds.has(row.subjectId),
        offered: offeredIds.has(row.subjectId),
        isSpecialOptional: row.source === SPECIAL_OPTIONAL_SOURCE || specialIdSet.has(row.subjectId),
        source: row.source,
        isActive: row.isActive,
        updatedAt: row.updatedAt,
      })),
      status,
      flags,
      lastUpdated: lastUpdated ? new Date(lastUpdated) : null,
    };
  }

  async getClassAssignmentOverview(
    classId: string,
    schoolId: string,
    options: { academicYearId?: string; search?: string; statusFilter?: string } = {},
  ) {
    const classEntity = await this.assertClassInSchool(classId, schoolId);
    const academicYearId = await this.resolveAcademicYearId(schoolId, options.academicYearId);
    const config = await this.getClassSubjectConfig(classId, schoolId, academicYearId ?? undefined);
    const students = await this.loadClassStudents(classId, schoolId, academicYearId);
    const studentIds = students.map((s) => s.id);

    const rows = studentIds.length > 0
      ? await this.prisma.studentSubject.findMany({
          where: {
            schoolId,
            classId,
            studentId: { in: studentIds },
            isActive: true,
            ...(academicYearId ? { academicYearKey: academicYearId } : {}),
          },
          include: { subject: { select: { id: true, name: true, code: true } } },
        })
      : [];
    const rowsByStudent = new Map<string, any[]>();
    for (const row of rows) {
      if (!rowsByStudent.has(row.studentId)) rowsByStudent.set(row.studentId, []);
      rowsByStudent.get(row.studentId).push(row);
    }

    let studentRows = students.map((student) => this.buildStudentStats(student, rowsByStudent.get(student.id) ?? [], config.items));
    const search = (options.search ?? '').trim().toLowerCase();
    if (search) {
      studentRows = studentRows.filter((row) =>
        `${row.student.firstName} ${row.student.lastName} ${row.student.admissionNumber}`.toLowerCase().includes(search),
      );
    }
    if (options.statusFilter && options.statusFilter !== 'ALL') {
      studentRows = studentRows.filter((row) => row.status === options.statusFilter || row.flags.includes(options.statusFilter));
    }

    const allStudentRows = students.map((student) => this.buildStudentStats(student, rowsByStudent.get(student.id) ?? [], config.items));
    const flagCounts = new Map<string, number>();
    for (const row of allStudentRows) {
      for (const flag of row.flags) flagCounts.set(flag, (flagCounts.get(flag) ?? 0) + 1);
    }
    const stats = {
      totalStudents: students.length,
      completeAssignments: allStudentRows.filter((r) => r.status === 'COMPLETE').length,
      incompleteAssignments: allStudentRows.filter((r) => r.status === 'INCOMPLETE').length,
      duplicateAssignments: allStudentRows.filter((r) => r.duplicateCount > 0).length,
      notOfferedAssignments: allStudentRows.filter((r) => r.notOfferedSubjectIds.length > 0).length,
      totalCompulsoryAssignments: allStudentRows.reduce((sum, r) => sum + r.compulsoryAssigned, 0),
      totalOptionalAssignments: allStudentRows.reduce((sum, r) => sum + r.optionalSelected, 0),
      totalSpecialOptionalAssignments: allStudentRows.reduce((sum, r) => sum + r.specialOptionalSelected, 0),
      totalAssignedSubjects: allStudentRows.reduce((sum, r) => sum + r.totalUniqueSubjects, 0),
      missingCompulsoryStudents: allStudentRows.filter((r) => r.missingCompulsorySubjectIds.length > 0).length,
      flagged: { duplicates: flagCounts.get('DUPLICATES') ?? 0, notOffered: flagCounts.get('NOT_OFFERED') ?? 0 },
    };

    return {
      class: { id: classEntity.id, name: classEntity.name, levelTypeId: classEntity.levelTypeId, order: classEntity.order },
      academicYearId,
      subjects: {
        total: config.totals.total,
        compulsory: config.totals.compulsory,
        optional: config.totals.optional,
        compulsorySubjects: config.compulsory.map((item) => ({ ...item.subject, classSubjectId: item.id, isCompulsory: true })),
        optionalSubjects: config.optional.map((item) => ({ ...item.subject, classSubjectId: item.id, isCompulsory: false })),
      },
      stats,
      students: studentRows,
    };
  }

  async getStudentAssignmentDetail(studentId: string, classId: string, schoolId: string, academicYearId?: string) {
    const student = await this.assertStudentInSchool(studentId, schoolId);
    const classEntity = await this.assertClassInSchool(classId, schoolId);
    const resolvedYearId = await this.resolveAcademicYearId(schoolId, academicYearId);
    const config = await this.getClassSubjectConfig(classId, schoolId, resolvedYearId ?? undefined);
    const rows = await this.prisma.studentSubject.findMany({
      where: {
        schoolId,
        studentId,
        classId,
        isActive: true,
        ...(resolvedYearId ? { academicYearKey: resolvedYearId } : {}),
      },
      include: { subject: { select: { id: true, name: true, code: true } } },
    });
    const stats = this.buildStudentStats(student, rows, config.items);
    const history = await this.getStudentAssignmentHistory(studentId, schoolId, classId);
    const offeredIds = new Set(config.items.filter((item) => item.isActive !== false).map((item) => item.subjectId));
    const allSchoolSubjects = await this.prisma.subject.findMany({
      where: { schoolId },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });
    const selectedSpecialBySubject = new Map<string, any>();
    for (const row of rows) {
      if (!offeredIds.has(row.subjectId) && !selectedSpecialBySubject.has(row.subjectId)) {
        selectedSpecialBySubject.set(row.subjectId, row);
      }
    }
    const specialOptionalSubjects = allSchoolSubjects
      .filter((subject) => selectedSpecialBySubject.has(subject.id))
      .map((subject) => ({
        ...subject,
        offered: false,
        isCompulsory: false,
        isSpecialOptional: true,
        source: selectedSpecialBySubject.get(subject.id)?.source ?? SPECIAL_OPTIONAL_SOURCE,
        selected: true,
      }));
    const availableSpecialSubjects = allSchoolSubjects.filter((subject) => !offeredIds.has(subject.id));
    return {
      student: stats.student,
      class: { id: classEntity.id, name: classEntity.name },
      academicYearId: resolvedYearId,
      compulsorySubjects: config.compulsory.map((item) => ({
        ...item.subject,
        isCompulsory: true,
        selected: rows.some((row) => row.subjectId === item.subjectId),
      })),
      optionalSubjects: config.optional.map((item) => ({
        ...item.subject,
        isCompulsory: false,
        selected: rows.some((row) => row.subjectId === item.subjectId),
      })),
      specialOptionalSubjects,
      availableSpecialSubjects,
      assignedSubjects: stats.subjects,
      stats,
      history,
    };
  }

  // ---------------------------------------------------------------------------
  // Planning + application primitives
  // ---------------------------------------------------------------------------

  private buildPlan(input: SelectionInput): BuiltPlan {
    const configs = input.configs;
    const activeConfigs = configs.filter((c) => c.isActive !== false);
    const compulsoryIds = new Set(activeConfigs.filter((c) => c.isCore).map((c) => c.subjectId));
    const optionalOfferedIds = new Set(activeConfigs.filter((c) => !c.isCore).map((c) => c.subjectId));
    const offeredIds = new Set(activeConfigs.map((c) => c.subjectId));

    const primaryBySubject = new Map<string, any>();
    const extraRows: any[] = [];
    for (const row of input.existingRows) {
      const existing = primaryBySubject.get(row.subjectId);
      if (!existing) {
        primaryBySubject.set(row.subjectId, row);
      } else {
        const existingActive = existing.isActive === true;
        const rowActive = row.isActive === true;
        if (rowActive && !existingActive) {
          extraRows.push(existing);
          primaryBySubject.set(row.subjectId, row);
        } else {
          extraRows.push(row);
        }
      }
    }

    const currentActive = new Set(
      Array.from(primaryBySubject.values()).filter((row) => row.isActive === true).map((row) => row.subjectId),
    );

    const requestedOptional = new Set(
      (input.optionalSubjectIds || []).filter((id) => optionalOfferedIds.has(id)),
    );
    const managesSpecialSubjects = input.specialOptionalSubjectIds !== undefined;
    const requestedSpecial = new Set(
      (input.specialOptionalSubjectIds || []).filter((id) => !offeredIds.has(id)),
    );
    const currentOptional = new Set(
      Array.from(currentActive).filter((id) => optionalOfferedIds.has(id)),
    );

    let nextOptional: Set<string>;
    if (input.optionalMode === 'SET') nextOptional = requestedOptional;
    else if (input.optionalMode === 'ADD') nextOptional = new Set([...currentOptional, ...requestedOptional]);
    else if (input.optionalMode === 'REMOVE') {
      nextOptional = new Set(Array.from(currentOptional).filter((id) => !requestedOptional.has(id)));
    } else nextOptional = currentOptional;

    const desired = new Map<string, { isCompulsory: boolean; source: string }>();
    for (const subjectId of compulsoryIds) {
      desired.set(subjectId, { isCompulsory: true, source: 'COMPULSORY' });
    }
    for (const subjectId of nextOptional) {
      const prior = primaryBySubject.get(subjectId);
      const preservedSource =
        prior?.isActive && prior.source && prior.source !== 'COMPULSORY' ? prior.source : null;
      desired.set(subjectId, {
        isCompulsory: false,
        source:
          preservedSource ||
          (input.source === 'COMPULSORY' ? 'OPTIONAL' : input.source || 'OPTIONAL'),
      });
    }
    for (const subjectId of requestedSpecial) {
      desired.set(subjectId, { isCompulsory: false, source: SPECIAL_OPTIONAL_SOURCE });
    }

    // Preserve previously assigned subjects that are no longer offered unless
    // an explicit special-optional list or reconciliation removes them. Special
    // optional subjects always survive normal/bulk planning; only an explicit
    // special list edit or a direct unassign can remove them.
    for (const subjectId of currentActive) {
      if (desired.has(subjectId)) continue;
      if (offeredIds.has(subjectId)) continue;
      if (managesSpecialSubjects) continue;
      const prior = primaryBySubject.get(subjectId);
      const isSpecialOptional = prior?.source === SPECIAL_OPTIONAL_SOURCE;
      if (isSpecialOptional || input.preserveLegacy !== false) {
        desired.set(subjectId, { isCompulsory: false, source: prior?.source || 'LEGACY' });
      }
    }
    if (input.removeNotOffered) {
      for (const [subjectId, meta] of Array.from(desired.entries())) {
        if (!offeredIds.has(subjectId) && meta.source !== SPECIAL_OPTIONAL_SOURCE) desired.delete(subjectId);
      }
    }
    if (input.forceRemoveSubjectId) {
      desired.delete(input.forceRemoveSubjectId);
    }

    const changes: PlanChange[] = [];
    const notOffered = new Set<string>();
    for (const [subjectId, meta] of desired) {
      if (!offeredIds.has(subjectId) && meta.source !== SPECIAL_OPTIONAL_SOURCE) notOffered.add(subjectId);
    }

    // Deactivate any existing active rows that are no longer desired.
    for (const row of primaryBySubject.values()) {
      if (row.isActive === true && !desired.has(row.subjectId)) {
        changes.push({
          subjectId: row.subjectId,
          subjectName: row.subject?.name,
          action: 'REMOVE',
          previousState: 'ACTIVE',
          newState: 'INACTIVE',
          isCompulsory: row.isCompulsory === true || compulsoryIds.has(row.subjectId),
        });
      }
    }
    for (const row of extraRows) {
      if (row.isActive === true && primaryBySubject.get(row.subjectId)?.id !== row.id) {
        changes.push({
          subjectId: row.subjectId,
          subjectName: row.subject?.name,
          action: 'DUPLICATE_REMOVE',
          previousState: 'ACTIVE',
          newState: 'INACTIVE',
          isCompulsory: row.isCompulsory === true,
        });
      }
    }
    for (const [subjectId, meta] of desired) {
      const row = primaryBySubject.get(subjectId);
      const configItem = activeConfigs.find((c) => c.subjectId === subjectId);
      const subjectName =
        input.subjectNameById?.get(subjectId) ?? configItem?.subject?.name ?? row?.subject?.name;
      if (!row) {
        changes.push({
          subjectId,
          subjectName,
          action: 'ADD',
          previousState: null,
          newState: 'ACTIVE',
          isCompulsory: meta.isCompulsory,
        });
        continue;
      }
      if (row.isActive !== true) {
        changes.push({
          subjectId,
          subjectName,
          action: 'REACTIVATE',
          previousState: 'INACTIVE',
          newState: 'ACTIVE',
          isCompulsory: meta.isCompulsory,
        });
      } else if (row.isCompulsory !== meta.isCompulsory || (row.source || 'LEGACY') !== meta.source) {
        changes.push({
          subjectId,
          subjectName,
          action: 'UPDATE',
          previousState: 'ACTIVE',
          newState: 'ACTIVE',
          isCompulsory: meta.isCompulsory,
        });
      }
    }

    return {
      desired,
      changes,
      addSubjectIds: changes.filter((c) => c.action === 'ADD').map((c) => c.subjectId),
      removeSubjectIds: changes.filter((c) => c.action === 'REMOVE').map((c) => c.subjectId),
      reactivateSubjectIds: changes.filter((c) => c.action === 'REACTIVATE').map((c) => c.subjectId),
      notOfferedSubjectIds: Array.from(notOffered),
      duplicateSubjectIds: changes.filter((c) => c.action === 'DUPLICATE_REMOVE').map((c) => c.subjectId),
    };
  }

  private async applyPlan(
    tx: Prisma.TransactionClient,
    params: {
      schoolId: string;
      studentId: string;
      classId: string;
      academicYearId: string | null;
      existingRows: any[];
      plan: BuiltPlan;
      changeType: string;
      actor?: AssignmentActor;
      reason?: string;
      bulkOperationId?: string;
    },
  ) {
    const yearKey = params.academicYearId ?? '';
    const primaryBySubject = new Map<string, any>();
    for (const row of params.existingRows) {
      const existing = primaryBySubject.get(row.subjectId);
      if (!existing || (row.isActive && !existing.isActive)) primaryBySubject.set(row.subjectId, row);
    }

    for (const change of params.plan.changes) {
      const row = primaryBySubject.get(change.subjectId);
      if (change.action === 'REMOVE' || change.action === 'DUPLICATE_REMOVE') {
        for (const candidate of params.existingRows.filter((r) => r.subjectId === change.subjectId && r.isActive)) {
          if (change.action === 'DUPLICATE_REMOVE' && candidate.id === row?.id) continue;
          await tx.studentSubject.update({ where: { id: candidate.id }, data: { isActive: false } });
        }
      } else if (change.action === 'ADD') {
        const meta = params.plan.desired.get(change.subjectId);
        await tx.studentSubject.create({
          data: {
            studentId: params.studentId,
            subjectId: change.subjectId,
            classId: params.classId,
            schoolId: params.schoolId,
            academicYearId: params.academicYearId,
            academicYearKey: yearKey,
            isActive: true,
            isCompulsory: meta?.isCompulsory ?? false,
            source: meta?.source ?? (meta?.isCompulsory ? 'COMPULSORY' : 'OPTIONAL'),
          },
        });
      } else if (change.action === 'REACTIVATE' || change.action === 'UPDATE') {
        const meta = params.plan.desired.get(change.subjectId);
        if (!row) continue;
        await tx.studentSubject.update({
          where: { id: row.id },
          data: {
            isActive: true,
            isCompulsory: meta?.isCompulsory ?? row.isCompulsory,
            source: meta?.source ?? row.source ?? 'LEGACY',
            academicYearId: params.academicYearId,
            academicYearKey: yearKey,
          },
        });
      }
    }

    if (params.plan.changes.length > 0) {
      await tx.studentSubjectHistory.createMany({
        data: params.plan.changes.map((change) => ({
          schoolId: params.schoolId,
          studentId: params.studentId,
          subjectId: change.subjectId,
          classId: params.classId,
          academicYearId: params.academicYearId,
          previousState: change.previousState,
          newState: change.newState,
          changeType: params.changeType,
          source:
            params.plan.desired.get(change.subjectId)?.source ??
            primaryBySubject.get(change.subjectId)?.source ??
            'LEGACY',
          reason: params.reason,
          changedById: params.actor?.id ?? null,
          changedByEmail: params.actor?.email ?? null,
          bulkOperationId: params.bulkOperationId ?? null,
          metadata: {
            action: change.action,
            isCompulsory: change.isCompulsory,
            subjectName: change.subjectName ?? null,
          },
        })),
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Individual assignment / editing
  // ---------------------------------------------------------------------------

  private validateRequestedOptionalIds(optionalSubjectIds: string[], config: { optional: ClassSubjectConfigItem[] }) {
    const offeredOptional = new Set(config.optional.map((item) => item.subjectId));
    const invalid = (optionalSubjectIds || []).filter((id) => !offeredOptional.has(id));
    if (invalid.length > 0) {
      throw new BadRequestException('One or more selected subjects are not optional subjects offered to this class');
    }
  }

  async assignSubjects(
    studentId: string,
    subjectIds: string[],
    classId: string,
    schoolId: string,
    academicYearId?: string,
    actor?: AssignmentActor,
  ) {
    const resolvedYearId = await this.resolveAcademicYearId(schoolId, academicYearId);
    const config = await this.getClassSubjectConfig(classId, schoolId, resolvedYearId ?? undefined);
    const requested = Array.from(new Set(subjectIds || []));
    const offered = new Set([...config.compulsory, ...config.optional].map((item) => item.subjectId));
    const invalid = requested.filter((id) => !offered.has(id));
    if (invalid.length > 0) {
      throw new BadRequestException('One or more subjects are not offered to this class');
    }
    const student = await this.assertStudentInSchool(studentId, schoolId);
    await this.assertStudentInClass(student, classId, schoolId, resolvedYearId);

    const existingRows = await this.prisma.studentSubject.findMany({
      where: { schoolId, studentId, classId, academicYearKey: resolvedYearId ?? '' },
    });
    const plan = this.buildPlan({
      existingRows,
      configs: config.items,
      optionalMode: 'SET',
      optionalSubjectIds: requested,
      source: 'OPTIONAL',
    });

    await this.prisma.$transaction(async (tx) => {
      await this.applyPlan(tx, {
        schoolId,
        studentId,
        classId,
        academicYearId: resolvedYearId,
        existingRows,
        plan,
        changeType: 'INDIVIDUAL_ASSIGN',
        actor,
        reason: 'Individual subject assignment',
      });
    });

    return this.getStudentSubjects(studentId, schoolId);
  }

  async editStudentAssignment(
    studentId: string,
    classId: string,
    schoolId: string,
    payload: {
      optionalSubjectIds: string[];
      specialOptionalSubjectIds?: string[];
      academicYearId?: string;
      reason?: string;
      overrideCompulsoryRemoval?: boolean;
      removeCompulsorySubjectId?: string;
    },
    actor?: AssignmentActor,
  ) {
    if (!Array.isArray(payload.optionalSubjectIds)) {
      throw new BadRequestException('optionalSubjectIds must be an array');
    }
    const resolvedYearId = await this.resolveAcademicYearId(schoolId, payload.academicYearId);
    const config = await this.getClassSubjectConfig(classId, schoolId, resolvedYearId ?? undefined);
    const student = await this.assertStudentInSchool(studentId, schoolId);
    await this.assertStudentInClass(student, classId, schoolId, resolvedYearId);
    this.validateRequestedOptionalIds(payload.optionalSubjectIds, config);

    const forceRemoveSubjectId = payload.removeCompulsorySubjectId;
    if (forceRemoveSubjectId) {
      const isCompulsory = config.compulsory.some((item) => item.subjectId === forceRemoveSubjectId);
      if (isCompulsory && !payload.reason?.trim()) {
        throw new BadRequestException('A reason is required to remove a compulsory subject');
      }
      if (isCompulsory && payload.overrideCompulsoryRemoval !== true) {
        throw new ForbiddenException('Compulsory subjects cannot be removed without an authorised override');
      }
    }

    const existingRows = await this.prisma.studentSubject.findMany({
      where: { schoolId, studentId, classId, academicYearKey: resolvedYearId ?? '' },
    });
    const offeredIds = new Set(
      config.items.filter((item) => item.isActive !== false).map((item) => item.subjectId),
    );

    let requestedSpecialIds: string[] | undefined;
    let subjectNameById: Map<string, string> | undefined;
    let specialChanged = false;
    if (payload.specialOptionalSubjectIds !== undefined) {
      if (!Array.isArray(payload.specialOptionalSubjectIds)) {
        throw new BadRequestException('specialOptionalSubjectIds must be an array');
      }
      requestedSpecialIds = Array.from(new Set(payload.specialOptionalSubjectIds));
      const alreadyOffered = requestedSpecialIds.filter((id) => offeredIds.has(id));
      if (alreadyOffered.length > 0) {
        throw new BadRequestException('Subjects offered to this class should be selected as regular optional subjects');
      }
      if (requestedSpecialIds.length > 0) {
        const specialSubjects = await this.prisma.subject.findMany({
          where: { id: { in: requestedSpecialIds }, schoolId },
          select: { id: true, name: true },
        });
        if (specialSubjects.length !== requestedSpecialIds.length) {
          throw new BadRequestException('One or more special subjects do not belong to this school');
        }
        subjectNameById = new Map(specialSubjects.map((subject) => [subject.id, subject.name]));
      }
      const existingSpecialIds = new Set(
        existingRows
          .filter((row) => row.isActive && !offeredIds.has(row.subjectId))
          .map((row) => row.subjectId),
      );
      const requestedSpecial = new Set(requestedSpecialIds);
      specialChanged =
        existingSpecialIds.size !== requestedSpecial.size ||
        Array.from(existingSpecialIds).some((id) => !requestedSpecial.has(id));
      if (specialChanged && !payload.reason?.trim()) {
        throw new BadRequestException('A reason is required when adding or removing a special optional subject');
      }
    }

    const plan = this.buildPlan({
      existingRows,
      configs: config.items,
      optionalMode: 'SET',
      optionalSubjectIds: payload.optionalSubjectIds,
      ...(requestedSpecialIds !== undefined ? { specialOptionalSubjectIds: requestedSpecialIds } : {}),
      ...(subjectNameById ? { subjectNameById } : {}),
      source: 'OPTIONAL',
      forceRemoveSubjectId,
    });

    await this.prisma.$transaction(async (tx) => {
      await this.applyPlan(tx, {
        schoolId,
        studentId,
        classId,
        academicYearId: resolvedYearId,
        existingRows,
        plan,
        changeType: specialChanged
          ? 'SPECIAL_OPTIONAL_EDIT'
          : forceRemoveSubjectId
            ? 'AUTHORISED_OVERRIDE'
            : 'INDIVIDUAL_EDIT',
        actor,
        reason: payload.reason,
      });
    });

    return this.getStudentAssignmentDetail(studentId, classId, schoolId, resolvedYearId ?? undefined);
  }

  async unassignSubject(
    studentId: string,
    subjectId: string,
    classId: string,
    schoolId?: string,
    options: { override?: boolean; reason?: string; actor?: AssignmentActor; academicYearId?: string } = {},
  ) {
    if (!schoolId) throw new BadRequestException('schoolId is required');
    const resolvedYearId = await this.resolveAcademicYearId(schoolId, options.academicYearId);
    const config = await this.getClassSubjectConfig(classId, schoolId, resolvedYearId ?? undefined);
    const student = await this.assertStudentInSchool(studentId, schoolId);
    const isCompulsory = config.compulsory.some((item) => item.subjectId === subjectId);
    if (isCompulsory && options.override !== true) {
      throw new ForbiddenException('Compulsory subjects cannot be removed without an authorised override');
    }
    if (isCompulsory && !options.reason?.trim()) {
      throw new BadRequestException('A reason is required to remove a compulsory subject');
    }
    const existingRows = await this.prisma.studentSubject.findMany({
      where: { schoolId, studentId, classId, academicYearKey: resolvedYearId ?? '' },
    });
    const plan = this.buildPlan({
      existingRows,
      configs: config.items,
      optionalMode: 'KEEP',
      optionalSubjectIds: [],
      forceRemoveSubjectId: subjectId,
    });
    await this.prisma.$transaction(async (tx) => {
      await this.applyPlan(tx, {
        schoolId,
        studentId,
        classId,
        academicYearId: resolvedYearId,
        existingRows,
        plan,
        changeType: isCompulsory ? 'AUTHORISED_OVERRIDE' : 'OPTIONAL_REMOVAL',
        actor: options.actor,
        reason: options.reason,
      });
    });
    return { message: 'Subject assignment updated', studentId, classId, subjectId };
  }

  // ---------------------------------------------------------------------------
  // Bulk assignment (backward compatible endpoint)
  // ---------------------------------------------------------------------------

  async bulkAssign(
    classId: string,
    assignments: Array<{ studentId: string; subjectIds: string[] }>,
    schoolId: string,
    academicYearId?: string,
    actor?: AssignmentActor,
  ) {
    if (!Array.isArray(assignments)) throw new BadRequestException('assignments must be an array');
    const resolvedYearId = await this.resolveAcademicYearId(schoolId, academicYearId);
    const config = await this.getClassSubjectConfig(classId, schoolId, resolvedYearId ?? undefined);
    const offered = new Set([...config.compulsory, ...config.optional].map((item) => item.subjectId));

    const normalized = assignments.map((assignment) => ({
      studentId: assignment.studentId,
      subjectIds: Array.from(new Set(assignment.subjectIds || [])),
    }));
    for (const assignment of normalized) {
      const invalid = assignment.subjectIds.filter((id) => !offered.has(id));
      if (invalid.length > 0) {
        throw new BadRequestException('One or more subjects are not offered to this class');
      }
    }

    const bulkOperationId = this.generateOperationId();
    let assignedSubjectCount = 0;
    const chunkSize = 40;
    for (let i = 0; i < normalized.length; i += chunkSize) {
      const chunk = normalized.slice(i, i + chunkSize);
      await this.prisma.$transaction(async (tx) => {
        for (const assignment of chunk) {
          const student = await tx.student.findUnique({ where: { id: assignment.studentId } });
          if (!student || student.schoolId !== schoolId || student.deletedAt) {
            throw new NotFoundException('Student not found in this school');
          }
          const inClass = student.classId === classId || Boolean(await tx.enrollment.findFirst({
            where: { studentId: student.id, classId, schoolId, status: 'ACTIVE', ...(resolvedYearId ? { academicYearId: resolvedYearId } : {}) },
            select: { id: true },
          }));
          if (!inClass) throw new BadRequestException('Student is not actively enrolled in the selected class');

          const existingRows = await tx.studentSubject.findMany({
            where: { schoolId, studentId: student.id, classId, academicYearKey: resolvedYearId ?? '' },
          });
          const plan = this.buildPlan({
            existingRows,
            configs: config.items,
            optionalMode: 'SET',
            optionalSubjectIds: assignment.subjectIds,
            source: 'OPTIONAL',
          });
          await this.applyPlan(tx, {
            schoolId,
            studentId: student.id,
            classId,
            academicYearId: resolvedYearId,
            existingRows,
            plan,
            changeType: 'BULK_ASSIGN',
            actor,
            reason: 'Bulk subject assignment',
            bulkOperationId,
          });
          assignedSubjectCount += plan.desired.size;
        }
      }, { timeout: 120000 });
    }

    return {
      studentCount: normalized.length,
      assignedSubjectCount,
      bulkOperationId,
    };
  }

  // ---------------------------------------------------------------------------
  // Advanced bulk operations with preview
  // ---------------------------------------------------------------------------

  async bulkOperation(
    classId: string,
    schoolId: string,
    payload: {
      operation:
        | 'SET_OPTIONAL'
        | 'ADD_OPTIONAL'
        | 'REMOVE_OPTIONAL'
        | 'CLEAR_OPTIONAL'
        | 'COPY_FROM_STUDENT'
        | 'RECONCILE_COMPULSORY';
      studentIds?: string[];
      subjectIds?: string[];
      sourceStudentId?: string;
      academicYearId?: string;
      reason?: string;
      dryRun?: boolean;
    },
    actor?: AssignmentActor,
  ) {
    const allowedOperations = [
      'SET_OPTIONAL',
      'ADD_OPTIONAL',
      'REMOVE_OPTIONAL',
      'CLEAR_OPTIONAL',
      'COPY_FROM_STUDENT',
      'RECONCILE_COMPULSORY',
    ];
    if (!allowedOperations.includes(payload.operation)) {
      throw new BadRequestException('Unsupported bulk subject operation');
    }

    const resolvedYearId = await this.resolveAcademicYearId(schoolId, payload.academicYearId);
    const config = await this.getClassSubjectConfig(classId, schoolId, resolvedYearId ?? undefined);
    const offeredOptional = new Set(config.optional.map((item) => item.subjectId));
    const offeredCompulsory = new Set(config.compulsory.map((item) => item.subjectId));
    const offered = new Set([...offeredOptional, ...offeredCompulsory]);

    const requestedSubjectIds = Array.from(new Set(payload.subjectIds || []));
    if (payload.operation === 'ADD_OPTIONAL' || payload.operation === 'SET_OPTIONAL') {
      const invalid = requestedSubjectIds.filter((id) => !offeredOptional.has(id));
      if (invalid.length > 0) {
        throw new BadRequestException('Only optional subjects offered to this class can be selected');
      }
    }
    if (payload.operation === 'REMOVE_OPTIONAL') {
      const compulsory = requestedSubjectIds.filter((id) => offeredCompulsory.has(id));
      if (compulsory.length > 0) {
        throw new ForbiddenException('Compulsory subjects cannot be removed through optional bulk removal');
      }
      const invalid = requestedSubjectIds.filter((id) => !offeredOptional.has(id));
      if (invalid.length > 0) throw new BadRequestException('Subject is not an optional subject for this class');
    }
    if ((payload.operation === 'SET_OPTIONAL' || payload.operation === 'ADD_OPTIONAL' || payload.operation === 'REMOVE_OPTIONAL') && requestedSubjectIds.length === 0) {
      throw new BadRequestException('At least one subject must be selected');
    }

    let sourceOptionalIds: string[] = [];
    if (payload.operation === 'COPY_FROM_STUDENT') {
      if (!payload.sourceStudentId) throw new BadRequestException('sourceStudentId is required');
      const sourceStudent = await this.prisma.student.findUnique({
        where: { id: payload.sourceStudentId },
        select: { id: true, schoolId: true, classId: true, deletedAt: true },
      });
      if (!sourceStudent || sourceStudent.schoolId !== schoolId || sourceStudent.deletedAt) {
        throw new BadRequestException('Source student does not belong to this school');
      }
      const sourceInClass = sourceStudent.classId === classId || Boolean(await this.prisma.enrollment.findFirst({
        where: {
          studentId: sourceStudent.id,
          classId,
          schoolId,
          status: 'ACTIVE',
          ...(resolvedYearId ? { academicYearId: resolvedYearId } : {}),
        },
        select: { id: true },
      }));
      if (!sourceInClass) throw new BadRequestException('Source student is not actively enrolled in this class');
      const sourceRows = await this.prisma.studentSubject.findMany({
        where: {
          schoolId,
          studentId: payload.sourceStudentId,
          classId,
          isActive: true,
          ...(resolvedYearId ? { academicYearKey: resolvedYearId } : {}),
        },
        select: { subjectId: true },
      });
      sourceOptionalIds = sourceRows.map((row) => row.subjectId).filter((id) => offeredOptional.has(id));
    }

    const studentIds = Array.from(new Set(payload.studentIds || []));
    if (studentIds.length === 0) throw new BadRequestException('Select at least one student');

    const students = await this.prisma.student.findMany({
      where: { id: { in: studentIds }, schoolId, deletedAt: null },
      select: { id: true, firstName: true, lastName: true, admissionNumber: true, classId: true },
    });
    if (students.length !== studentIds.length) {
      throw new BadRequestException('One or more selected students do not belong to this school');
    }

    const enrolledRows = await this.prisma.enrollment.findMany({
      where: {
        studentId: { in: studentIds },
        classId,
        schoolId,
        status: 'ACTIVE',
        ...(resolvedYearId ? { academicYearId: resolvedYearId } : {}),
      },
      select: { studentId: true },
    });
    const enrolledStudentIds = new Set(enrolledRows.map((row) => row.studentId));
    const existingRows = await this.prisma.studentSubject.findMany({
      where: {
        schoolId,
        classId,
        studentId: { in: studentIds },
        academicYearKey: resolvedYearId ?? '',
      },
      include: { subject: { select: { name: true, code: true } } },
    });
    const existingRowsByStudent = new Map<string, any[]>();
    for (const row of existingRows) {
      const rows = existingRowsByStudent.get(row.studentId) || [];
      rows.push(row);
      existingRowsByStudent.set(row.studentId, rows);
    }

    const bulkOperationId = this.generateOperationId();
    const previews: any[] = [];
    for (const student of students) {
      const inClass = student.classId === classId || enrolledStudentIds.has(student.id);
      if (!inClass) {
        previews.push({
          studentId: student.id,
          studentName: `${student.firstName} ${student.lastName}`,
          admissionNumber: student.admissionNumber,
          skipped: true,
          skipReason: 'Student is not actively enrolled in this class',
          changes: [],
        });
        continue;
      }
      const studentRows = existingRowsByStudent.get(student.id) || [];

      const operation = payload.operation;
      const optionalMode: OptionalMode =
        operation === 'ADD_OPTIONAL' ? 'ADD'
          : operation === 'REMOVE_OPTIONAL' ? 'REMOVE'
            : operation === 'RECONCILE_COMPULSORY' ? 'KEEP'
              : 'SET';
      const optionalSubjectIds =
        operation === 'COPY_FROM_STUDENT' ? sourceOptionalIds
          : operation === 'CLEAR_OPTIONAL' || operation === 'RECONCILE_COMPULSORY' ? []
            : requestedSubjectIds;
      const source = 'OPTIONAL';

      const plan = this.buildPlan({
        existingRows: studentRows,
        configs: config.items,
        optionalMode,
        optionalSubjectIds,
        source,
      });
      previews.push({
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`,
        admissionNumber: student.admissionNumber,
         before: studentRows.filter((r) => r.isActive).map((r) => ({ subjectId: r.subjectId, name: r.subject?.name, isCompulsory: r.isCompulsory })),
        after: Array.from(plan.desired.entries()).map(([subjectId, meta]) => ({
          subjectId,
          name: config.items.find((c) => c.subjectId === subjectId)?.subject?.name
             ?? studentRows.find((r) => r.subjectId === subjectId)?.subject?.name,
          isCompulsory: meta.isCompulsory,
        })),
        changes: plan.changes,
      });
    }

    if (payload.dryRun === true) {
      return {
        dryRun: true,
        operation: payload.operation,
        bulkOperationId,
        academicYearId: resolvedYearId,
        selectedStudents: students.length,
        affectedStudents: previews.filter((p) => p.changes?.length > 0).length,
        previews,
      };
    }

    const affected = previews.filter((p) => !p.skipped && p.changes?.length > 0);
    const chunkSize = 40;
    for (let i = 0; i < affected.length; i += chunkSize) {
      const chunk = affected.slice(i, i + chunkSize);
      await this.prisma.$transaction(async (tx) => {
        const currentRows = await tx.studentSubject.findMany({
          where: {
            schoolId,
            classId,
            studentId: { in: chunk.map((item) => item.studentId) },
            academicYearKey: resolvedYearId ?? '',
          },
        });
        const currentRowsByStudent = new Map<string, any[]>();
        for (const row of currentRows) {
          const rows = currentRowsByStudent.get(row.studentId) || [];
          rows.push(row);
          currentRowsByStudent.set(row.studentId, rows);
        }
        for (const item of chunk) {
          const existingRows = currentRowsByStudent.get(item.studentId) || [];
          const operation = payload.operation;
          const optionalMode: OptionalMode =
            operation === 'ADD_OPTIONAL' ? 'ADD'
              : operation === 'REMOVE_OPTIONAL' ? 'REMOVE'
                : operation === 'RECONCILE_COMPULSORY' ? 'KEEP'
                  : 'SET';
          const optionalSubjectIds =
            operation === 'COPY_FROM_STUDENT' ? sourceOptionalIds
              : operation === 'CLEAR_OPTIONAL' || operation === 'RECONCILE_COMPULSORY' ? []
                : requestedSubjectIds;
          const plan = this.buildPlan({
            existingRows,
            configs: config.items,
            optionalMode,
            optionalSubjectIds,
            source: 'OPTIONAL',
          });
          await this.applyPlan(tx, {
            schoolId,
            studentId: item.studentId,
            classId,
            academicYearId: resolvedYearId,
            existingRows,
            plan,
            changeType: `BULK_${operation}`,
            actor,
            reason: payload.reason || `Bulk operation ${operation}`,
            bulkOperationId,
          });
        }
      }, { maxWait: 60000, timeout: 180000 });
    }

    return {
      dryRun: false,
      operation: payload.operation,
      bulkOperationId,
      academicYearId: resolvedYearId,
      selectedStudents: students.length,
      affectedStudents: affected.filter((p) => p.changes?.length > 0).length,
      skippedStudents: previews.filter((p) => p.skipped).length,
      previews,
    };
  }

  // ---------------------------------------------------------------------------
  // Diagnostics + safe reconciliation
  // ---------------------------------------------------------------------------

  async diagnoseClassAssignments(classId: string, schoolId: string, academicYearId?: string) {
    const classEntity = await this.assertClassInSchool(classId, schoolId);
    const resolvedYearId = await this.resolveAcademicYearId(schoolId, academicYearId);
    const config = await this.getClassSubjectConfig(classId, schoolId, resolvedYearId ?? undefined);
    const students = await this.loadClassStudents(classId, schoolId, resolvedYearId);
    const studentIds = students.map((s) => s.id);

    const rows = studentIds.length > 0
      ? await this.prisma.studentSubject.findMany({
          where: {
            schoolId,
            classId,
            studentId: { in: studentIds },
            isActive: true,
            ...(resolvedYearId ? { academicYearKey: resolvedYearId } : {}),
          },
          include: { subject: { select: { id: true, name: true, code: true } } },
        })
      : [];
    const rowsByStudent = new Map<string, any[]>();
    for (const row of rows) {
      if (!rowsByStudent.has(row.studentId)) rowsByStudent.set(row.studentId, []);
      rowsByStudent.get(row.studentId).push(row);
    }

    const offered = new Set(config.items.filter((c) => c.isActive !== false).map((c) => c.subjectId));
    const compulsory = new Set(config.compulsory.map((c) => c.subjectId));
    const items = students.map((student) => {
      const studentRows = rowsByStudent.get(student.id) ?? [];
      const activeBySubject = new Map<string, any[]>();
      for (const row of studentRows) {
        if (!activeBySubject.has(row.subjectId)) activeBySubject.set(row.subjectId, []);
        activeBySubject.get(row.subjectId).push(row);
      }
      const uniqueIds = Array.from(activeBySubject.keys());
      const duplicateSubjectIds = uniqueIds.filter((id) => activeBySubject.get(id).length > 1);
      const specialOptionalIds = uniqueIds.filter(
        (id) =>
          !offered.has(id) &&
          activeBySubject.get(id).some((row) => row.source === SPECIAL_OPTIONAL_SOURCE),
      );
      const specialIdSet = new Set(specialOptionalIds);
      const notOffered = uniqueIds.filter((id) => !offered.has(id) && !specialIdSet.has(id));
      const missingCompulsory = Array.from(compulsory).filter((id) => !activeBySubject.has(id));
      const legacy = uniqueIds.filter((id) => {
        const source = activeBySubject.get(id)[0]?.source;
        return source === 'LEGACY' || (!offered.has(id) && !specialIdSet.has(id));
      });
      return {
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`,
        admissionNumber: student.admissionNumber,
        classId,
        className: classEntity.name,
        academicYearId: resolvedYearId,
        existingSubjectIds: uniqueIds,
        existingSubjects: uniqueIds.map((id) => ({
          subjectId: id,
          name: activeBySubject.get(id)[0]?.subject?.name,
          count: activeBySubject.get(id).length,
          source: activeBySubject.get(id)[0]?.source,
          isSpecialOptional: specialIdSet.has(id),
        })),
        uniqueSubjectCount: uniqueIds.length,
        duplicateSubjectIds,
        compulsoryAssigned: uniqueIds.filter((id) => compulsory.has(id)),
        optionalAssigned: uniqueIds.filter((id) => offered.has(id) && !compulsory.has(id)),
        notOfferedSubjectIds: notOffered,
        specialOptionalSubjectIds: specialOptionalIds,
        legacySubjectIds: legacy,
        proposedFinalSubjectIds: uniqueIds.filter((id) => offered.has(id) || notOffered.includes(id)),
        proposedAdditions: missingCompulsory,
        proposedRemovals: duplicateSubjectIds,
        missingCompulsorySubjectIds: missingCompulsory,
        requiresReview: notOffered.length > 0,
      };
    });

    return {
      class: { id: classEntity.id, name: classEntity.name },
      academicYearId: resolvedYearId,
      generatedAt: new Date(),
      config: config.totals,
      summary: {
        totalStudents: items.length,
        studentsWithDuplicates: items.filter((i) => i.duplicateSubjectIds.length > 0).length,
        studentsWithMissingCompulsory: items.filter((i) => i.missingCompulsorySubjectIds.length > 0).length,
        studentsWithNotOfferedSubjects: items.filter((i) => i.notOfferedSubjectIds.length > 0).length,
        studentsRequiringReview: items.filter((i) => i.requiresReview).length,
      },
      items,
    };
  }

  async reconcileClass(
    classId: string,
    schoolId: string,
    options: {
      academicYearId?: string;
      addMissingCompulsory?: boolean;
      resolveDuplicates?: boolean;
      removeNotOffered?: boolean;
      studentIds?: string[];
      dryRun?: boolean;
      reason?: string;
    } = {},
    actor?: AssignmentActor,
  ) {
    const resolvedYearId = await this.resolveAcademicYearId(schoolId, options.academicYearId);
    const config = await this.getClassSubjectConfig(classId, schoolId, resolvedYearId ?? undefined);
    const students = await this.loadClassStudents(classId, schoolId, resolvedYearId);
    const studentIdFilter = options.studentIds?.length ? new Set(options.studentIds) : null;
    const targetStudents = students.filter((s) => !studentIdFilter || studentIdFilter.has(s.id));
    const bulkOperationId = this.generateOperationId();
    const addMissingCompulsory = options.addMissingCompulsory !== false;
    const resolveDuplicates = options.resolveDuplicates !== false;
    const removeNotOffered = options.removeNotOffered === true;

    const report: any[] = [];
    for (const student of targetStudents) {
      const existingRows = await this.prisma.studentSubject.findMany({
        where: { schoolId, studentId: student.id, classId, academicYearKey: resolvedYearId ?? '' },
        include: { subject: { select: { name: true, code: true } } },
      });
      const active = existingRows.filter((r) => r.isActive);
      const plan = this.buildPlan({
        existingRows,
        configs: config.items,
        optionalMode: 'KEEP',
        optionalSubjectIds: [],
        source: 'RECONCILIATION',
        preserveLegacy: !removeNotOffered,
        removeNotOffered,
      });
      // Only keep the changes that were explicitly approved.
      const filteredChanges = plan.changes.filter((change) => {
        if (change.action === 'ADD') return addMissingCompulsory && change.isCompulsory;
        if (change.action === 'REACTIVATE') return change.isCompulsory;
        if (change.action === 'DUPLICATE_REMOVE') return resolveDuplicates;
        if (change.action === 'REMOVE') {
          if (removeNotOffered) return true;
          return false;
        }
        return change.action === 'UPDATE';
      });
      const filteredPlan: BuiltPlan = {
        ...plan,
        changes: filteredChanges,
        addSubjectIds: filteredChanges.filter((c) => c.action === 'ADD').map((c) => c.subjectId),
        removeSubjectIds: filteredChanges.filter((c) => c.action === 'REMOVE').map((c) => c.subjectId),
        reactivateSubjectIds: filteredChanges.filter((c) => c.action === 'REACTIVATE').map((c) => c.subjectId),
        duplicateSubjectIds: filteredChanges.filter((c) => c.action === 'DUPLICATE_REMOVE').map((c) => c.subjectId),
      };
      report.push({
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`,
        admissionNumber: student.admissionNumber,
        activeSubjectIds: active.map((r) => r.subjectId),
        changes: filteredChanges,
        requiresReview: plan.notOfferedSubjectIds.length > 0 && !removeNotOffered,
        notOfferedSubjectIds: plan.notOfferedSubjectIds,
      });
      if (options.dryRun === true || filteredChanges.length === 0) continue;

      await this.prisma.$transaction(async (tx) => {
        await this.applyPlan(tx, {
          schoolId,
          studentId: student.id,
          classId,
          academicYearId: resolvedYearId,
          existingRows,
          plan: filteredPlan,
          changeType: 'RECONCILIATION',
          actor,
          reason: options.reason || 'Class subject reconciliation',
          bulkOperationId,
        });
      });
    }

    return {
      dryRun: options.dryRun === true,
      classId,
      academicYearId: resolvedYearId,
      bulkOperationId,
      processedStudents: report.length,
      changedStudents: report.filter((r) => r.changes.length > 0).length,
      reviewStudents: report.filter((r) => r.requiresReview).length,
      report,
    };
  }

  private generateOperationId() {
    return `bulk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }
}
