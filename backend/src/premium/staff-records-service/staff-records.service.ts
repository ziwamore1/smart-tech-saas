import { Injectable, NotFoundException, Logger, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { normalizeStaffReturnSchool } from './school-header.utils';
import { StaffSyncEngineService } from '../../shared/staff-sync-engine/staff-sync-engine.service';
import { v4 as uuidv4 } from 'uuid';
import { calculateLengthOfStay, deriveReturnStaffType, extractHeaderOptions, resolveCanonicalFieldKey, resolveExactCanonicalFieldKey, splitStaffName } from './institutional-returns.registry';

const SELF_PROFILE_UNLOCKED_ROLES = new Set([
  'ACCOUNTANT',
  'SECRETARY',
  'NONTEACHING',
  'NONTEACHINGSTAFF',
]);

@Injectable()
export class StaffRecordsService {
  private readonly logger = new Logger(StaffRecordsService.name);

  constructor(
    private prisma: PrismaService,
    private syncEngine: StaffSyncEngineService,
  ) {}

  // ══════════════════════════════════════════
  // HR PROFILES
  // ══════════════════════════════════════════

  async findAllProfiles(schoolId: string) {
    let profiles = await this.prisma.staffHrProfile.findMany({
      where: { schoolId },
      include: { qualifications: true, employmentRecords: true, positions: true },
      orderBy: { createdAt: 'desc' },
    });

    if (profiles.length === 0) {
      await this.autoSyncFromTeachers(schoolId);
      profiles = await this.prisma.staffHrProfile.findMany({
        where: { schoolId },
        include: { qualifications: true, employmentRecords: true, positions: true },
        orderBy: { createdAt: 'desc' },
      });
    }

    const teachers = await this.prisma.teacher.findMany({
      where: { schoolId },
      select: { id: true, employeeNo: true, staffType: true, department: true, departmentRel: { select: { name: true } }, user: { select: { firstName: true, lastName: true, email: true, phone: true } } },
    });
    const teacherById = new Map(teachers.map((teacher) => [teacher.id, teacher]));
    return profiles.map((profile) => {
      const teacher = teacherById.get(profile.staffId) as any;
      const staffType = deriveReturnStaffType(teacher, profile);
      return {
        ...profile,
        employeeNumber: teacher?.employeeNo || profile.employeeNumber,
        staffType,
        department: teacher?.department || teacher?.departmentRel?.name || (profile.dynamicFields as any)?.department || null,
        fullName: profile.teacherName || `${teacher?.user?.firstName || ''} ${teacher?.user?.lastName || ''}`.trim() || null,
        userEmail: teacher?.user?.email || profile.emailAddress,
        userPhone: teacher?.user?.phone || profile.phoneNumber,
      };
    });
  }

  async autoSyncFromTeachers(schoolId: string) {
    const teachers = await this.prisma.teacher.findMany({
      where: { schoolId },
      include: { user: true },
    });

    let created = 0;
    for (const teacher of teachers) {
      const existing = await this.prisma.staffHrProfile.findUnique({
        where: { staffId: teacher.id },
      });
      if (existing) continue;

      const fullName = teacher.user
        ? `${teacher.user.firstName || ''} ${teacher.user.lastName || ''}`.trim()
        : 'Unknown';

      try {
        await this.prisma.staffHrProfile.create({
          data: {
            staffId: teacher.id,
            schoolId,
            teacherName: fullName,
            employeeNumber: teacher.employeeNo || null,
            gender: teacher.gender || null,
            emailAddress: teacher.user?.email || null,
            phoneNumber: teacher.user?.phone || null,
            substantivePosition: teacher.department || null,
            academicQualification: teacher.qualification || null,
            specialization: teacher.specialization || null,
            employmentStatus: 'ACTIVE',
            employmentType: teacher.staffType === 'NON_TEACHING' ? 'NON_TEACHING' : 'TEACHING',
            syncStatus: 'SYNCED',
            lastSyncedAt: new Date(),
          },
        });
        created++;
      } catch (err: any) {
        this.logger.warn(`Failed to auto-sync teacher ${teacher.id}: ${err.message}`);
      }
    }

    if (created > 0) {
      this.logger.log(`Auto-synced ${created} teacher(s) to HR profiles for school ${schoolId}`);
    }
    return { created };
  }

  async findProfileById(id: string) {
    const profile = await this.prisma.staffHrProfile.findUnique({
      where: { id },
      include: {
        qualifications: true,
        employmentRecords: { orderBy: { startDate: 'desc' } },
        positions: { orderBy: { startDate: 'desc' } },
        allowances: { where: { isActive: true } },
        contracts: { where: { isCurrent: true } },
        transfers: { orderBy: { createdAt: 'desc' }, take: 10 },
        syncLogs: { orderBy: { syncedAt: 'desc' }, take: 10 },
      },
    });

    if (!profile) throw new NotFoundException('HR profile not found');
    return profile;
  }

  async findProfileByStaffId(staffId: string) {
    const profile = await this.prisma.staffHrProfile.findUnique({
      where: { staffId },
      include: {
        qualifications: true,
        employmentRecords: { orderBy: { startDate: 'desc' } },
        positions: { orderBy: { startDate: 'desc' } },
        allowances: { where: { isActive: true } },
        contracts: { where: { isCurrent: true } },
        transfers: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });

    if (!profile) throw new NotFoundException('HR profile not found for this staff member');
    return profile;
  }

  async getMyAdvancedProfile(userId: string, schoolId: string, roles: string[] = []) {
    const staff = await this.resolveAdvancedProfileStaff(userId, schoolId);
    const staffId = staff.id;

    let profile = await this.prisma.staffHrProfile.findFirst({ where: { staffId, schoolId } });
    if (!profile) {
      await this.autoSyncFromTeachers(schoolId);
      profile = await this.prisma.staffHrProfile.findFirst({ where: { staffId, schoolId } });
    }
    if (!profile) throw new NotFoundException('Advanced Staff Profile is not available');

    const currentReturns = await this.findCurrentReturnsForStaff(staffId, schoolId);
    const draftReturns = currentReturns.filter((submission: any) => submission.status === 'DRAFT');
    const profileRoles = await this.getProfileRoles(userId, schoolId, roles);
    const unlocked = this.canEditWithoutDraftReturn(profileRoles, staff.staffType);
    const editable = unlocked || draftReturns.length > 0;
    const canonicalValues = this.profileToReturnValues(profile, staff);
    const school = await this.getSchoolInfo(schoolId);
    const schoolValues: Record<string, any> = school ? {
      'staff.currentStation': school.name,
      'school.name': school.name,
      'school.province': school.province,
      'school.district': school.district,
      'school.constituency': school.constituency,
      'school.ward': school.ward,
      'school.zone': school.zone,
      'school.location': (school as any).locationType,
      'school.runningAgency': (school as any).runningAgency,
      'school.type': school.schoolType,
      'school.emisNumber': school.emisNumber,
      'school.distanceFromDebOffice': (school as any).distanceFromDebOffice,
    } : {};
    return {
      profile,
      editable,
      draftReturns: currentReturns.map((submission: any) => {
        const row = ((submission.data as any[]) || []).find((candidate) => candidate.staffId === staffId);
        const returnValues = this.returnValuesBySource(submission.template.columns, row?.values || {});
        return {
          id: submission.id,
          name: submission.template.name,
          period: submission.period,
          status: submission.status,
          fields: submission.template.columns.map((column: any) => {
            const sheetKey = (column.validationRules as any)?.sheetKey || 'main';
            const configuredSheets = (submission.template.config as any)?.sheets || [];
            const configuredSheet = configuredSheets.find((sheet: any) => sheet.key === sheetKey);
            const configuredLabel = configuredSheet?.label;
            const sourceKey = resolveCanonicalFieldKey(column);
            const exactSource = resolveExactCanonicalFieldKey(column.columnLabel);
            const legacyKeyCollision = exactSource && column.columnName !== exactSource && ['staff.employeeNumber', 'staff.staffPresence'].includes(column.columnName);
            const staleSource = Boolean((exactSource && exactSource !== (column.validationRules as any)?.source) || legacyKeyCollision);
            const canonicalValue = schoolValues[sourceKey] !== undefined
              ? schoolValues[sourceKey]
              : canonicalValues[sourceKey] ?? '';
            return {
              ...column,
              sheetKey,
              sheetOrder: configuredSheets.findIndex((sheet: any) => sheet.key === sheetKey),
              options: Array.isArray(column.options) && column.options.length ? column.options : extractHeaderOptions(column.columnLabel),
              sheetLabel: configuredLabel && (sheetKey === 'main' || !/^main return$/i.test(configuredLabel)) ? configuredLabel : sheetKey === 'main' ? 'Main Return' : 'Additional Return',
              sourceKey,
              value: staleSource
                ? canonicalValue
                : schoolValues[sourceKey] !== undefined
                  ? schoolValues[sourceKey]
                  : ['staff.district', 'staff.payrollPoint'].includes(sourceKey) && canonicalValues[sourceKey]
                    ? canonicalValues[sourceKey]
                    : row?.values?.[column.columnName] !== undefined && row?.values?.[column.columnName] !== null && row?.values?.[column.columnName] !== ''
                      ? row.values[column.columnName]
                      : returnValues[sourceKey] ?? canonicalValues[sourceKey] ?? '',
            };
          }),
        };
      }),
      guidance: {
        message: editable
          ? 'You can update your own Advanced Staff Profile at any time. Fields linked to an open DRAFT Staff Return will also be synced to that return.'
          : 'Your Advanced Staff Profile is locked because there is no open DRAFT Staff Return for your school. It will be available when the next return is compiled as DRAFT.',
        lockedAfter: editable && draftReturns.length === 0 ? 'NO_OPEN_DRAFT' : 'SUBMITTED_OR_APPROVED',
      },
    };
  }

  async updateMyAdvancedProfile(userId: string, schoolId: string, data: any, roles: string[] = []) {
    const staff = await this.resolveAdvancedProfileStaff(userId, schoolId);
    const staffId = staff.id;
    const profile = await this.prisma.staffHrProfile.findFirst({ where: { staffId, schoolId } });
    if (!profile) throw new NotFoundException('Advanced Staff Profile is not available');

    const currentReturns = await this.findCurrentReturnsForStaff(staffId, schoolId);
    const draftReturns = currentReturns.filter((submission: any) => submission.status === 'DRAFT');
    const editableReturns = currentReturns.filter((submission: any) => submission.status === 'DRAFT');
    const profileRoles = await this.getProfileRoles(userId, schoolId, roles);
    if (!draftReturns.length && !this.canEditWithoutDraftReturn(profileRoles, staff.staffType)) {
      throw new BadRequestException('This Advanced Staff Profile is locked. A new DRAFT Staff Return must be compiled before you can make updates.');
    }

    const allowed = new Set([
      'gender', 'dateOfBirth', 'maritalStatus', 'nrcNumber', 'tsNumber', 'aesNumber',
      'district', 'substantivePosition', 'substantiveScale', 'payrollPoint', 'actingPosition', 'administration', 'actingType',
      'dateOfFirstAppointment', 'dateOfPresentAppointment', 'dateOfActingAppointment', 'confirmed',
      'expectedConfirmationDate', 'academicQualification', 'professionalQualification', 'yearOfQualification',
      'specialization', 'nationality', 'emailAddress', 'phoneNumber', 'currentPosition', 'gradeLevel',
      'nextOfKin', 'nextOfKinContact', 'nextOfKinRelationship', 'dynamicFields', 'returnFields',
    ]);
    const safeData = Object.fromEntries(Object.entries(data || {}).filter(([key]) => allowed.has(key)));
    if (!Object.keys(safeData).length) throw new BadRequestException('No editable Advanced Staff Profile fields were provided');

    const profileData = this.mapProfileData(safeData);
    const dynamicFields = { ...((safeData.dynamicFields as any) || (profile.dynamicFields as any) || {}) };
    const returnFields = (safeData.returnFields || {}) as Record<string, any>;
    const returnColumns = new Map<string, any>();
    for (const submission of editableReturns) for (const column of submission.template.columns) returnColumns.set(column.columnName, column);
    let firstName: any;
    let middleName: any;
    let surname: any;
    for (const [columnName, value] of Object.entries(returnFields)) {
      const column = returnColumns.get(columnName);
      if (!column) continue;
      const sourceKey = resolveCanonicalFieldKey(column);
      if (sourceKey.startsWith('school.')) continue;
      if (sourceKey === 'return.serialNumber') continue;
      if (sourceKey === 'staff.fullName') profileData.teacherName = value || null;
      else if (sourceKey === 'staff.firstName') firstName = value;
      else if (sourceKey === 'staff.middleName') middleName = value;
      else if (sourceKey === 'staff.surname') surname = value;
      else this.applyCanonicalProfileValue(sourceKey, value, profileData, dynamicFields);
    }
    if (firstName !== undefined || middleName !== undefined || surname !== undefined) {
      const currentName = splitStaffName(profile.teacherName);
      profileData.teacherName = [firstName ?? currentName.firstName, middleName ?? currentName.middleName, surname ?? currentName.surname].filter(Boolean).join(' ');
    }
    if (Object.keys(returnFields).length || safeData.dynamicFields !== undefined) profileData.dynamicFields = dynamicFields;
    const canonical = this.toJsonSafe(this.profileToReturnValues({ ...profile, ...safeData, ...profileData, dynamicFields }, staff));
    for (const [columnName, value] of Object.entries(returnFields)) canonical[columnName] = value ?? '';
    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedProfile = await tx.staffHrProfile.update({ where: { id: profile.id }, data: profileData });

      for (const submission of editableReturns) {
        const rows = ((submission.data as any[]) || []).map((candidate) => ({ ...candidate }));
        const row = rows.find((candidate) => candidate.staffId === staffId) || {
          staffId,
          staffName: profile.teacherName || 'Staff member',
          values: {},
          missing: [],
          status: 'INCOMPLETE',
        };
        if (!rows.includes(row)) rows.push(row);
        const columns = (submission.template.columns || []).filter((column: any) => column.isEditable !== false);
        for (const column of columns) {
          const sourceKey = resolveCanonicalFieldKey(column);
          const hasColumnValue = Object.prototype.hasOwnProperty.call(canonical, column.columnName);
          const hasSourceValue = Object.prototype.hasOwnProperty.call(canonical, sourceKey);
          if (hasColumnValue || hasSourceValue) row.values = { ...(row.values || {}), [column.columnName]: canonical[hasColumnValue ? column.columnName : sourceKey] ?? '' };
        }
        row.missing = (submission.template.columns || [])
          .filter((column: any) => column.isRequired && (row.values?.[column.columnName] === null || row.values?.[column.columnName] === undefined || row.values?.[column.columnName] === ''))
          .map((column: any) => ({ key: column.columnName, label: column.columnLabel }));
        row.status = row.missing.length ? 'INCOMPLETE' : 'COMPLETE';
        await tx.staffReturnSubmission.update({
          where: { id: submission.id },
          data: { data: rows as any, snapshot: { ...((submission.snapshot as any) || {}), rows } as any, status: 'DRAFT' },
        });
      }

      const subjectValues = ['subjectBeingTaughtA', 'subjectBeingTaughtB', 'subjectQualifiedToTeachA', 'subjectQualifiedToTeachB']
        .map((key) => String((safeData.dynamicFields || {})[key] || '').trim())
        .filter(Boolean);
      for (const label of new Set(subjectValues)) {
        const code = label.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
        if (!code) continue;
        await tx.institutionalLookupValue.upsert({
          where: { schoolId_category_code: { schoolId, category: 'SUBJECT', code } },
          update: { label, active: true },
          create: { schoolId, category: 'SUBJECT', code, label, sortOrder: 9999 },
        });
      }
      return updatedProfile;
    });

    try {
      await this.createAuditLog({
        profileId: profile.id,
        schoolId,
        action: 'STAFF_SELF_UPDATE',
        entityType: 'ADVANCED_STAFF_PROFILE',
        entityId: profile.id,
        performedBy: userId,
        changes: { fields: Object.keys(safeData), draftReturns: draftReturns.map((submission: any) => submission.id) },
      });
    } catch (error: any) {
      this.logger.warn(`Advanced Staff Profile saved, but audit logging failed for ${profile.id}: ${error?.message || error}`);
    }
    return { profile: updated, syncedDraftReturns: draftReturns.length, editable: true };
  }

  private async resolveAdvancedProfileStaff(userId: string, schoolId: string) {
    const teacher = await this.prisma.teacher.findFirst({ where: { userId, schoolId }, select: { id: true, staffType: true, department: true, departmentRel: { select: { name: true } } } });
    if (teacher) return { id: teacher.id, staffType: teacher.staffType, department: teacher.department || teacher.departmentRel?.name };

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (user?.email) {
      const profile = await this.prisma.staffHrProfile.findFirst({
        where: { schoolId, emailAddress: { equals: user.email, mode: 'insensitive' } },
        select: { staffId: true, employmentType: true },
      });
      if (profile) return { id: profile.staffId, staffType: profile.employmentType };
    }

    throw new NotFoundException('No staff profile is linked to this account in the active school. Ask a school administrator to link your staff record.');
  }

  private canEditWithoutDraftReturn(roles: string[] = [], staffType?: string | null) {
    const candidates = [...roles, staffType].filter(Boolean) as string[];
    return candidates.some((role) => {
      const normalized = role.toUpperCase().replace(/[^A-Z0-9]/g, '');
      return SELF_PROFILE_UNLOCKED_ROLES.has(normalized);
    });
  }

  private async getProfileRoles(userId: string, schoolId: string, roles: string[] = []) {
    const roleNames = new Set(roles);
    const [membership, userRoles] = await Promise.all([
      this.prisma.schoolUser.findFirst({
        where: { userId, schoolId },
        include: { SchoolRoleAssignment: { where: { isActive: true }, select: { role: true } } },
      }),
      this.prisma.userRole.findMany({ where: { userId }, include: { role: { select: { name: true } } } }),
    ]);
    for (const assignment of membership?.SchoolRoleAssignment || []) roleNames.add(assignment.role);
    for (const assignment of userRoles) roleNames.add(assignment.role.name);
    return Array.from(roleNames);
  }

  private async findCurrentReturnsForStaff(staffId: string, schoolId: string) {
    const submissions = await this.prisma.staffReturnSubmission.findMany({
      where: { schoolId, status: 'DRAFT' },
      include: { template: { select: { id: true, name: true, config: true, columns: true, version: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    const current = new Map<string, any>();
    for (const submission of submissions) {
      const hasStaffRow = ((submission.data as any[]) || []).some((row) => row.staffId === staffId);
      if (!hasStaffRow) continue;
      const key = `${submission.templateId}:${submission.period || ''}`;
      if (!current.has(key)) current.set(key, submission);
    }
    return Array.from(current.values());
  }

  private profileToReturnValues(profile: any, staff?: any): Record<string, any> {
    const name = splitStaffName(profile.teacherName);
    const dynamicFields = (profile.dynamicFields || {}) as Record<string, any>;
    const values: Record<string, any> = {
      'staff.surname': name.surname,
      'staff.firstName': name.firstName,
      'staff.middleName': name.middleName,
      'staff.fullName': profile.teacherName,
      'staff.nrcNumber': profile.nrcNumber, 'staff.manTsNumber': profile.tsNumber, 'staff.employeeNumber': profile.employeeNumber,
      'staff.dateOfBirth': profile.dateOfBirth, 'staff.gender': profile.gender, 'staff.firstAppointmentDate': profile.dateOfFirstAppointment,
      'staff.currentPostAppointmentDate': profile.dateOfPresentAppointment, 'staff.maritalStatus': profile.maritalStatus,
      'staff.nationality': profile.nationality, 'staff.emailAddress': profile.emailAddress, 'staff.district': profile.district, 'staff.substantivePosition': profile.substantivePosition, 'staff.substantiveScale': profile.substantiveScale, 'staff.payrollPoint': profile.payrollPoint,
      'staff.department': staff?.department || dynamicFields.department || '',
      'staff.lengthOfService': dynamicFields.lengthOfService || calculateLengthOfStay(profile.dateOfFirstAppointment),
      'staff.lengthOfStayAtCurrentStation': dynamicFields.lengthOfStayAtCurrentStation || calculateLengthOfStay(profile.dateOfPresentAppointment),
      'staff.staffType': deriveReturnStaffType(staff, profile),
      'staff.staffPresence': dynamicFields.staffPresence || dynamicFields.availability,
      'staff.reasonForNonAvailability': dynamicFields.reasonForNonAvailability,
      'staff.currentPosition': profile.currentPosition || profile.actingPosition, 'staff.highestLevelOfEducation': profile.academicQualification,
      'staff.highestTeacherQualification': profile.professionalQualification, 'staff.additionalResponsibilities': profile.administration,
      'staff.employmentStatus': profile.employmentStatus, 'staff.mainGradeTaught': profile.gradeLevel, 'staff.phoneNumber': profile.phoneNumber,
    };
    for (const [key, value] of Object.entries(dynamicFields)) values[`staff.${key.replace(/^staff\./, '')}`] = value;
    return values;
  }

  private returnValuesBySource(columns: any[], rowValues: Record<string, any>) {
    const values: Record<string, any> = {};
    for (const column of columns || []) {
      const value = rowValues[column.columnName];
      if (value === undefined || value === null || value === '') continue;
      const sourceKey = resolveCanonicalFieldKey(column);
      const sheetKey = (column.validationRules as any)?.sheetKey || 'main';
      if (sheetKey === 'main' || values[sourceKey] === undefined) values[sourceKey] = value;
    }
    return values;
  }

  private toJsonSafe(value: any): any {
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map((item) => this.toJsonSafe(item));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, this.toJsonSafe(item)]));
    }
    return value;
  }

  private applyCanonicalProfileValue(key: string, value: any, profileData: Record<string, any>, dynamicFields: Record<string, any>) {
    const directFields: Record<string, string> = {
      'staff.nrcNumber': 'nrcNumber', 'staff.manTsNumber': 'tsNumber', 'staff.employeeNumber': 'employeeNumber',
      'staff.gender': 'gender', 'staff.maritalStatus': 'maritalStatus', 'staff.nationality': 'nationality',
      'staff.emailAddress': 'emailAddress', 'staff.phoneNumber': 'phoneNumber', 'staff.district': 'district', 'staff.substantivePosition': 'substantivePosition',
      'staff.substantiveScale': 'substantiveScale',
      'staff.payrollPoint': 'payrollPoint',
      'staff.currentPosition': 'currentPosition', 'staff.highestLevelOfEducation': 'academicQualification',
      'staff.highestAcademicQualification': 'academicQualification', 'staff.highestTeacherQualification': 'professionalQualification',
      'staff.employmentStatus': 'employmentStatus', 'staff.mainGradeTaught': 'gradeLevel',
      'staff.dateOfBirth': 'dateOfBirth', 'staff.firstAppointmentDate': 'dateOfFirstAppointment',
      'staff.currentPostAppointmentDate': 'dateOfPresentAppointment',
    };
    const field = directFields[key];
    if (field) {
      profileData[field] = ['dateOfBirth', 'dateOfFirstAppointment', 'dateOfPresentAppointment'].includes(field) && value ? new Date(value) : value || null;
      return;
    }
    dynamicFields[key.replace(/^staff\./, '')] = value ?? null;
  }

  private async createAuditLog(data: {
    submissionId?: string;
    profileId?: string;
    schoolId?: string;
    action: string;
    entityType: string;
    entityId?: string;
    performedBy?: string;
    performedByName?: string;
    changes?: any;
    metadata?: any;
  }) {
    return this.prisma.staffAuditLog.create({
      data: {
        submissionId: data.submissionId,
        profileId: data.profileId,
        schoolId: data.schoolId,
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId,
        performedBy: data.performedBy,
        performedByName: data.performedByName,
        changes: data.changes as any,
        metadata: data.metadata as any,
      },
    });
  }

  async searchProfiles(schoolId: string, query: string) {
    return this.prisma.staffHrProfile.findMany({
      where: {
        schoolId,
        OR: [
          { teacherName: { contains: query, mode: 'insensitive' } },
          { employeeNumber: { contains: query, mode: 'insensitive' } },
          { nrcNumber: { contains: query, mode: 'insensitive' } },
          { tsNumber: { contains: query, mode: 'insensitive' } },
          { phoneNumber: { contains: query, mode: 'insensitive' } },
          { emailAddress: { contains: query, mode: 'insensitive' } },
        ],
      },
      take: 20,
    });
  }

  async createProfile(data: any, schoolId: string) {
    if (data.staffId) {
      const existing = await this.prisma.staffHrProfile.findUnique({
        where: { staffId: data.staffId },
      });
      if (existing) return this.updateProfile(existing.id, data);
    }

    const staffId = data.staffId || `manual-${uuidv4()}`;
    const profile = await this.prisma.staffHrProfile.create({
      data: this.mapProfileData({ ...data, staffId }, schoolId),
    });
    await this.persistSubjectLookups(schoolId, data.dynamicFields);

    if (data.staffId) {
      try { await this.syncEngine.syncStaffProfile(data.staffId, schoolId); }
      catch (err: any) { this.logger.warn(`Sync failed for ${data.staffId}: ${err.message}`); }
    }
    return profile;
  }

  async updateProfile(id: string, data: any) {
    const existing = await this.prisma.staffHrProfile.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('HR profile not found');
    const updated = await this.prisma.staffHrProfile.update({
      where: { id },
      data: this.mapProfileData(data),
    });
    await this.persistSubjectLookups(existing.schoolId, data.dynamicFields);
    return updated;
  }

  private async persistSubjectLookups(schoolId: string, dynamicFields: any) {
    const subjectKeys = ['subjectBeingTaughtA', 'subjectBeingTaughtB', 'subjectQualifiedToTeachA', 'subjectQualifiedToTeachB'];
    const labels = [...new Set(subjectKeys.map((key) => String(dynamicFields?.[key] || '').trim()).filter(Boolean))];
    for (const label of labels) {
      const code = label.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      if (!code) continue;
      try {
        await this.prisma.institutionalLookupValue.upsert({
          where: { schoolId_category_code: { schoolId, category: 'SUBJECT', code } },
          update: { label, active: true },
          create: { schoolId, category: 'SUBJECT', code, label, sortOrder: 9999 },
        });
      } catch (error: any) {
        this.logger.warn(`Could not add custom subject lookup "${label}" for school ${schoolId}: ${error?.message || error}`);
      }
    }
  }

  async deleteProfile(id: string) {
    const existing = await this.prisma.staffHrProfile.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('HR profile not found');
    await this.prisma.staffHrProfile.delete({ where: { id } });
    return { message: 'HR profile deleted successfully' };
  }

  private mapProfileData(data: any, schoolId?: string) {
    const fields: any = {};

    if (schoolId) fields.schoolId = schoolId;
    if (data.staffId !== undefined) fields.staffId = data.staffId;
    if (data.employeeNumber !== undefined) fields.employeeNumber = data.employeeNumber;
    if (data.province !== undefined) fields.province = data.province;
    if (data.district !== undefined) fields.district = data.district;
    if (data.station !== undefined) fields.station = data.station;
    if (data.teacherName !== undefined) fields.teacherName = data.teacherName;
    if (data.gender !== undefined) fields.gender = data.gender;
    if (data.dateOfBirth !== undefined) fields.dateOfBirth = data.dateOfBirth ? new Date(data.dateOfBirth) : null;
    if (data.maritalStatus !== undefined) fields.maritalStatus = data.maritalStatus;
    if (data.nrcNumber !== undefined) fields.nrcNumber = data.nrcNumber;
    if (data.tsNumber !== undefined) fields.tsNumber = data.tsNumber;
    if (data.aesNumber !== undefined) fields.aesNumber = data.aesNumber;
    if (data.substantivePosition !== undefined) fields.substantivePosition = data.substantivePosition;
    if (data.substantiveScale !== undefined) fields.substantiveScale = data.substantiveScale;
    if (data.actingPosition !== undefined) fields.actingPosition = data.actingPosition;
    if (data.administration !== undefined) fields.administration = data.administration;
    if (data.actingType !== undefined) fields.actingType = data.actingType;
    if (data.dateOfFirstAppointment !== undefined) fields.dateOfFirstAppointment = data.dateOfFirstAppointment ? new Date(data.dateOfFirstAppointment) : null;
    if (data.dateOfPresentAppointment !== undefined) fields.dateOfPresentAppointment = data.dateOfPresentAppointment ? new Date(data.dateOfPresentAppointment) : null;
    if (data.dateOfActingAppointment !== undefined) fields.dateOfActingAppointment = data.dateOfActingAppointment ? new Date(data.dateOfActingAppointment) : null;
    if (data.confirmed !== undefined) fields.confirmed = typeof data.confirmed === 'boolean' ? (data.confirmed ? 'true' : '') : data.confirmed;
    if (data.expectedConfirmationDate !== undefined) fields.expectedConfirmationDate = data.expectedConfirmationDate ? new Date(data.expectedConfirmationDate) : null;
    if (data.allowancesEntitled !== undefined) fields.allowancesEntitled = data.allowancesEntitled;
    if (data.employmentStatus !== undefined) fields.employmentStatus = data.employmentStatus;
    if (data.employmentType !== undefined) fields.employmentType = data.employmentType;
    if (data.contractEffectiveDate !== undefined) fields.contractEffectiveDate = data.contractEffectiveDate ? new Date(data.contractEffectiveDate) : null;
    if (data.contractNormalised !== undefined) fields.contractNormalised = typeof data.contractNormalised === 'boolean' ? (data.contractNormalised ? 'true' : '') : data.contractNormalised;
    if (data.contractEnd !== undefined) fields.contractEnd = data.contractEnd ? new Date(data.contractEnd) : null;
    if (data.retirementDate !== undefined) fields.retirementDate = data.retirementDate ? new Date(data.retirementDate) : null;
    if (data.payrollPoint !== undefined) fields.payrollPoint = data.payrollPoint;
    if (data.academicQualification !== undefined) fields.academicQualification = data.academicQualification;
    if (data.professionalQualification !== undefined) fields.professionalQualification = data.professionalQualification;
    if (data.yearOfQualification !== undefined) fields.yearOfQualification = data.yearOfQualification ? parseInt(data.yearOfQualification) : null;
    if (data.specialization !== undefined) fields.specialization = data.specialization;
    if (data.nationality !== undefined) fields.nationality = data.nationality;
    if (data.emailAddress !== undefined) fields.emailAddress = data.emailAddress;
    if (data.phoneNumber !== undefined) fields.phoneNumber = data.phoneNumber;
    if (data.currentPosition !== undefined) fields.currentPosition = data.currentPosition;
    if (data.gradeLevel !== undefined) fields.gradeLevel = data.gradeLevel;
    if (data.step !== undefined) fields.step = data.step ? parseInt(data.step) : null;
    if (data.taxId !== undefined) fields.taxId = data.taxId;
    if (data.pensionNumber !== undefined) fields.pensionNumber = data.pensionNumber;
    if (data.bankName !== undefined) fields.bankName = data.bankName;
    if (data.bankBranch !== undefined) fields.bankBranch = data.bankBranch;
    if (data.bankAccount !== undefined) fields.bankAccount = data.bankAccount;
    if (data.socialSecurityNumber !== undefined) fields.socialSecurityNumber = data.socialSecurityNumber;
    if (data.nextOfKin !== undefined) fields.nextOfKin = data.nextOfKin;
    if (data.nextOfKinContact !== undefined) fields.nextOfKinContact = data.nextOfKinContact;
    if (data.nextOfKinRelationship !== undefined) fields.nextOfKinRelationship = data.nextOfKinRelationship;
    if (data.dynamicFields !== undefined) fields.dynamicFields = data.dynamicFields as any;

    return fields;
  }

  // ══════════════════════════════════════════
  // EMPLOYMENT RECORDS
  // ══════════════════════════════════════════

  async findEmploymentRecords(profileId: string) {
    return this.prisma.staffEmploymentRecord.findMany({
      where: { profileId },
      orderBy: { startDate: 'desc' },
    });
  }

  async addEmploymentRecord(profileId: string, data: any) {
    const profile = await this.prisma.staffHrProfile.findUnique({ where: { id: profileId } });
    if (!profile) throw new NotFoundException('Profile not found');

    return this.prisma.staffEmploymentRecord.create({
      data: {
        profileId,
        schoolId: data.schoolId || profile.schoolId,
        schoolName: data.schoolName,
        position: data.position,
        scale: data.scale,
        startDate: new Date(data.startDate),
        endDate: data.endDate ? new Date(data.endDate) : null,
        isCurrent: data.isCurrent !== undefined ? data.isCurrent : false,
        recordType: data.recordType || 'EMPLOYMENT',
        notes: data.notes,
      },
    });
  }

  async deleteEmploymentRecord(id: string) {
    await this.prisma.staffEmploymentRecord.delete({ where: { id } });
    return { message: 'Employment record deleted' };
  }

  // ══════════════════════════════════════════
  // POSITIONS
  // ══════════════════════════════════════════

  async findPositions(profileId: string) {
    return this.prisma.staffPosition.findMany({
      where: { profileId },
      orderBy: { startDate: 'desc' },
    });
  }

  async addPosition(profileId: string, data: any) {
    const profile = await this.prisma.staffHrProfile.findUnique({ where: { id: profileId } });
    if (!profile) throw new NotFoundException('Profile not found');

    if (data.isCurrent) {
      await this.prisma.staffPosition.updateMany({
        where: { profileId, isCurrent: true },
        data: { isCurrent: false },
      });
    }

    return this.prisma.staffPosition.create({
      data: {
        profileId,
        positionTitle: data.positionTitle,
        positionType: data.positionType || 'SUBSTANTIVE',
        scale: data.scale,
        startDate: new Date(data.startDate),
        endDate: data.endDate ? new Date(data.endDate) : null,
        isCurrent: data.isCurrent !== undefined ? data.isCurrent : true,
        isActing: data.isActing || false,
        notes: data.notes,
      },
    });
  }

  // ══════════════════════════════════════════
  // ALLOWANCES
  // ══════════════════════════════════════════

  async findAllowances(profileId: string) {
    return this.prisma.staffAllowance.findMany({
      where: { profileId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addAllowance(profileId: string, data: any) {
    const profile = await this.prisma.staffHrProfile.findUnique({ where: { id: profileId } });
    if (!profile) throw new NotFoundException('Profile not found');

    return this.prisma.staffAllowance.create({
      data: {
        profileId,
        allowanceName: data.allowanceName,
        allowanceType: data.allowanceType,
        amount: data.amount ? parseFloat(data.amount) : null,
        currency: data.currency || 'ZMW',
        isActive: true,
        startDate: data.startDate ? new Date(data.startDate) : null,
        endDate: data.endDate ? new Date(data.endDate) : null,
        notes: data.notes,
      },
    });
  }

  async toggleAllowance(id: string) {
    const allowance = await this.prisma.staffAllowance.findUnique({ where: { id } });
    if (!allowance) throw new NotFoundException('Allowance not found');

    return this.prisma.staffAllowance.update({
      where: { id },
      data: { isActive: !allowance.isActive },
    });
  }

  // ══════════════════════════════════════════
  // CONTRACTS
  // ══════════════════════════════════════════

  async findContracts(profileId: string) {
    return this.prisma.staffContract.findMany({
      where: { profileId },
      orderBy: { startDate: 'desc' },
    });
  }

  async addContract(profileId: string, data: any) {
    const profile = await this.prisma.staffHrProfile.findUnique({ where: { id: profileId } });
    if (!profile) throw new NotFoundException('Profile not found');

    if (data.isCurrent) {
      await this.prisma.staffContract.updateMany({
        where: { profileId, isCurrent: true },
        data: { isCurrent: false },
      });
    }

    return this.prisma.staffContract.create({
      data: {
        profileId,
        contractType: data.contractType,
        startDate: new Date(data.startDate),
        endDate: data.endDate ? new Date(data.endDate) : null,
        isPermanent: data.isPermanent || false,
        isCurrent: data.isCurrent !== undefined ? data.isCurrent : true,
        documentUrl: data.documentUrl,
        notes: data.notes,
      },
    });
  }

  // ══════════════════════════════════════════
  // SYNC
  // ══════════════════════════════════════════

  async syncProfile(id: string) {
    const profile = await this.prisma.staffHrProfile.findUnique({ where: { id } });
    if (!profile) throw new NotFoundException('HR profile not found');
    return this.syncEngine.syncStaffProfile(profile.staffId, profile.schoolId);
  }

  async syncAll(schoolId: string) {
    return this.syncEngine.syncAllStaff(schoolId);
  }

  async getSyncStatus(schoolId: string) {
    return this.syncEngine.getSyncStatus(schoolId);
  }

  async getSyncHistory(schoolId: string) {
    return this.syncEngine.getSyncHistory(schoolId);
  }

  async getSchoolInfo(schoolId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true, name: true, province: true, district: true, logoUrl: true,
        address: true, phone: true, email: true, emisNumber: true, registrationNumber: true,
        website: true, motto: true, schoolType: true, constituency: true, ward: true, zone: true,
      },
    });
    return school ? normalizeStaffReturnSchool(school) : school;
  }

  // ══════════════════════════════════════════
  // TRANSFERS
  // ══════════════════════════════════════════

  async findAllTransfers(schoolId: string) {
    return this.prisma.staffTransfer.findMany({
      where: { OR: [{ fromSchoolId: schoolId }, { toSchoolId: schoolId }] },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async findTransferById(id: string) {
    const transfer = await this.prisma.staffTransfer.findUnique({
      where: { id },
      include: { profile: { select: { id: true, staffId: true, employeeNumber: true, teacherName: true } } },
    });
    if (!transfer) throw new NotFoundException('Staff transfer not found');
    return transfer;
  }

  async createTransfer(data: any) {
    if (!data.transferDate) data.transferDate = new Date().toISOString();
    if (!data.effectiveDate) data.effectiveDate = data.transferDate;

    return this.prisma.staffTransfer.create({
      data: {
        profileId: data.profileId,
        transferType: data.transferType,
        fromSchoolId: data.fromSchoolId,
        toSchoolId: data.toSchoolId,
        fromSchoolName: data.fromSchoolName,
        toSchoolName: data.toSchoolName,
        fromDistrict: data.fromDistrict,
        toDistrict: data.toDistrict,
        fromProvince: data.fromProvince,
        toProvince: data.toProvince,
        transferDate: new Date(data.transferDate),
        effectiveDate: new Date(data.effectiveDate),
        reason: data.reason,
        notes: data.notes,
        status: 'PENDING',
      },
    });
  }

  async approveTransfer(id: string, approvedBy: string) {
    const transfer = await this.prisma.staffTransfer.findUnique({ where: { id } });
    if (!transfer) throw new NotFoundException('Staff transfer not found');
    return this.prisma.staffTransfer.update({
      where: { id },
      data: { status: 'APPROVED', approvedBy, approvedAt: new Date() },
    });
  }

  async completeTransfer(id: string) {
    const transfer = await this.prisma.staffTransfer.findUnique({ where: { id } });
    if (!transfer) throw new NotFoundException('Staff transfer not found');
    return this.prisma.staffTransfer.update({
      where: { id },
      data: { status: 'COMPLETED' },
    });
  }

  async deleteTransfer(id: string) {
    await this.prisma.staffTransfer.delete({ where: { id } });
    return { message: 'Staff transfer deleted' };
  }

  // ══════════════════════════════════════════
  // QUALIFICATIONS
  // ══════════════════════════════════════════

  async findQualificationsByProfile(profileId: string) {
    return this.prisma.staffQualification.findMany({
      where: { profileId },
      orderBy: { yearObtained: 'desc' },
    });
  }

  async addQualification(data: any) {
    return this.prisma.staffQualification.create({
      data: {
        profileId: data.profileId,
        qualificationType: data.qualificationType,
        qualificationName: data.qualificationName,
        institution: data.institution,
        yearObtained: data.yearObtained ? parseInt(data.yearObtained) : null,
        grade: data.grade,
        documentUrl: data.documentUrl,
      },
    });
  }

  async verifyQualification(id: string, verifiedBy: string) {
    const qual = await this.prisma.staffQualification.findUnique({ where: { id } });
    if (!qual) throw new NotFoundException('Qualification not found');
    return this.prisma.staffQualification.update({
      where: { id },
      data: { isVerified: true, verifiedBy, verifiedAt: new Date() },
    });
  }

  async deleteQualification(id: string) {
    await this.prisma.staffQualification.delete({ where: { id } });
    return { message: 'Qualification deleted' };
  }

  // ══════════════════════════════════════════
  // ANALYTICS
  // ══════════════════════════════════════════

  async getStaffAnalytics(schoolId: string) {
    const profiles = await this.prisma.staffHrProfile.findMany({
      where: { schoolId },
      select: {
        employmentStatus: true,
        employmentType: true,
        gradeLevel: true,
        dateOfFirstAppointment: true,
        gender: true,
        province: true,
        district: true,
        qualifications: { select: { qualificationType: true } },
      },
    });

    const total = profiles.length;
    const statusBreakdown = this.countBy(profiles, 'employmentStatus', 'UNKNOWN');
    const typeBreakdown = this.countBy(profiles, 'employmentType', 'UNKNOWN');
    const gradeBreakdown = this.countBy(profiles, 'gradeLevel', 'UNGRADED');
    const genderBreakdown = this.countBy(profiles, 'gender', 'UNSPECIFIED');
    const districtBreakdown = this.countBy(profiles, 'district', 'UNKNOWN');
    const provinceBreakdown = this.countBy(profiles, 'province', 'UNKNOWN');

    const now = new Date();
    const avgYearsInService = total > 0
      ? profiles.reduce((sum: number, p: any) => {
          if (!p.dateOfFirstAppointment) return sum;
          const diff = now.getFullYear() - new Date(p.dateOfFirstAppointment).getFullYear();
          return sum + diff;
        }, 0) / total
      : 0;

    const qualificationLevels = this.countBy(
      profiles.map((p: any) => ({ level: this.getHighestQualification(p.qualifications?.map((q: any) => q.qualificationType) || []) })),
      'level',
      'NONE',
    );

    return {
      total,
      statusBreakdown,
      typeBreakdown,
      gradeBreakdown,
      genderBreakdown,
      districtBreakdown,
      provinceBreakdown,
      avgYearsInService: Math.round(avgYearsInService * 10) / 10,
      qualificationLevels,
    };
  }

  private countBy(items: any[], field: string, defaultVal: string): Record<string, number> {
    return items.reduce((acc: Record<string, number>, item: any) => {
      const key = item[field] || defaultVal;
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
  }

  private getHighestQualification(types: string[]): string {
    const order = ['PHD', 'MASTERS', 'DEGREE', 'DIPLOMA', 'CERTIFICATE'];
    for (const level of order) {
      if (types.some((t) => t.toUpperCase().includes(level))) return level;
    }
    return types[0] || 'NONE';
  }

  async getDistrictStaffSummary(district: string) {
    const schools = await this.prisma.school.findMany({
      where: { district },
      select: { id: true, name: true },
    });

    const schoolIds = schools.map((s) => s.id);
    const profiles = await this.prisma.staffHrProfile.findMany({
      where: { schoolId: { in: schoolIds } },
      select: { schoolId: true, employmentStatus: true, employmentType: true, gradeLevel: true, gender: true },
    });

    const bySchool = schools.map((school) => {
      const schoolProfiles = profiles.filter((p) => p.schoolId === school.id);
      return {
        schoolId: school.id,
        schoolName: school.name,
        total: schoolProfiles.length,
        active: schoolProfiles.filter((p) => p.employmentStatus === 'ACTIVE').length,
        permanent: schoolProfiles.filter((p) => p.employmentType === 'PERMANENT').length,
        contract: schoolProfiles.filter((p) => p.employmentType === 'CONTRACT').length,
      };
    });

    return { district, totalSchools: schools.length, totalStaff: profiles.length, bySchool };
  }
}
