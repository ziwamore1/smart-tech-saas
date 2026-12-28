import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  getDefaultPermissions,
  hasResultsEntryRole,
  isPublicOnlyRoleSet,
  normalizeRole,
  Permission,
  PERMISSIONS,
  restrictToPublicData,
} from './permission-registry';
import { mapBounded } from '../utils/concurrency.util';

type AccessUser = {
  id: string;
  schoolId?: string;
  roles?: string[];
  isSuperAdmin?: boolean;
};

type ResultsEntryScope = { classId: string; subjectId: string; academicYearId: string };
type ResultsEntryIssue = ResultsEntryScope & { error?: string };

@Injectable()
export class ClassAccessService {
  // This endpoint fans out several reads per class; run classes one at a time
  // instead of queueing every class against the small production pool.
  private completionQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly prisma: PrismaService) {}

  private async runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.completionQueue.then(task, task);
    this.completionQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private roles(user: AccessUser): string[] {
    return (user.roles || []).map(normalizeRole);
  }

  /**
   * Merge roles from the JWT with active school role assignments from the
   * database. This makes access checks resilient to stale or empty JWT roles
   * (provisioned accounts, identity switches, tokens issued before a role was
   * assigned) by always consulting the source of truth for the school context.
   */
  private async effectiveRoles(user: AccessUser): Promise<string[]> {
    const roleNames = new Set(this.roles(user));
    if (user.schoolId) {
      const membership = await this.prisma.schoolUser.findFirst({
        where: { userId: user.id, schoolId: user.schoolId },
        include: { SchoolRoleAssignment: { where: { isActive: true }, select: { role: true } } },
      });
      for (const assignment of membership?.SchoolRoleAssignment || []) {
        roleNames.add(normalizeRole(assignment.role));
      }
    }
    return Array.from(roleNames);
  }

  async getPermissions(user: AccessUser, resolvedRoles?: string[]): Promise<Permission[]> {
    const roles = resolvedRoles ?? await this.effectiveRoles(user);
    const defaults = new Set(getDefaultPermissions(roles));
    if (!user.schoolId) return isPublicOnlyRoleSet(roles) ? restrictToPublicData(Array.from(defaults)) : Array.from(defaults);
    const membership = await this.prisma.schoolUser.findFirst({ where: { userId: user.id, schoolId: user.schoolId } });
    if (!membership) return isPublicOnlyRoleSet(roles) ? restrictToPublicData(Array.from(defaults)) : Array.from(defaults);
    let overrides: Array<{ permission: string; granted: boolean }> = [];
    try {
      overrides = await this.prisma.userPermissionOverride.findMany({
        where: { schoolMembershipId: membership.id },
        select: { permission: true, granted: true },
      });
    } catch (error) {
      // The permission-overrides table may not exist on databases where the
      // migration has not been applied yet. Fall back to role defaults so
      // access checks keep working instead of failing the whole request.
    }
    for (const override of overrides) {
      if (override.granted) defaults.add(override.permission as Permission);
      else defaults.delete(override.permission as Permission);
    }
    const permissions = Array.from(defaults);
    return isPublicOnlyRoleSet(roles) ? restrictToPublicData(permissions) : permissions;
  }

  private async isSchoolAdministrator(user: AccessUser, resolvedRoles?: string[]): Promise<boolean> {
    if (user.isSuperAdmin === true) return true;
    const roles = resolvedRoles ?? await this.effectiveRoles(user);
    return roles.some((role) => ['DIRECTOR', 'DEPUTY DIRECTOR', 'SUPERADMIN'].includes(role));
  }

  private async canEnterResultsAnywhere(user: AccessUser, resolvedRoles?: string[]): Promise<boolean> {
    if (user.isSuperAdmin === true) return true;
    const roles = resolvedRoles ?? await this.effectiveRoles(user);
    return hasResultsEntryRole(roles);
  }

  /**
   * True when the user is permitted to view classes / class students or enter
   * results (either by role defaults or an explicit permission grant).
   */
  async canAccessClasses(user: AccessUser): Promise<boolean> {
    const permissions = await this.getPermissions(user);
    return [
      PERMISSIONS.CLASS_VIEW,
      PERMISSIONS.CLASS_STUDENT_VIEW,
      PERMISSIONS.RESULTS_VIEW,
      PERMISSIONS.RESULTS_ENTER,
    ].some((permission) => permissions.includes(permission));
  }

  async schoolClasses(user: AccessUser, academicYearId?: string) {
    if (!user.schoolId) return [];
    const where: any = { schoolId: user.schoolId };
    return this.prisma.class.findMany({
      where,
      select: { id: true, name: true, schoolId: true, levelTypeId: true, gradingSystemId: true, levelType: { select: { id: true, name: true } } },
      orderBy: [{ levelTypeId: 'asc' }, { order: 'asc' }],
    });
  }

  async teachingClasses(user: AccessUser, academicYearId?: string) {
    if (!user.schoolId) return [];
    if (await this.canEnterResultsAnywhere(user)) return this.schoolClasses(user, academicYearId);

    const yearFilter = academicYearId ? { academicYearId } : {};
    const delegated = await this.delegatedEntries(user, academicYearId);
    const [subjectAssignments, classAssignments, directClasses] = await Promise.all([
      this.prisma.teachingAssignment.findMany({
        where: { teacherId: user.id, schoolId: user.schoolId, ...yearFilter },
        select: { classId: true },
      }),
      this.prisma.classTeacherAssignment.findMany({
        where: { teacherId: user.id, schoolId: user.schoolId, isActive: true, ...yearFilter },
        select: { classId: true },
      }),
      this.prisma.class.findMany({
        where: { schoolId: user.schoolId, classTeacherId: user.id },
        select: { id: true },
      }),
    ]);
    const ids = Array.from(new Set([
      ...subjectAssignments.map(({ classId }) => classId),
      ...classAssignments.map(({ classId }) => classId),
      ...directClasses.map(({ id }) => id),
      ...delegated.map(({ classId }) => classId),
    ]));
    if (!ids.length) {
      // No assignment rows. Fall back to all school classes when the user is
      // permitted to view classes / class students or enter results, so
      // teachers, class teachers and HODs granted access are not blocked by
      // missing or stale assignments.
      if (await this.canAccessClasses(user)) return this.schoolClasses(user, academicYearId);
      return [];
    }
    return this.prisma.class.findMany({
      where: { schoolId: user.schoolId, id: { in: ids } },
      select: { id: true, name: true, schoolId: true, levelTypeId: true, gradingSystemId: true, levelType: { select: { id: true, name: true } } },
      orderBy: [{ levelTypeId: 'asc' }, { order: 'asc' }],
    });
  }

  async teachingSubjects(user: AccessUser, classId: string, academicYearId?: string) {
    if (!user.schoolId) return [];
    const classEntity = await this.prisma.class.findUnique({
      where: { id: classId },
      select: { id: true, schoolId: true },
    });
    if (!classEntity || classEntity.schoolId !== user.schoolId) {
      throw new NotFoundException('Class not found');
    }
    const yearId = academicYearId || (await this.prisma.academicYear.findFirst({
      where: { schoolId: user.schoolId, isCurrent: true },
      select: { id: true },
    }))?.id;
    if (!yearId) return [];

    const [classSubjects, studentSubjectRows] = await Promise.all([
      this.prisma.classSubject.findMany({
        where: { classId, schoolId: user.schoolId },
        select: { isCore: true, subject: { select: { id: true, name: true, code: true } } },
        orderBy: { subject: { name: 'asc' } },
      }),
      this.prisma.studentSubject.findMany({
        where: {
          classId,
          schoolId: user.schoolId,
          isActive: true,
          OR: [{ academicYearKey: yearId }, { academicYearId: yearId }],
        },
        select: { subjectId: true },
        distinct: ['subjectId'],
      }),
    ]);
    const classSubjectIds = new Set(classSubjects.map(({ subject }) => subject.id));
    const specialSubjectIds = new Set(
      studentSubjectRows.map(({ subjectId }) => subjectId).filter((id) => !classSubjectIds.has(id)),
    );
    let allSubjects: Array<{ id: string; name: string; code: string | null; isSpecial?: boolean; isCompulsory: boolean }> =
      classSubjects.map(({ subject, isCore }) => ({ ...subject, isCompulsory: isCore === true }));
    if (specialSubjectIds.size > 0) {
      const specialSubjects = await this.prisma.subject.findMany({
        where: { id: { in: Array.from(specialSubjectIds) }, schoolId: user.schoolId },
        select: { id: true, name: true, code: true },
        orderBy: { name: 'asc' },
      });
      const existingIds = new Set(allSubjects.map((subject) => subject.id));
      allSubjects = [
        ...allSubjects,
        ...specialSubjects
          .filter((subject) => !existingIds.has(subject.id))
          .map((subject) => ({ ...subject, isSpecial: true, isCompulsory: false })),
      ].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (await this.canEnterResultsAnywhere(user)) return allSubjects;

    const assignments = await this.prisma.teachingAssignment.findMany({
      where: { teacherId: user.id, schoolId: user.schoolId, classId, academicYearId: yearId },
      select: { subjectId: true },
    });
    const assignedIds = new Set(assignments.map(({ subjectId }) => subjectId));
    const delegated = await this.delegatedEntries(user, yearId, classId);
    const delegatedIds = new Set(delegated.map(({ subjectId }) => subjectId));
    const directEntryIds = await this.directEntrySubjectIds(classId, yearId);
    const hasClassAccess = await this.hasClassLevelAccess(user, classId, yearId);
    if (!hasClassAccess) {
      const anyAssignment = await this.prisma.teachingAssignment.findFirst({
        where: { teacherId: user.id, schoolId: user.schoolId, academicYearId: yearId },
        select: { id: true },
      });
      if (!anyAssignment && (await this.canAccessClasses(user))) {
        return allSubjects;
      }
      return [];
    }
    return allSubjects.filter((subject) =>
      assignedIds.has(subject.id) ||
      delegatedIds.has(subject.id) ||
      directEntryIds.has(subject.id) ||
      specialSubjectIds.has(subject.id),
    );
  }

  private async directEntrySubjectIds(classId: string, academicYearId: string): Promise<Set<string>> {
    const [classSubjects, studentSubjects, weighted] = await Promise.all([
      this.prisma.classSubject.findMany({ where: { classId }, select: { subjectId: true } }),
      this.prisma.studentSubject.findMany({
        where: {
          classId,
          isActive: true,
          OR: [{ academicYearKey: academicYearId }, { academicYearId }],
        },
        select: { subjectId: true },
        distinct: ['subjectId'],
      }),
      this.prisma.termAssessmentConfiguration.findMany({
        where: { classId, term: { academicYearId } },
        select: { subjectId: true },
        distinct: ['subjectId'],
      }),
    ]);
    const weightedIds = new Set(weighted.map(({ subjectId }) => subjectId));
    const candidateIds = new Set([
      ...classSubjects.map(({ subjectId }) => subjectId),
      ...studentSubjects.map(({ subjectId }) => subjectId),
    ]);
    return new Set(Array.from(candidateIds).filter((id) => !weightedIds.has(id)));
  }

  private async isSpecialSubjectForClass(
    classId: string,
    subjectId: string,
    academicYearId: string,
    schoolId?: string,
  ): Promise<boolean> {
    const offered = await this.prisma.classSubject.findFirst({
      where: { classId, subjectId },
      select: { id: true },
    });
    if (offered) return false;
    const assigned = await this.prisma.studentSubject.findFirst({
      where: {
        classId,
        subjectId,
        isActive: true,
        ...(schoolId ? { schoolId } : {}),
        OR: [{ academicYearKey: academicYearId }, { academicYearId }],
      },
      select: { id: true },
    });
    return Boolean(assigned);
  }

  private async hasClassLevelAccess(
    user: AccessUser,
    classId: string,
    academicYearId: string,
    resolvedRoles?: string[],
  ): Promise<boolean> {
    if (await this.canEnterResultsAnywhere(user, resolvedRoles)) return true;
    const [subjectAssignment, classAssignment, directClass, delegated] = await Promise.all([
      this.prisma.teachingAssignment.findFirst({
        where: { teacherId: user.id, schoolId: user.schoolId, classId, academicYearId },
        select: { id: true },
      }),
      this.prisma.classTeacherAssignment.findFirst({
        where: { teacherId: user.id, schoolId: user.schoolId, classId, academicYearId, isActive: true },
        select: { id: true },
      }),
      this.prisma.class.findFirst({
        where: { id: classId, schoolId: user.schoolId, classTeacherId: user.id },
        select: { id: true },
      }),
      this.delegatedEntries(user, academicYearId, classId),
    ]);
    return !!(subjectAssignment || classAssignment || directClass || delegated.length > 0);
  }

  private dedupeScopes(entries: ResultsEntryScope[]): ResultsEntryScope[] {
    const seen = new Set<string>();
    return entries.filter((entry) => {
      const key = `${entry.classId}::${entry.subjectId}::${entry.academicYearId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /**
   * Validate a whole score-entry batch with a fixed number of queries instead
   * of resolving roles, permissions and assignments once per score.
   */
  async checkResultsEntryAccessBatch(
    user: AccessUser,
    entries: ResultsEntryScope[],
  ): Promise<ResultsEntryIssue[]> {
    const scopes = this.dedupeScopes(entries);
    if (!scopes.length) return [];
    const withError = (error: string): ResultsEntryIssue[] => scopes.map(scope => ({ ...scope, error }));

    if (!user.schoolId) return withError('No school context is active');

    const roles = await this.effectiveRoles(user);
    if (isPublicOnlyRoleSet(roles)) {
      return withError('Non-teaching staff cannot access student results.');
    }

    const [classes, subjects, years] = await Promise.all([
      this.prisma.class.findMany({
        where: { id: { in: scopes.map(scope => scope.classId) }, schoolId: user.schoolId },
        select: { id: true },
      }),
      this.prisma.subject.findMany({
        where: { id: { in: scopes.map(scope => scope.subjectId) }, schoolId: user.schoolId },
        select: { id: true },
      }),
      this.prisma.academicYear.findMany({
        where: { id: { in: scopes.map(scope => scope.academicYearId) }, schoolId: user.schoolId },
        select: { id: true },
      }),
    ]);

    const classIds = new Set(classes.map(({ id }) => id));
    const subjectIds = new Set(subjects.map(({ id }) => id));
    const yearIds = new Set(years.map(({ id }) => id));
    const scopeIssues: ResultsEntryIssue[] = [];
    for (const scope of scopes) {
      if (!classIds.has(scope.classId)) {
        scopeIssues.push({ ...scope, error: 'This class belongs to a different school' });
      } else if (!subjectIds.has(scope.subjectId)) {
        scopeIssues.push({ ...scope, error: 'This subject belongs to a different school' });
      } else if (!yearIds.has(scope.academicYearId)) {
        scopeIssues.push({ ...scope, error: 'Invalid academic year' });
      }
    }
    if (scopeIssues.length) return scopeIssues;

    // Teachers (and school leaders) may enter results anywhere in their own
    // school. This also avoids an assignment lookup for every class/subject.
    if (await this.canEnterResultsAnywhere(user, roles)) return [];

    const issues = await mapBounded(scopes, async (scope) => {
      try {
        await this.assertRestrictedResultsEntry(user, roles, scope);
        return null;
      } catch (error: any) {
        return { ...scope, error: error.message } as ResultsEntryIssue;
      }
    }, 8);
    return issues.filter(Boolean) as ResultsEntryIssue[];
  }

  async assertCanEnterResultsBatch(user: AccessUser, entries: ResultsEntryScope[]) {
    const issues = await this.checkResultsEntryAccessBatch(user, entries);
    if (issues.length) throw new ForbiddenException(issues[0].error);
    return true;
  }

  async assertCanEnterResults(user: AccessUser, classId: string, subjectId: string, academicYearId: string) {
    return this.assertCanEnterResultsBatch(user, [{ classId, subjectId, academicYearId }]);
  }

  private async assertRestrictedResultsEntry(
    user: AccessUser,
    roles: string[],
    scope: ResultsEntryScope,
  ): Promise<boolean> {
    const { classId, subjectId, academicYearId } = scope;

    const subjectAssignment = await this.prisma.teachingAssignment.findFirst({
      where: { teacherId: user.id, schoolId: user.schoolId, classId, subjectId, academicYearId },
    });
    if (subjectAssignment) return true;

    if ((await this.delegatedEntries(user, academicYearId, classId, subjectId, roles)).length > 0) return true;

    const permissions = await this.getPermissions(user, roles);
    if (!permissions.includes(PERMISSIONS.RESULTS_ENTER)) {
      throw new ForbiddenException('You do not have permission to enter results. Contact the Director to request access for this class and subject.');
    }

    const directEntryIds = await this.directEntrySubjectIds(classId, academicYearId);
    if (directEntryIds.has(subjectId) && (await this.hasClassLevelAccess(user, classId, academicYearId, roles))) return true;
    if (
      (await this.isSpecialSubjectForClass(classId, subjectId, academicYearId, user.schoolId)) &&
      (await this.hasClassLevelAccess(user, classId, academicYearId, roles))
    ) {
      return true;
    }

    const anyAssignment = await this.prisma.teachingAssignment.findFirst({
      where: { teacherId: user.id, schoolId: user.schoolId, academicYearId },
      select: { id: true },
    });
    if (!anyAssignment) return true;

    throw new ForbiddenException('You are not assigned to enter results for this class and subject');
  }

  async assertCanEnterAssessmentScore(
    user: AccessUser,
    studentId: string,
    assessmentTypeId: string,
  ) {
    const assessment = await this.prisma.assessmentType.findUnique({
      where: { id: assessmentTypeId },
      select: { subjectId: true, termId: true, schoolId: true, term: { select: { academicYearId: true } } },
    });
    if (!assessment || assessment.schoolId !== user.schoolId) {
      throw new ForbiddenException('Assessment does not belong to this school');
    }
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId,
        schoolId: user.schoolId,
        academicYearId: assessment.term.academicYearId,
        status: 'ACTIVE',
        student: { status: 'ACTIVE' },
      },
      select: { classId: true },
    });
    if (!enrollment) throw new ForbiddenException('Student is not enrolled in this academic year');
    return this.assertCanEnterResults(user, enrollment.classId, assessment.subjectId, assessment.term.academicYearId);
  }

  async assertCanEnterAssessmentScoresBatch(
    user: AccessUser,
    entries: Array<{ studentId: string; assessmentTypeId: string }>,
  ) {
    if (!user.schoolId || !entries.length) return true;

    const assessmentTypeIds = [...new Set(entries.map(entry => entry.assessmentTypeId))];
    const studentIds = [...new Set(entries.map(entry => entry.studentId))];
    const [assessmentTypes, enrollments] = await Promise.all([
      this.prisma.assessmentType.findMany({
        where: { id: { in: assessmentTypeIds }, schoolId: user.schoolId },
        select: {
          id: true,
          subjectId: true,
          termId: true,
          schoolId: true,
          term: { select: { academicYearId: true } },
        },
      }),
      this.prisma.enrollment.findMany({
        where: {
          studentId: { in: studentIds },
          schoolId: user.schoolId,
          status: 'ACTIVE',
          student: { status: 'ACTIVE' },
        },
        select: { studentId: true, classId: true, academicYearId: true },
      }),
    ]);

    const typeMap = new Map(assessmentTypes.map(type => [type.id, type]));
    const enrollmentMap = new Map(
      enrollments.map(enrollment => [`${enrollment.studentId}::${enrollment.academicYearId}`, enrollment.classId]),
    );
    const scopes: ResultsEntryScope[] = [];
    for (const entry of entries) {
      const assessmentType = typeMap.get(entry.assessmentTypeId);
      if (!assessmentType || assessmentType.schoolId !== user.schoolId) {
        throw new ForbiddenException('Assessment does not belong to this school');
      }
      const classId = enrollmentMap.get(`${entry.studentId}::${assessmentType.term.academicYearId}`);
      if (!classId) throw new ForbiddenException('Student is not enrolled in this academic year');
      scopes.push({
        classId,
        subjectId: assessmentType.subjectId,
        academicYearId: assessmentType.term.academicYearId,
      });
    }

    return this.assertCanEnterResultsBatch(user, scopes);
  }

  async diagnose(user: AccessUser, academicYearId?: string) {
    const [schoolClasses, assignedClasses] = await Promise.all([
      this.schoolClasses(user, academicYearId),
      this.teachingClasses(user, academicYearId),
    ]);
    return {
      schoolId: user.schoolId,
      roles: user.roles || [],
      permissions: await this.getPermissions(user),
      schoolClasses,
      assignedClasses,
      academicYearId: academicYearId || null,
    };
  }

  async liveResults(user: AccessUser, termId?: string) {
    if (!user.schoolId) throw new ForbiddenException('No school context is active');

    const activityKey = (studentId: string, subjectId: string, resultTermId: string) =>
      `${studentId}:${subjectId}:${resultTermId}`;

    const computedRows = await this.prisma.computedResult.findMany({
      where: {
        schoolId: user.schoolId,
        ...(termId ? { termId } : {}),
        OR: [
          { finalPercentage: { not: null } },
          { totalRawScore: { not: null } },
          { isAbsent: true },
        ],
        student: { status: 'ACTIVE' },
      },
      orderBy: [{ updatedAt: 'desc' }, { computedAt: 'desc' }],
      take: 100,
      include: {
        subject: { select: { id: true, name: true, code: true } },
        student: { select: { id: true, firstName: true, lastName: true } },
        term: { select: { id: true, name: true, academicYearId: true } },
        class: { select: { id: true, name: true } },
      },
    });
    const seenComputedKeys = new Set<string>();
    const computed = computedRows.filter((result) => {
      const key = activityKey(result.studentId, result.subjectId, result.termId);
      if (seenComputedKeys.has(key)) return false;
      seenComputedKeys.add(key);
      return true;
    });

    const legacyPairFilters = computed.map((result) => ({
      studentId: result.studentId,
      subjectId: result.subjectId,
      termId: result.termId,
    }));
    const results = await this.prisma.result.findMany({
      where: {
        schoolId: user.schoolId,
        ...(termId ? { termId } : {}),
        ...(legacyPairFilters.length > 0 ? { OR: legacyPairFilters } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        subject: { select: { id: true, name: true, code: true } },
        student: { select: { id: true, firstName: true, lastName: true } },
        term: { select: { id: true, name: true, academicYearId: true } },
      },
    });

    const componentResults = await this.prisma.studentAssessmentResult.findMany({
      where: {
        ...(termId ? { termId } : {}),
        OR: [{ rawScore: { not: null } }, { isAbsent: true }],
        class: { schoolId: user.schoolId },
        student: { status: 'ACTIVE' },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: {
        subject: { select: { id: true, name: true, code: true } },
        student: { select: { id: true, firstName: true, lastName: true } },
        term: { select: { id: true, name: true, academicYearId: true } },
        class: { select: { id: true, name: true } },
        assessmentDef: { select: { name: true, code: true } },
      },
    });

    const legacyStudentIds = [...new Set(results.map((result) => result.studentId))];
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        schoolId: user.schoolId,
        studentId: { in: legacyStudentIds },
        ...(termId
          ? { academicYearId: computed[0]?.term?.academicYearId || results[0]?.term?.academicYearId }
          : {}),
      },
      select: { studentId: true, class: { select: { id: true, name: true } } },
    });
    const classes = new Map(enrollments.map((enrollment) => [enrollment.studentId, enrollment.class]));

    const teacherByKey = new Map<string, any>();
    for (const result of results) {
      const key = activityKey(result.studentId, result.subjectId, result.termId);
      if (!teacherByKey.has(key)) teacherByKey.set(key, result.teacher);
    }
    const componentByKey = new Map<string, any>();
    for (const result of componentResults) {
      const key = activityKey(result.studentId, result.subjectId, result.termId);
      if (!componentByKey.has(key)) componentByKey.set(key, result);
    }
    const enteredByIds = [...new Set(componentResults.map((result) => result.enteredBy))];
    const enteredByUsers = await this.prisma.user.findMany({
      where: { id: { in: enteredByIds } },
      select: { id: true, firstName: true, lastName: true },
    });
    const enteredByMap = new Map(enteredByUsers.map((teacher) => [teacher.id, teacher]));
    for (const result of componentResults) {
      const key = activityKey(result.studentId, result.subjectId, result.termId);
      if (!teacherByKey.has(key)) teacherByKey.set(key, enteredByMap.get(result.enteredBy) || null);
    }

    const computedActivities = computed.map((result) => {
      const key = activityKey(result.studentId, result.subjectId, result.termId);
      const teacher = teacherByKey.get(key) || null;
      return {
        id: result.id,
        studentId: result.studentId,
        subjectId: result.subjectId,
        termId: result.termId,
        classId: result.classId,
        examType: result.examType,
        score: result.isAbsent ? null : (result.finalPercentage ?? result.totalRawScore),
        isAbsent: result.isAbsent,
        timestamp: result.updatedAt ?? result.computedAt ?? result.createdAt,
        teacher,
        teacherId: teacher?.id || null,
        teacherName: teacher ? `${teacher.firstName} ${teacher.lastName}`.trim() : undefined,
        subject: result.subject,
        student: result.student,
        term: result.term,
        class: result.class,
        assessmentDef: componentByKey.get(key)?.assessmentDef || undefined,
      };
    });

    const seenKeys = new Set(computedActivities.map((activity) =>
      activityKey(activity.studentId, activity.subjectId, activity.termId)));
    const legacyActivities = results
      .filter((result) => {
        const key = activityKey(result.studentId, result.subjectId, result.termId);
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      })
      .map((result) => ({
        id: result.id,
        studentId: result.studentId,
        subjectId: result.subjectId,
        termId: result.termId,
        score: result.score,
        timestamp: result.createdAt,
        teacher: result.teacher,
        teacherId: result.teacher?.id || null,
        teacherName: result.teacher ? `${result.teacher.firstName} ${result.teacher.lastName}`.trim() : undefined,
        subject: result.subject,
        student: result.student,
        term: result.term,
        class: classes.get(result.studentId) || null,
      }));

    const componentActivities = componentResults
      .filter((result) => {
        const key = activityKey(result.studentId, result.subjectId, result.termId);
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      })
      .map((result) => {
        const teacher = teacherByKey.get(activityKey(result.studentId, result.subjectId, result.termId)) || null;
        return {
          id: result.id,
          studentId: result.studentId,
          subjectId: result.subjectId,
          termId: result.termId,
          score: result.isAbsent ? null : result.rawScore,
          isAbsent: result.isAbsent,
          timestamp: result.updatedAt ?? result.enteredAt,
          teacher,
          teacherId: teacher?.id || null,
          teacherName: teacher ? `${teacher.firstName} ${teacher.lastName}`.trim() : undefined,
          subject: result.subject,
          student: result.student,
          term: result.term,
          class: result.class,
          assessmentDef: result.assessmentDef,
        };
      });

    return [...computedActivities, ...legacyActivities, ...componentActivities]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 30);
  }

  async resultsCompletion(user: AccessUser, termId?: string) {
    if (!user.schoolId) throw new ForbiddenException('No school context is active');
    const term = termId
      ? await this.prisma.term.findFirst({ where: { id: termId, academicYear: { schoolId: user.schoolId } }, select: { id: true, academicYearId: true } })
      : await this.prisma.term.findFirst({ where: { isCurrent: true, academicYear: { schoolId: user.schoolId } }, select: { id: true, academicYearId: true } });
    if (!term) return [];
    const classes = await this.prisma.class.findMany({
      where: { schoolId: user.schoolId },
      select: { id: true, name: true, classSubjects: { select: { subjectId: true, isCore: true, subject: { select: { id: true, name: true, code: true } } } } },
      orderBy: { name: 'asc' },
    });
    return Promise.all(classes.map((classEntity) => this.runExclusive(async () => {
      const [enrolledStudents, assignedSubjectRows] = await Promise.all([
        this.prisma.enrollment.findMany({
          where: { schoolId: user.schoolId, classId: classEntity.id, academicYearId: term.academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
          select: { studentId: true },
          distinct: ['studentId'],
        }),
        this.prisma.studentSubject.findMany({
          where: {
            schoolId: user.schoolId,
            classId: classEntity.id,
            isActive: true,
            OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }],
          },
          select: { studentId: true, subjectId: true },
          distinct: ['studentId', 'subjectId'],
        }),
      ]);
      let classStudentIds = new Set(enrolledStudents.map((row) => row.studentId));
      if (classStudentIds.size === 0) {
        const fallbackRows = await this.prisma.computedResult.findMany({
          where: { schoolId: user.schoolId, classId: classEntity.id, termId: term.id, OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }], student: { status: 'ACTIVE' } },
          select: { studentId: true },
          distinct: ['studentId'],
        });
        classStudentIds = new Set(fallbackRows.map((row) => row.studentId));
      }
      const effectiveEnrolled = classStudentIds.size;
      const assignedStudentsBySubject = new Map<string, Set<string>>();
      for (const row of assignedSubjectRows) {
        if (!assignedStudentsBySubject.has(row.subjectId)) assignedStudentsBySubject.set(row.subjectId, new Set());
        assignedStudentsBySubject.get(row.subjectId)!.add(row.studentId);
      }
      const hasExplicitAssignments = assignedSubjectRows.length > 0;
      const subjects = await Promise.all(classEntity.classSubjects.map(async ({ subjectId, isCore, subject }) => {
        const assignedStudents = assignedStudentsBySubject.get(subjectId);
        const isOptional = isCore === false;
        const expectedStudentIds = isOptional && hasExplicitAssignments
          ? new Set([...classStudentIds].filter((studentId) => assignedStudents?.has(studentId)))
          : classStudentIds;
        const expectedCount = expectedStudentIds.size;
        const [entered, componentEntered, computedEntered] = await Promise.all([
          this.prisma.result.findMany({ where: { schoolId: user.schoolId, termId: term.id, subjectId, student: { status: 'ACTIVE', enrollments: { some: { classId: classEntity.id, academicYearId: term.academicYearId, status: 'ACTIVE' } } } }, select: { studentId: true }, distinct: ['studentId'] }),
          this.prisma.studentAssessmentResult.findMany({ where: { classId: classEntity.id, termId: term.id, subjectId, student: { status: 'ACTIVE' }, OR: [{ rawScore: { not: null } }, { isAbsent: true }] }, select: { studentId: true }, distinct: ['studentId'] }),
          this.prisma.computedResult.findMany({ where: { classId: classEntity.id, termId, subjectId, OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }], student: { status: 'ACTIVE' } }, select: { studentId: true }, distinct: ['studentId'] }),
        ]);
        const enteredStudentIds = new Set([...entered, ...componentEntered, ...computedEntered]
          .map((row) => row.studentId)
          .filter((studentId) => expectedStudentIds.has(studentId)));
        const enteredCount = enteredStudentIds.size;
        const complete = expectedCount > 0
          ? enteredCount >= expectedCount
          : (isOptional && hasExplicitAssignments);
        return { ...subject, enteredCount, totalStudents: expectedCount, completionRate: expectedCount ? Math.round((enteredCount / expectedCount) * 100) : (complete ? 100 : 0), complete };
      }));
      const completeSubjects = subjects.filter((subject) => subject.complete).length;
      return { classId: classEntity.id, className: classEntity.name, totalStudents: effectiveEnrolled, totalSubjects: subjects.length, completeSubjects, completionRate: subjects.length ? Math.round((subjects.reduce((sum, subject) => sum + subject.completionRate, 0) / subjects.length)) : 0, complete: subjects.length > 0 && completeSubjects === subjects.length, subjects };
    })));
  }

  async resultsEntryProgress(user: AccessUser, termId?: string) {
    if (!user.schoolId) throw new ForbiddenException('No school context is active');
    if (!(await this.canAccessClasses(user))) throw new ForbiddenException('You do not have permission to view results entry progress');

    const examTypes = ['MID_TERM', 'END_TERM'] as const;
    type ExamTypeKey = (typeof examTypes)[number];
    const emptyExam = (examType: ExamTypeKey) => ({
      examType,
      totalStudents: 0,
      totalSubjects: 0,
      completeSubjects: 0,
      completionRate: 0,
      complete: false,
      subjects: [] as Array<{
        subjectId: string;
        subjectName: string;
        subjectCode: string | null;
        enteredCount: number;
        totalStudents: number;
        unenteredCount: number;
        completionRate: number;
        complete: boolean;
        teachers: Array<{ id: string; name: string }>;
      }>,
      outstandingTeachers: [] as Array<{
        id: string;
        name: string;
        pendingSubjects: number;
        enteredCount: number;
        totalExpected: number;
        completionRate: number;
        subjects: Array<{ subjectId: string; subjectName: string; enteredCount: number; totalStudents: number; completionRate: number }>;
      }>,
    });
    const emptySummary = (examType: ExamTypeKey) => ({
      examType,
      totalClasses: 0,
      completeClasses: 0,
      totalSubjects: 0,
      completeSubjects: 0,
      completionRate: 0,
      complete: false,
    });
    const emptyPayload = {
      termId: null,
      termName: null,
      academicYearId: null,
      generatedAt: new Date().toISOString(),
      examTypes: [...examTypes],
      classes: [],
      summary: Object.fromEntries(examTypes.map((examType) => [examType, emptySummary(examType)])),
    };

    const term = termId
      ? await this.prisma.term.findFirst({
          where: { id: termId, academicYear: { schoolId: user.schoolId } },
          select: { id: true, name: true, academicYearId: true },
        })
      : await this.prisma.term.findFirst({
          where: { isCurrent: true, academicYear: { schoolId: user.schoolId } },
          select: { id: true, name: true, academicYearId: true },
        });
    if (!term) return emptyPayload;

    const normalizeExam = (value: unknown) => String(value || '').trim().toUpperCase().replace(/[ -]+/g, '_');
    const [classes, enrollments, computedRows, legacyRows, teachingAssignments, assignmentRows, componentRows, configRows] = await Promise.all([
      this.prisma.class.findMany({
        where: { schoolId: user.schoolId },
        select: {
          id: true,
          name: true,
          order: true,
          classTeacher: { select: { id: true, firstName: true, lastName: true } },
          classSubjects: {
            where: { isActive: true, OR: [{ academicYearId: null }, { academicYearId: term.academicYearId }] },
            select: { subjectId: true, isCore: true, subject: { select: { id: true, name: true, code: true } } },
          },
        },
        orderBy: [{ order: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.enrollment.findMany({
        where: { schoolId: user.schoolId, academicYearId: term.academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
        select: { classId: true, studentId: true },
      }),
      this.prisma.computedResult.findMany({
        where: {
          schoolId: user.schoolId,
          termId: term.id,
          examType: { in: [...examTypes] },
          OR: [{ finalPercentage: { not: null } }, { totalRawScore: { not: null } }, { isAbsent: true }],
          student: { status: 'ACTIVE' },
        },
        select: { classId: true, subjectId: true, studentId: true, examType: true },
      }),
      this.prisma.result.findMany({
        where: { schoolId: user.schoolId, termId: term.id, student: { status: 'ACTIVE' } },
        select: { subjectId: true, studentId: true },
      }),
      this.prisma.teachingAssignment.findMany({
        where: { schoolId: user.schoolId, academicYearId: term.academicYearId },
        select: { classId: true, subjectId: true, teacher: { select: { id: true, firstName: true, lastName: true } } },
      }),
      this.prisma.studentSubject.findMany({
        where: {
          schoolId: user.schoolId,
          isActive: true,
          OR: [{ academicYearKey: term.academicYearId }, { academicYearId: term.academicYearId }],
        },
        select: { classId: true, subjectId: true, studentId: true },
        distinct: ['classId', 'subjectId', 'studentId'],
      }),
      this.prisma.studentAssessmentResult.findMany({
        where: {
          termId: term.id,
          class: { schoolId: user.schoolId },
          student: { status: 'ACTIVE' },
          OR: [{ rawScore: { not: null } }, { isAbsent: true }],
        },
        select: {
          classId: true,
          subjectId: true,
          studentId: true,
          assessmentDefId: true,
          assessmentDef: { select: { examType: true } },
        },
      }),
      this.prisma.termAssessmentConfiguration.findMany({
        where: { termId: term.id, class: { schoolId: user.schoolId } },
        select: {
          classId: true,
          subjectId: true,
          assessmentDefId: true,
          aggregateExamType: true,
          weightPercentage: true,
          assessmentDef: { select: { examType: true } },
        },
      }),
    ]);

    const activeStudentsByClass = new Map<string, Set<string>>();
    const classByStudent = new Map<string, string>();
    for (const enrollment of enrollments) {
      if (!activeStudentsByClass.has(enrollment.classId)) activeStudentsByClass.set(enrollment.classId, new Set());
      activeStudentsByClass.get(enrollment.classId)!.add(enrollment.studentId);
      if (!classByStudent.has(enrollment.studentId)) classByStudent.set(enrollment.studentId, enrollment.classId);
    }

    const assignedStudentsByClassSubject = new Map<string, Set<string>>();
    const classesWithExplicitAssignments = new Set<string>();
    for (const row of assignmentRows) {
      classesWithExplicitAssignments.add(row.classId);
      const key = `${row.classId}:${row.subjectId}`;
      if (!assignedStudentsByClassSubject.has(key)) assignedStudentsByClassSubject.set(key, new Set());
      assignedStudentsByClassSubject.get(key)!.add(row.studentId);
    }

    const configsByClassSubject = new Map<string, typeof configRows>();
    for (const config of configRows) {
      const key = `${config.classId}:${config.subjectId}`;
      if (!configsByClassSubject.has(key)) configsByClassSubject.set(key, []);
      configsByClassSubject.get(key)!.push(config);
    }
    const componentExamTypeByKey = new Map<string, string>();
    for (const [classSubjectKey, configs] of configsByClassSubject) {
      const examTypesForConfigs = configs.map((config) => normalizeExam(config.assessmentDef?.examType)).filter(Boolean);
      const uniqueExamTypes = new Set(examTypesForConfigs);
      const totalWeight = configs.reduce((sum, config) => sum + (Number(config.weightPercentage) || 0), 0);
      const allWeighted = configs.length > 1
        && configs.every((config) => Number(config.weightPercentage) > 0)
        && Math.abs(totalWeight - 100) < 0.001;
      let aggregateTarget: string | null = null;
      if (uniqueExamTypes.size > 1 && allWeighted && examTypesForConfigs.length === configs.length) {
        const explicit = configs
          .map((config) => config.aggregateExamType ? normalizeExam(config.aggregateExamType) : null)
          .filter(Boolean) as string[];
        if (explicit.length > 0) aggregateTarget = explicit[0];
        else if (uniqueExamTypes.has('END_TERM')) aggregateTarget = 'END_TERM';
        else if (uniqueExamTypes.has('MID_TERM')) aggregateTarget = 'MID_TERM';
        else aggregateTarget = examTypesForConfigs[0] || null;
      }
      for (const config of configs) {
        const target = aggregateTarget || normalizeExam(config.assessmentDef?.examType);
        if (target) componentExamTypeByKey.set(`${classSubjectKey}:${config.assessmentDefId}`, target);
      }
    }

    const computedStudentsByClass = new Map<string, Set<string>>();
    const enteredStudents = new Map<string, Set<string>>();
    const addEnteredStudent = (classId: string, subjectId: string, studentId: string, examType: string) => {
      if (!examTypes.includes(examType as ExamTypeKey)) return;
      const key = `${classId}:${subjectId}:${examType}`;
      if (!enteredStudents.has(key)) enteredStudents.set(key, new Set());
      enteredStudents.get(key)!.add(studentId);
    };
    for (const row of computedRows) {
      if (!computedStudentsByClass.has(row.classId)) computedStudentsByClass.set(row.classId, new Set());
      computedStudentsByClass.get(row.classId)!.add(row.studentId);
      addEnteredStudent(row.classId, row.subjectId, row.studentId, row.examType);
    }
    for (const row of componentRows) {
      const mappedExamType = componentExamTypeByKey.get(`${row.classId}:${row.subjectId}:${row.assessmentDefId}`)
        || normalizeExam(row.assessmentDef?.examType);
      addEnteredStudent(row.classId, row.subjectId, row.studentId, mappedExamType);
    }
    for (const row of legacyRows) {
      const classId = classByStudent.get(row.studentId);
      if (!classId) continue;
      addEnteredStudent(classId, row.subjectId, row.studentId, 'END_TERM');
    }

    const specialSubjectIds = new Set<string>();
    const classSubjectIdsByClass = new Map<string, Set<string>>();
    for (const classEntity of classes) {
      const subjectIds = new Set(classEntity.classSubjects.map((item) => item.subjectId));
      classSubjectIdsByClass.set(classEntity.id, subjectIds);
    }
    for (const row of assignmentRows) {
      const classSubjectIds = classSubjectIdsByClass.get(row.classId);
      if (classSubjectIds && !classSubjectIds.has(row.subjectId)) specialSubjectIds.add(row.subjectId);
    }
    const specialSubjects = specialSubjectIds.size > 0
      ? await this.prisma.subject.findMany({
          where: { id: { in: Array.from(specialSubjectIds) }, schoolId: user.schoolId },
          select: { id: true, name: true, code: true },
        })
      : [];
    const specialSubjectById = new Map(specialSubjects.map((subject) => [subject.id, subject]));

    const teachersByClassSubject = new Map<string, Array<{ id: string; name: string }>>();
    for (const assignment of teachingAssignments) {
      const key = `${assignment.classId}:${assignment.subjectId}`;
      if (!teachersByClassSubject.has(key)) teachersByClassSubject.set(key, []);
      const list = teachersByClassSubject.get(key)!;
      if (list.some((teacher) => teacher.id === assignment.teacher.id)) continue;
      const name = `${assignment.teacher.firstName || ''} ${assignment.teacher.lastName || ''}`.trim() || 'Teacher';
      list.push({ id: assignment.teacher.id, name });
    }

    const classProgress = classes.map((classEntity) => {
      const enrolledStudents = activeStudentsByClass.get(classEntity.id);
      const classStudents = enrolledStudents && enrolledStudents.size > 0
        ? enrolledStudents
        : computedStudentsByClass.get(classEntity.id) || new Set<string>();
      const totalStudents = classStudents.size;
      const classTeacher = classEntity.classTeacher;
      const classTeacherName = classTeacher ? `${classTeacher.firstName || ''} ${classTeacher.lastName || ''}`.trim() : null;
      const subjects = [...new Map(classEntity.classSubjects.map((item) => [item.subjectId, item])).values()];
      for (const subjectId of specialSubjectIds) {
        if (subjects.some((item) => item.subjectId === subjectId)) continue;
        if (!assignedStudentsByClassSubject.has(`${classEntity.id}:${subjectId}`)) continue;
        subjects.push({
          subjectId,
          isCore: false,
          subject: specialSubjectById.get(subjectId) || null,
        } as (typeof subjects)[number]);
      }
      const hasClassExplicitAssignments = classesWithExplicitAssignments.has(classEntity.id);

      const examDetails = {} as Record<ExamTypeKey, ReturnType<typeof emptyExam>>;
      for (const examType of examTypes) {
        const subjectProgress = subjects.map(({ subjectId, subject, isCore }) => {
          const isOptional = isCore === false;
          const assignedStudents = assignedStudentsByClassSubject.get(`${classEntity.id}:${subjectId}`);
          const expectedStudents = isOptional && hasClassExplicitAssignments
            ? new Set([...classStudents].filter((studentId) => assignedStudents?.has(studentId)))
            : classStudents;
          const expectedCount = expectedStudents.size;
          const entered = enteredStudents.get(`${classEntity.id}:${subjectId}:${examType}`) || new Set<string>();
          let enteredCount = 0;
          for (const studentId of entered) {
            if (expectedStudents.has(studentId)) enteredCount += 1;
          }
          if (expectedCount > 0 && enteredCount > expectedCount) enteredCount = expectedCount;
          const completionRate = expectedCount > 0
            ? Math.round((enteredCount / expectedCount) * 100)
            : (isOptional && hasClassExplicitAssignments ? 100 : 0);
          const complete = expectedCount > 0
            ? enteredCount >= expectedCount
            : (isOptional && hasClassExplicitAssignments);
          return {
            subjectId,
            subjectName: subject?.name || 'Subject',
            subjectCode: subject?.code || null,
            enteredCount,
            totalStudents: expectedCount,
            unenteredCount: Math.max(expectedCount - enteredCount, 0),
            completionRate,
            complete,
            teachers: teachersByClassSubject.get(`${classEntity.id}:${subjectId}`) || [],
          };
        });

        const incompleteByTeacher = new Map<string, {
          id: string;
          name: string;
          subjects: Array<{ subjectId: string; subjectName: string; enteredCount: number; totalStudents: number; completionRate: number }>;
        }>();
        for (const subject of subjectProgress) {
          if (subject.complete) continue;
          const responsible = subject.teachers.length > 0
            ? subject.teachers
            : [{ id: 'unassigned', name: 'No teacher assigned' }];
          for (const teacher of responsible) {
            if (!incompleteByTeacher.has(teacher.id)) {
              incompleteByTeacher.set(teacher.id, { id: teacher.id, name: teacher.name, subjects: [] });
            }
            incompleteByTeacher.get(teacher.id)!.subjects.push({
              subjectId: subject.subjectId,
              subjectName: subject.subjectName,
              enteredCount: subject.enteredCount,
              totalStudents: subject.totalStudents,
              completionRate: subject.completionRate,
            });
          }
        }
        const outstandingTeachers = [...incompleteByTeacher.values()]
          .map((teacher) => {
            const enteredCount = teacher.subjects.reduce((sum, item) => sum + item.enteredCount, 0);
            const totalExpected = teacher.subjects.reduce((sum, item) => sum + item.totalStudents, 0);
            return {
              ...teacher,
              pendingSubjects: teacher.subjects.length,
              enteredCount,
              totalExpected,
              completionRate: totalExpected > 0 ? Math.round((enteredCount / totalExpected) * 100) : 0,
            };
          })
          .sort((a, b) => b.pendingSubjects - a.pendingSubjects || a.name.localeCompare(b.name));

        const completeSubjects = subjectProgress.filter((subject) => subject.complete).length;
        const completionRate = subjectProgress.length > 0
          ? Math.round(subjectProgress.reduce((sum, subject) => sum + subject.completionRate, 0) / subjectProgress.length)
          : 0;
        examDetails[examType] = {
          examType,
          totalStudents,
          totalSubjects: subjectProgress.length,
          completeSubjects,
          completionRate,
          complete: subjectProgress.length > 0 && completeSubjects === subjectProgress.length,
          subjects: subjectProgress,
          outstandingTeachers,
        };
      }

      return {
        classId: classEntity.id,
        className: classEntity.name,
        classTeacherName: classTeacherName || null,
        totalStudents,
        exams: examDetails,
      };
    });

    const summary = Object.fromEntries(examTypes.map((examType) => {
      const classExams = classProgress.map((item) => item.exams[examType]);
      const allSubjects = classExams.flatMap((item) => item.subjects);
      return [examType, {
        examType,
        totalClasses: classProgress.length,
        completeClasses: classExams.filter((item) => item.complete).length,
        totalSubjects: allSubjects.length,
        completeSubjects: allSubjects.filter((item) => item.complete).length,
        completionRate: allSubjects.length > 0
          ? Math.round(allSubjects.reduce((sum, item) => sum + item.completionRate, 0) / allSubjects.length)
          : 0,
        complete: classProgress.length > 0 && classExams.every((item) => item.complete),
      }];
    }));

    return {
      termId: term.id,
      termName: term.name,
      academicYearId: term.academicYearId,
      generatedAt: new Date().toISOString(),
      examTypes: [...examTypes],
      classes: classProgress,
      summary,
    };
  }

  async getUserAccess(actor: AccessUser, userId: string) {
    if (!actor.schoolId) throw new ForbiddenException('No school context is active');
    const membership = await this.prisma.schoolUser.findFirst({
      where: { userId, schoolId: actor.schoolId },
      include: { SchoolRoleAssignment: { where: { isActive: true }, select: { role: true } } },
    });
    if (!membership) throw new NotFoundException('User is not a member of this school');
    const [user, permissions, classes, assignments] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, firstName: true, lastName: true, email: true } }),
      this.getPermissions({ id: userId, schoolId: actor.schoolId, roles: membership.SchoolRoleAssignment.map(({ role }) => role) }),
      this.schoolClasses(actor),
      this.prisma.teachingAssignment.findMany({ where: { teacherId: userId, schoolId: actor.schoolId }, select: { classId: true, subjectId: true, academicYearId: true } }),
    ]);
    const [overrides, resultEntryPermissions] = await Promise.all([
      this.prisma.userPermissionOverride.findMany({ where: { schoolMembershipId: membership.id }, select: { permission: true, granted: true } }),
      this.prisma.resultEntryPermission.findMany({ where: { schoolMembershipId: membership.id }, include: { class: { select: { id: true, name: true } }, subject: { select: { id: true, name: true, code: true } }, academicYear: { select: { id: true, name: true } } } }),
    ]);
    return { user, roles: membership.SchoolRoleAssignment.map(({ role }) => role), permissions, overrides, classes, assignments, resultEntryPermissions };
  }

  async saveUserPermissions(actor: AccessUser, userId: string, permissions: string[], resultEntryPermissions: Array<{ classId: string; subjectId: string; academicYearId: string }> = []) {
    if (!actor.schoolId) throw new ForbiddenException('No school context is active');
    const membership = await this.prisma.schoolUser.findFirst({ where: { userId, schoolId: actor.schoolId } });
    if (!membership) throw new NotFoundException('User is not a member of this school');
    const entries = resultEntryPermissions.filter((entry, index, all) => all.findIndex((item) => item.classId === entry.classId && item.subjectId === entry.subjectId && item.academicYearId === entry.academicYearId) === index);
    if (entries.length) {
      const [classes, subjects, years, links, specialLinks] = await Promise.all([
        this.prisma.class.findMany({ where: { schoolId: actor.schoolId, id: { in: entries.map((entry) => entry.classId) } }, select: { id: true } }),
        this.prisma.subject.findMany({ where: { schoolId: actor.schoolId, id: { in: entries.map((entry) => entry.subjectId) } }, select: { id: true } }),
        this.prisma.academicYear.findMany({ where: { schoolId: actor.schoolId, id: { in: entries.map((entry) => entry.academicYearId) } }, select: { id: true } }),
        this.prisma.classSubject.findMany({ where: { schoolId: actor.schoolId, classId: { in: entries.map((entry) => entry.classId) }, subjectId: { in: entries.map((entry) => entry.subjectId) } }, select: { classId: true, subjectId: true } }),
        this.prisma.studentSubject.findMany({
          where: {
            schoolId: actor.schoolId,
            isActive: true,
            classId: { in: entries.map((entry) => entry.classId) },
            subjectId: { in: entries.map((entry) => entry.subjectId) },
            OR: [
              { academicYearId: { in: entries.map((entry) => entry.academicYearId) } },
              { academicYearKey: { in: entries.map((entry) => entry.academicYearId) } },
            ],
          },
          select: { classId: true, subjectId: true },
        }),
      ]);
      const validClasses = new Set(classes.map(({ id }) => id));
      const validSubjects = new Set(subjects.map(({ id }) => id));
      const validYears = new Set(years.map(({ id }) => id));
      const validLinks = new Set([
        ...links.map(({ classId, subjectId }) => `${classId}:${subjectId}`),
        ...specialLinks.map(({ classId, subjectId }) => `${classId}:${subjectId}`),
      ]);
      if (entries.some((entry) => !validClasses.has(entry.classId) || !validSubjects.has(entry.subjectId) || !validYears.has(entry.academicYearId) || !validLinks.has(`${entry.classId}:${entry.subjectId}`))) {
        throw new ForbiddenException('Each delegated result-entry scope must belong to this school and an assigned class subject');
      }
    }
    const valid = new Set(Object.values(PERMISSIONS));
    const selected = new Set(permissions.filter((permission) => valid.has(permission as Permission)));
    const all = Object.values(PERMISSIONS);
    await this.prisma.$transaction(all.map((permission) => this.prisma.userPermissionOverride.upsert({
      where: { schoolMembershipId_permission: { schoolMembershipId: membership.id, permission } },
      create: { schoolMembershipId: membership.id, permission, granted: selected.has(permission), assignedBy: actor.id },
      update: { granted: selected.has(permission), assignedBy: actor.id },
    })));
    await this.prisma.resultEntryPermission.deleteMany({ where: { schoolMembershipId: membership.id } });
    if (selected.has(PERMISSIONS.RESULTS_DELEGATED_ENTRY) && entries.length) {
      await this.prisma.resultEntryPermission.createMany({ data: entries.map((entry) => ({ ...entry, schoolMembershipId: membership.id, assignedBy: actor.id })) });
    }
    return this.getUserAccess(actor, userId);
  }

  private async delegatedEntries(
    user: AccessUser,
    academicYearId?: string,
    classId?: string,
    subjectId?: string,
    rolesOverride?: string[],
  ) {
    if (!user.schoolId || !(await this.getPermissions(user, rolesOverride)).includes(PERMISSIONS.RESULTS_DELEGATED_ENTRY)) return [];
    const membership = await this.prisma.schoolUser.findFirst({ where: { userId: user.id, schoolId: user.schoolId }, select: { id: true } });
    if (!membership) return [];
    return this.prisma.resultEntryPermission?.findMany({ where: { schoolMembershipId: membership.id, ...(academicYearId ? { academicYearId } : {}), ...(classId ? { classId } : {}), ...(subjectId ? { subjectId } : {}) }, select: { classId: true, subjectId: true, academicYearId: true } }) || [];
  }
}
