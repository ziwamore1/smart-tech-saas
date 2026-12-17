import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CloudinaryService } from '../../cloudinary/cloudinary.service';
import { CANONICAL_HR_FIELDS, calculateLengthOfStay, deriveReturnStaffType, detectCanonicalField, extractHeaderOptions, normalizeReturnStaffType, resolveCanonicalFieldKey, resolveExactCanonicalFieldKey, splitStaffName, MOE_NON_TEACHING_HEADERS, INSTITUTIONAL_LOOKUP_SEEDS, ZAMBIA_GEOGRAPHY_SEEDS } from './institutional-returns.registry';
import { normalizeStaffReturnSchool } from './school-header.utils';
import { StaffFieldAiService } from './staff-field-ai.service';
import * as ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class StaffTemplateService {
  private readonly logger = new Logger(StaffTemplateService.name);

  constructor(private prisma: PrismaService, private cloudinary: CloudinaryService, private fieldAi: StaffFieldAiService) {}

  private normalizeTemplateConfig(config: any) {
    const value = config && typeof config === 'object' ? config : {};
    if (Array.isArray(value.sheets) && value.sheets.length) {
      const usedKeys = new Set<string>();
      const usedNames = new Set<string>();
      const sheets = value.sheets.map((sheet: any, index: number) => {
        const isMain = index === 0;
        let key = String(sheet?.key || (isMain ? 'main' : `sheet_${index}`)).trim() || (isMain ? 'main' : `sheet_${index}`);
        while (usedKeys.has(key)) key = `${key}_${index}`;
        usedKeys.add(key);

        const fallbackLabel = isMain ? (value.sheetLabel || value.sheetName || 'Main Return') : `Additional Return ${index}`;
        let label = String(sheet?.label || sheet?.name || fallbackLabel).trim() || fallbackLabel;
        if (!isMain && /^main return$/i.test(label)) label = `Additional Return ${index}`;
        let name = String(sheet?.name || label).trim() || label;
        if (!isMain && /^main return$/i.test(name)) name = label;
        let uniqueName = name;
        let suffix = 2;
        while (usedNames.has(uniqueName.toLowerCase())) uniqueName = `${name} ${suffix++}`;
        usedNames.add(uniqueName.toLowerCase());

        return {
          ...sheet,
          key,
          name: uniqueName,
          label,
          headerRow: Number(sheet?.headerRow || (isMain ? value.headerRow || 4 : 1)),
          dataStartRow: Number(sheet?.dataStartRow || Number(sheet?.headerRow || (isMain ? value.headerRow || 4 : 1)) + 1),
          workbookAsset: sheet?.workbookAsset || value.workbookAsset,
          inheritInstitutionHeader: sheet?.inheritInstitutionHeader !== false,
        };
      });
      return { ...value, sheets };
    }
    const headerRow = Number(value.headerRow || 4);
    return {
      ...value,
      sheets: [{
        key: 'main',
        name: value.sheetName || 'Staff Return',
        label: value.sheetLabel || value.sheetName || 'Main Return',
        headerRow,
        dataStartRow: Number(value.dataStartRow || headerRow + 1),
        workbookAsset: value.workbookAsset,
        inheritInstitutionHeader: true,
      }],
    };
  }

  getCanonicalFields() {
    return CANONICAL_HR_FIELDS;
  }

  async getInstitutionalReturns(schoolId: string) {
    await this.ensureInstitutionalLookups(schoolId);
    await this.ensureOfficialTemplates(schoolId);
    const [templates, submissions] = await Promise.all([
      this.prisma.staffReturnTemplate.findMany({ where: { schoolId, isActive: true }, include: { _count: { select: { submissions: true } } }, orderBy: { updatedAt: 'desc' } }),
      this.findAllSubmissions(schoolId),
    ]);
    return { templates, submissions };
  }

  async getInstitutionalLookups(schoolId: string, category?: string) {
    await this.ensureInstitutionalLookups(schoolId);
    return this.prisma.institutionalLookupValue.findMany({
      where: { active: true, ...(category ? { category } : {}), OR: [{ schoolId: null }, { schoolId }] },
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }, { label: 'asc' }],
    });
  }

  async addInstitutionalLookup(schoolId: string, data: { category: string; label: string; parentCode?: string }) {
    const label = String(data.label || '').trim();
    if (!label) throw new BadRequestException('Lookup value is required');
    const code = label.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    return this.prisma.institutionalLookupValue.upsert({
      where: { schoolId_category_code: { schoolId, category: data.category, code } },
      update: { label, parentCode: data.parentCode, active: true },
      create: { schoolId, category: data.category, code, label, parentCode: data.parentCode, sortOrder: 9999 },
    });
  }

  private async ensureInstitutionalLookups(schoolId: string) {
    const seeds = [...INSTITUTIONAL_LOOKUP_SEEDS, ...ZAMBIA_GEOGRAPHY_SEEDS];
    const controlledCategories = ['HIGHEST_ACADEMIC', 'EDUCATION_LEVEL'];
    for (const category of controlledCategories) {
      const desiredCodes = seeds.filter((seed) => seed.category === category).map((seed) => seed.code);
      await this.prisma.institutionalLookupValue.updateMany({
        where: { schoolId: null, category, code: { notIn: desiredCodes } },
        data: { active: false },
      });
      for (const seed of seeds.filter((item) => item.category === category)) {
        await this.prisma.institutionalLookupValue.updateMany({
          where: { schoolId: null, category: seed.category, code: seed.code },
          data: { label: seed.label, sortOrder: seed.sortOrder ?? 0, active: true },
        });
      }
    }
    const existing = await this.prisma.institutionalLookupValue.findMany({
      where: { schoolId: null },
      select: { category: true, code: true },
    });
    const existingKeys = new Set(existing.map((value) => `${value.category}:${value.code}`));
    const missing = seeds.filter((seed) => !existingKeys.has(`${seed.category}:${seed.code}`));
    if (missing.length) {
      await this.prisma.institutionalLookupValue.createMany({
        data: missing.map((seed) => ({ ...seed, schoolId: null })),
        skipDuplicates: true,
      });
    }
  }

  private async ensureOfficialTemplates(schoolId: string) {
    const definitions = [
      { code: 'DISTRICT_TEACHING_STAFF_2026', name: '2026 District Teaching Staff Return', sheetName: 'Teacher Info', nonTeaching: false, workbook: '2026 Teaching Staff Template-September.xlsx', headerRow: 1 },
      { code: 'MOE_TEACHING_STAFF_2026', name: '2026 MoE Teaching Staffing Return', sheetName: '8 A. Teaching Staffing', nonTeaching: false, workbook: '2026 MoE Revised ASC and Statistical Tables Final-September.xlsx', headerRow: 4 },
      { code: 'MOE_NON_TEACHING_STAFF_2026', name: '2026 MoE Non-Teaching Staffing Return', sheetName: '8 B. Non- Teaching Staffing', nonTeaching: true, workbook: '2026 MoE Revised ASC and Statistical Tables Final-September.xlsx', headerRow: 4 },
    ];
    for (const definition of definitions) {
      const existing = await this.prisma.staffReturnTemplate.findFirst({ where: { schoolId, templateCode: definition.code, version: '2026-v1' } });
      if (existing) continue;
      const headers = definition.code === 'DISTRICT_TEACHING_STAFF_2026' ? [
        'SN','Province','District','School Name','EMIS NO.','Location (Rural/Urban/Remote)','Running Agency','Surname','First Name','NRC Number','MAN/TS Number','Employee Number','Date of Birth (DD/MM/YYYY)','Sex','Date of First Appointment to the Teaching Service (DD/MM/YYYY)','Date of Appointment to the Current Post (DD/MM/YYYY)','Marital Status','Differently Abled','Nationality','Substantive Position','Current Position','Highest Level of Education','Highest Teacher Qualification','Additional Responsibilities','Type of In-ServiceTraining Attended (Include CPDs)','Employment Status ','Main Grade Taught ','Staff Presence','Employer','Subject Being Taught (A)','Subject Being Taught (B)','Subject Qualified to Teach (A)','Subject Qualified to Teach (B)','Number of Days Absent',
      ] : definition.nonTeaching ? MOE_NON_TEACHING_HEADERS : [
        'SN','School Name','Province','District','Constituency','Ward','Zone','Location (Rural/Urban)','Running Agency','Type of School (Secondary, Primary, ECE Centre)','EMIS No.','DISTANCE FROM DEB OFFICE','Surname','First Name','NRC Number','MAN/TS Number','Employee Number','Date of Birth (DD/MM/YYYY)','Sex','Date of First Appointment to the Teaching Service (DD/MM/YYYY)','Date of Appointment to the Current Post (DD/MM/YYYY)','Marital Status','Differently Abled','Nationality','Substantive Position','Current Position','Highest Level of Education','Highest Teacher Qualification','Additional Responsibilities','Type of In-ServiceTraining Attended (Include CPDs)','Employment Status ','Main Grade Taught ','Staff Presence','Employer','Subject Being Taught (A)','Subject Being Taught (B)','Subject Qualified to Teach (A)','Subject Qualified to Teach (B)','Number of Days Absent',
      ];
      await this.prisma.staffReturnTemplate.create({
        data: {
          schoolId, templateCode: definition.code, version: '2026-v1', status: 'PUBLISHED', authority: 'MINISTRY_OF_EDUCATION',
          name: definition.name, returnType: 'ANNUAL', category: definition.nonTeaching ? 'NON_TEACHING_STAFF' : 'TEACHING_STAFF',
           config: { sheetName: definition.sheetName, headerRow: definition.headerRow, dataStartRow: definition.headerRow + 1, workbookAsset: definition.workbook, staffType: definition.nonTeaching ? 'NON_TEACHING' : 'TEACHING', sheets: [{ key: 'main', name: definition.sheetName, label: definition.sheetName, headerRow: definition.headerRow, dataStartRow: definition.headerRow + 1, workbookAsset: definition.workbook, inheritInstitutionHeader: true }] } as any,
          columns: { create: headers.map((label, index) => {
            const match = detectCanonicalField(label);
            const normalizedLabel = label.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
            const key = ['sn', 'serial', 'serialnumber'].includes(normalizedLabel) ? 'return.serialNumber' : (match?.field.key || `unmapped.${index + 1}`);
            return { columnName: key, columnLabel: label, columnOrder: index, dataType: match?.field.type || 'text', isRequired: label.trim().toLowerCase() !== 'sn', validationRules: { source: key, confidence: match?.confidence || 0 } as any };
          }) },
        },
      });
    }
  }

  async quickCompile(data: { templateId: string; schoolId: string; period: string; performedBy?: string }) {
    const template = await this.prisma.staffReturnTemplate.findFirst({
      where: { id: data.templateId, schoolId: data.schoolId },
      include: { columns: { orderBy: { columnOrder: 'asc' } } },
    });
    if (!template) throw new NotFoundException('Return template not found');
    const config = (template.config || {}) as any;
    const schoolRecord = await this.prisma.school.findUnique({ where: { id: data.schoolId } });
    const school = schoolRecord ? normalizeStaffReturnSchool(schoolRecord) : schoolRecord;
    if (!school) throw new NotFoundException('School profile not found');
    const configuredStaffType = String(config.staffType || 'TEACHING').toUpperCase();
    const staffType = configuredStaffType === 'BOTH' ? 'BOTH' : normalizeReturnStaffType(configuredStaffType) || 'TEACHING';
    await this.ensureStaffProfilesFromTeachers(data.schoolId);
    const [allProfiles, teacherDirectory] = await Promise.all([
      this.prisma.staffHrProfile.findMany({
      where: {
        schoolId: data.schoolId,
        employmentStatus: { notIn: ['INACTIVE', 'TERMINATED', 'TRANSFERRED', 'RETIRED', 'RESIGNED'] },
      },
      include: { qualifications: true, positions: true }, orderBy: { teacherName: 'asc' },
      }),
      this.prisma.teacher.findMany({ where: { schoolId: data.schoolId }, include: { user: true, departmentRel: true } }),
    ]);
    const teacherById = new Map(teacherDirectory.map((teacher: any) => [teacher.id, teacher]));
    const profiles = allProfiles.filter((profile: any) => staffType === 'BOTH' || deriveReturnStaffType(teacherById.get(profile.staffId), profile) === staffType);
    const teacherIds = profiles.map((profile: any) => profile.staffId).filter(Boolean);
    const subjectAssignments = teacherIds.length
      ? await this.prisma.teachingAssignment.findMany({
          where: {
            schoolId: data.schoolId,
            teacher: { teacher: { id: { in: teacherIds } } },
            academicYear: { isCurrent: true },
          },
          select: {
            teacher: { select: { teacher: { select: { id: true } } } },
            subject: { select: { name: true } },
            class: { select: { levelType: { select: { name: true } } } },
          },
        })
      : [];
    const assignedSubjectsByTeacher = new Map<string, string[]>();
    const assignedGradesByTeacher = new Map<string, string[]>();
    for (const assignment of subjectAssignments) {
      const teacherId = assignment.teacher.teacher?.id;
      if (!teacherId) continue;
      const subjectName = String(assignment.subject.name || '').trim();
      if (subjectName) {
        const subjects = assignedSubjectsByTeacher.get(teacherId) || [];
        if (!subjects.includes(subjectName)) subjects.push(subjectName);
        assignedSubjectsByTeacher.set(teacherId, subjects);
      }
      const gradeName = String(assignment.class.levelType.name || '').trim();
      if (gradeName) {
        const grades = assignedGradesByTeacher.get(teacherId) || [];
        if (!grades.includes(gradeName)) grades.push(gradeName);
        assignedGradesByTeacher.set(teacherId, grades);
      }
    }
    for (const subjects of assignedSubjectsByTeacher.values()) subjects.sort((a, b) => a.localeCompare(b));
    for (const grades of assignedGradesByTeacher.values()) grades.sort((a, b) => a.localeCompare(b));

    const rows = profiles.map((profile: any, index) => {
      const teacher = teacherById.get(profile.staffId) as any;
      const teacherName = profile.teacherName || `${teacher?.user?.firstName || ''} ${teacher?.user?.lastName || ''}`.trim();
      const name = splitStaffName(teacherName);
      const assignedSubjects = assignedSubjectsByTeacher.get(profile.staffId) || [];
      const assignedGrades = assignedGradesByTeacher.get(profile.staffId) || [];
      const hasAssignedSubjects = assignedSubjects.length > 0;
      const canonical: Record<string, any> = {
        'staff.surname': name.surname, 'staff.firstName': name.firstName, 'staff.middleName': name.middleName,
        'staff.nrcNumber': profile.nrcNumber, 'staff.manTsNumber': profile.tsNumber, 'staff.employeeNumber': teacher?.employeeNo || profile.employeeNumber,
        'staff.dateOfBirth': profile.dateOfBirth, 'staff.gender': profile.gender, 'staff.firstAppointmentDate': profile.dateOfFirstAppointment,
        'staff.currentPostAppointmentDate': profile.dateOfPresentAppointment, 'staff.maritalStatus': profile.maritalStatus,
        'staff.differentlyAbled': profile.dynamicFields?.differentlyAbled, 'staff.nationality': profile.nationality,
        'staff.district': profile.district, 'staff.department': teacher?.department || teacher?.departmentRel?.name || profile.dynamicFields?.department,
         'staff.currentStation': school.name, 'staff.lengthOfService': profile.dynamicFields?.lengthOfService || calculateLengthOfStay(profile.dateOfFirstAppointment), 'staff.lengthOfStayAtCurrentStation': profile.dynamicFields?.lengthOfStayAtCurrentStation || calculateLengthOfStay(profile.dateOfPresentAppointment),
        'staff.substantivePosition': profile.substantivePosition, 'staff.substantiveScale': profile.substantiveScale, 'staff.payrollPoint': profile.payrollPoint, 'staff.currentPosition': profile.currentPosition || profile.actingPosition,
        'staff.highestLevelOfEducation': profile.academicQualification, 'staff.highestTeacherQualification': profile.professionalQualification || profile.qualifications?.[0]?.qualificationName,
        'staff.additionalResponsibilities': profile.administration, 'staff.inServiceTraining': profile.dynamicFields?.inServiceTraining,
        'staff.employmentStatus': profile.employmentStatus, 'staff.mainGradeTaught': assignedGrades.length ? assignedGrades.join(', ') : profile.gradeLevel,
         'staff.staffPresence': profile.dynamicFields?.staffPresence || profile.dynamicFields?.availability, 'staff.reasonForNonAvailability': profile.dynamicFields?.reasonForNonAvailability, 'staff.staffType': deriveReturnStaffType(teacher, profile), 'staff.employer': profile.dynamicFields?.employer,
        'staff.subjectBeingTaughtA': hasAssignedSubjects ? assignedSubjects[0] : profile.dynamicFields?.subjectBeingTaughtA,
        'staff.subjectBeingTaughtB': hasAssignedSubjects ? assignedSubjects[1] || '' : profile.dynamicFields?.subjectBeingTaughtB,
        'staff.subjectQualifiedToTeachA': hasAssignedSubjects ? assignedSubjects[0] : profile.dynamicFields?.subjectQualifiedToTeachA,
        'staff.subjectQualifiedToTeachB': hasAssignedSubjects ? assignedSubjects[1] || '' : profile.dynamicFields?.subjectQualifiedToTeachB,
        'staff.numberOfDaysAbsent': profile.dynamicFields?.numberOfDaysAbsent ?? 0,
        'staff.phoneNumber': profile.phoneNumber || teacher?.user?.phone,
        'staff.emailAddress': profile.emailAddress || teacher?.user?.email,
        'staff.fullName': teacherName,
        'staff.highestAcademicQualification': profile.academicQualification,
        'school.name': school.name, 'school.province': school.province, 'school.district': school.district,
        'school.constituency': (school as any).constituency, 'school.ward': (school as any).ward, 'school.zone': (school as any).zone,
        'school.location': (school as any).locationType, 'school.runningAgency': (school as any).runningAgency,
        'school.type': (school as any).schoolType, 'school.emisNumber': (school as any).emisNumber,
        'school.distanceFromDebOffice': (school as any).distanceFromDebOffice, 'return.serialNumber': index + 1,
      };
      const values: Record<string, any> = {};
      for (const column of template.columns) {
        const sourceKey = resolveCanonicalFieldKey(column);
        const dynamicKey = sourceKey.replace(/^staff\./, '');
        values[column.columnName] = canonical[sourceKey] ?? profile.dynamicFields?.[dynamicKey] ?? profile.dynamicFields?.[column.columnName] ?? '';
      }
      const missing = template.columns.filter((column) => column.isRequired && this.isMissingValue(values[column.columnName])).map((column) => ({ key: column.columnName, label: column.columnLabel }));
      return { staffId: profile.staffId, staffName: teacherName || 'Staff member', status: missing.length ? 'INCOMPLETE' : 'COMPLETE', missing, values };
    });
    const duplicateIssues = this.findDuplicateIdentityIssues(profiles);
    const snapshot = { templateId: template.id, templateCode: template.templateCode, templateVersion: template.version, period: data.period, school, generatedAt: new Date().toISOString(), generatedBy: data.performedBy, staffPopulation: rows.map((row) => row.staffId), validationIssues: duplicateIssues, rows };
    const existingDraft = await this.prisma.staffReturnSubmission.findFirst({
      where: { templateId: template.id, schoolId: data.schoolId, period: data.period, status: 'DRAFT' },
      orderBy: { updatedAt: 'desc' },
    });
    const submission = existingDraft
      ? await this.prisma.staffReturnSubmission.update({
          where: { id: existingDraft.id },
          data: { academicYear: data.period, data: rows as any, snapshot: snapshot as any, templateVersion: template.version },
        })
      : await this.prisma.staffReturnSubmission.create({
          data: { templateId: template.id, schoolId: data.schoolId, period: data.period, academicYear: data.period, status: 'DRAFT', data: rows as any, snapshot: snapshot as any, templateVersion: template.version },
        });
    try {
      await this.createAuditLog({ submissionId: submission.id, schoolId: data.schoolId, action: 'QUICK_COMPILE', entityType: 'INSTITUTIONAL_RETURN', entityId: submission.id, performedBy: data.performedBy, metadata: { templateVersion: template.version, detectedStaff: rows.length, missingFields: rows.reduce((count, row) => count + row.missing.length, 0) } });
    } catch (error: any) {
      this.logger.warn(`Staff return ${submission.id} loaded, but quick-compile audit logging failed: ${error?.message || error}`);
    }
    return { ...submission, summary: { detected: rows.length, complete: rows.filter((row) => row.status === 'COMPLETE').length, incomplete: rows.filter((row) => row.status === 'INCOMPLETE').length, invalid: duplicateIssues.length }, validationIssues: duplicateIssues };
  }

  private async ensureStaffProfilesFromTeachers(schoolId: string) {
    const teachers = await this.prisma.teacher.findMany({ where: { schoolId }, include: { user: true } });
    for (const teacher of teachers) {
      const existing = await this.prisma.staffHrProfile.findUnique({ where: { staffId: teacher.id } });
      if (existing) continue;
      const teacherName = `${teacher.user?.firstName || ''} ${teacher.user?.lastName || ''}`.trim() || 'Unnamed staff';
      try {
        await this.prisma.staffHrProfile.create({
          data: {
            staffId: teacher.id,
            schoolId,
            teacherName,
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
      } catch (error: any) {
        this.logger.warn(`Could not load teacher ${teacher.id} into Staff Return profiles: ${error?.message || error}`);
      }
    }
  }

  private findDuplicateIdentityIssues(profiles: any[]) {
    const issues: { message: string; staffIds: string[] }[] = [];
    for (const field of ['nrcNumber', 'tsNumber', 'employeeNumber']) {
      const groups = new Map<string, string[]>();
      for (const profile of profiles) {
        const value = String(profile[field] || '').trim().toLowerCase();
        if (value) groups.set(value, [...(groups.get(value) || []), profile.staffId]);
      }
      for (const ids of groups.values()) if (ids.length > 1) issues.push({ message: `Duplicate ${field} found for ${ids.length} staff records.`, staffIds: ids });
    }
    return issues;
  }

  // ── Templates ──

  async uploadTemplate(schoolId: string, file: Express.Multer.File, options: { title?: string; staffType?: string; returnType?: string; category?: string } = {}) {
    if (!file?.buffer?.length) throw new BadRequestException('An Excel workbook is required');
    const extension = path.extname(file.originalname || '').toLowerCase();
    if (!['.xlsx', '.xlsm'].includes(extension)) throw new BadRequestException('Only .xlsx or .xlsm workbooks are supported');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.buffer);
    if (!workbook.worksheets.length) throw new BadRequestException('The workbook does not contain any worksheets');

    const sourceBase = path.basename(file.originalname, extension).replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').toUpperCase() || 'STAFF_RETURN';
    const templateCode = `UPLOADED_${sourceBase}`.slice(0, 180);
    const previousVersions = await this.prisma.staffReturnTemplate.findMany({ where: { schoolId, templateCode }, select: { version: true } });
    const nextVersion = previousVersions.reduce((highest, item) => Math.max(highest, Number(String(item.version || '').match(/\d+$/)?.[0] || 0)), 0) + 1;
    const storedName = `${Date.now()}-${path.basename(file.originalname).replace(/[^a-z0-9._-]/gi, '_')}`;
    let workbookAssetUrl = '';
    if (this.cloudinary.isConfigured) {
      const uploaded = await this.cloudinary.uploadBuffer(file.buffer, {
        folder: 'staff-return-templates',
        publicId: storedName,
        fileName: storedName,
        resourceType: 'raw',
      });
      workbookAssetUrl = uploaded.secureUrl || uploaded.url;
      if (!workbookAssetUrl) throw new BadRequestException('Template storage did not return a file URL');
    } else {
      const assetDirectory = process.env.HR_PROFILE_DOCS_DIR || path.join(process.cwd(), 'hr_profile_docs');
      fs.mkdirSync(assetDirectory, { recursive: true });
      fs.writeFileSync(path.join(assetDirectory, storedName), file.buffer);
    }

    const sheets: any[] = [];
    const columns: any[] = [];
    let teachingSignals = 0;
    let nonTeachingSignals = 0;
    workbook.worksheets.forEach((worksheet, sheetIndex) => {
      const header = this.detectWorkbookHeader(worksheet);
      if (!header.headers.length) return;
      const key = sheetIndex === 0 ? 'main' : `sheet_${sheetIndex}`;
      const sheetName = String(worksheet.name || `Sheet ${sheetIndex + 1}`).trim();
      sheets.push({ key, name: sheetName, label: sheetName, headerRow: header.row, dataStartRow: header.row + 1, workbookAsset: storedName, inheritInstitutionHeader: true });
      header.headers.forEach((label, index) => {
        const originalLabel = String(label || '').trim();
        if (!originalLabel) return;
        const match = detectCanonicalField(originalLabel);
        const lower = originalLabel.toLowerCase();
        if (/subject|grade taught|teacher qualification|teaching service|current post/i.test(lower)) teachingSignals++;
        if (/non[- ]?teaching|support staff|auxiliary|bursar|secretary|driver|grounds?man/i.test(lower)) nonTeachingSignals++;
        const source = match?.field.key || `unmapped.${key}.${index + 1}`;
        columns.push({
          columnName: `imported.${key}.${index + 1}`,
          columnLabel: originalLabel,
          columnOrder: index,
          dataType: match?.field.type || 'text',
          options: extractHeaderOptions(originalLabel),
          isRequired: !/^sn$|^serial( number)?$/i.test(originalLabel),
          validationRules: { sheetKey: key, source, sourceHeader: originalLabel, mappingConfidence: match?.confidence || 0 },
        });
      });
    });
    if (!sheets.length || !columns.length) throw new BadRequestException('No usable header rows were found in the workbook');

    const aiMappings = await this.fieldAi.interpretHeaders(columns.map((column) => column.columnLabel));
    for (const column of columns) {
      const exact = resolveExactCanonicalFieldKey(column.columnLabel);
      const detected = detectCanonicalField(column.columnLabel);
      const ai = aiMappings[column.columnLabel];
      if (!exact && ai && (!detected || detected.confidence < 0.99)) {
        column.validationRules = {
          ...column.validationRules,
          source: ai.key,
          mappingConfidence: ai.confidence,
          mappingOrigin: 'ai',
        };
      }
    }

    const inferredStaffType = teachingSignals && nonTeachingSignals ? 'BOTH' : nonTeachingSignals ? 'NON_TEACHING' : 'TEACHING';
    const staffType = ['TEACHING', 'NON_TEACHING', 'BOTH'].includes(String(options.staffType || '').toUpperCase()) ? String(options.staffType).toUpperCase() : inferredStaffType;
    const title = String(options.title || sourceBase.replace(/_/g, ' ')).trim();
    return this.prisma.staffReturnTemplate.create({
      data: {
        schoolId, name: title, description: `Imported from ${file.originalname}`, returnType: options.returnType || 'ANNUAL', category: options.category || 'DISTRICT',
        templateCode, version: String(nextVersion), status: 'DRAFT', authority: 'DISTRICT_OR_PROVINCIAL', fileType: extension.slice(1),
        config: { workbookAsset: storedName, workbookAssetUrl, originalFileName: file.originalname, staffType, sheets, importedAt: new Date().toISOString(), mappingVersion: 1 } as any,
        columns: { create: columns },
      },
      include: { columns: { orderBy: { columnOrder: 'asc' } } },
    });
  }

  private detectWorkbookHeader(worksheet: ExcelJS.Worksheet) {
    let best = { row: 1, headers: [] as string[], score: -1 };
    const limit = Math.min(worksheet.rowCount, 30);
    for (let rowNumber = 1; rowNumber <= limit; rowNumber++) {
      const row = worksheet.getRow(rowNumber);
      const headers: string[] = [];
      const labelCounts = new Map<string, number>();
      let nonEmpty = 0;
      let mapped = 0;
      for (let column = 1; column <= Math.max(row.cellCount, worksheet.columnCount); column++) {
        const value = row.getCell(column).value;
        const label = value === null || value === undefined ? '' : String(typeof value === 'object' && 'text' in (value as any) ? (value as any).text : value).trim();
        headers[column - 1] = label;
        if (!label) continue;
        nonEmpty++;
        const normalizedLabel = label.replace(/\s+/g, ' ').trim().toLowerCase();
        labelCounts.set(normalizedLabel, (labelCounts.get(normalizedLabel) || 0) + 1);
        if (detectCanonicalField(label)) mapped++;
      }
      const uniqueLabels = labelCounts.size;
      if (nonEmpty < 2 || uniqueLabels < 2 || this.isWorkbookTitleRow(headers, labelCounts)) continue;
      const score = uniqueLabels * 3 + mapped * 2 - (nonEmpty - uniqueLabels) * 2;
      if (score > best.score) best = { row: rowNumber, headers, score };
    }
    return best.score < 0 ? { row: 1, headers: [], score: 0 } : best;
  }

  private isWorkbookTitleLabel(label: string) {
    const normalized = String(label || '').replace(/\s+/g, ' ').trim().toLowerCase();
    return /sp\s*pmec|\btemplate\b.*\bsubmission\b.*\bstaff\b.*\breturns?\b|\bstaff returns?\b.*\bfinal\b/i.test(normalized);
  }

  private isWorkbookTitleRow(labels: string[], labelCounts: Map<string, number>) {
    const nonEmpty = labels.filter(Boolean).length;
    if (nonEmpty < 2 || labelCounts.size < 2) return true;
    const repeatedLabels = Math.max(0, ...labelCounts.values());
    const titleLabels = labels.filter((label) => this.isWorkbookTitleLabel(label)).length;
    if (titleLabels > 0 && nonEmpty - titleLabels < 2) return true;
    return repeatedLabels > 1 && labelCounts.size / nonEmpty < 0.6;
  }

  private isCorruptImportedTemplate(template: any) {
    const config = template?.config as any;
    if (!config?.workbookAssetUrl && !config?.workbookAsset) return false;
    const labels = (template?.columns || [])
      .map((column: any) => String(column?.columnLabel || '').replace(/\s+/g, ' ').trim().toLowerCase())
      .filter(Boolean);
    if (labels.length < 3) return false;
    const distinctLabels = new Set(labels).size;
    const titleLabels = labels.filter((label) => this.isWorkbookTitleLabel(label)).length;
    return distinctLabels <= 2 || titleLabels / labels.length > 0.6;
  }

  private async repairImportedTemplateHeaders(template: any) {
    const config = this.normalizeTemplateConfig(template?.config) as any;
    const workbook = new ExcelJS.Workbook();
    if (config?.workbookAssetUrl) {
      const response = await fetch(config.workbookAssetUrl);
      if (!response.ok) return;
      await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
    } else if (config?.workbookAsset) {
      const assetDirectory = process.env.HR_PROFILE_DOCS_DIR || path.join(process.cwd(), 'hr_profile_docs');
      await workbook.xlsx.readFile(path.join(assetDirectory, config.workbookAsset));
    } else {
      return;
    }

    const updates: any[] = [];
    let configChanged = false;
    for (const [index, sheet] of (config.sheets || []).entries()) {
      const worksheet = workbook.getWorksheet(String(sheet?.name || sheet?.label || '')) || workbook.worksheets[index];
      if (!worksheet) continue;
      const header = this.detectWorkbookHeader(worksheet);
      if (!header.headers.length) continue;
      if (Number(sheet.headerRow) !== header.row) {
        sheet.headerRow = header.row;
        sheet.dataStartRow = header.row + 1;
        configChanged = true;
      }
      const sheetColumns = (template?.columns || []).filter((column: any) =>
        String((column.validationRules as any)?.sheetKey || 'main') === String(sheet.key || 'main'),
      );
      for (const column of sheetColumns) {
        const label = String(header.headers[Number(column.columnOrder || 0)] || '').trim();
        if (!label || String(column.columnLabel || '').trim() === label) continue;
        const match = detectCanonicalField(label);
        updates.push(this.prisma.staffReturnColumn.update({
          where: { id: column.id },
          data: {
              columnLabel: label,
              options: extractHeaderOptions(label) as any,
              validationRules: {
              ...((column.validationRules as any) || {}),
              source: match?.field.key || `unmapped.${sheet.key || 'main'}.${Number(column.columnOrder || 0) + 1}`,
              sourceHeader: label,
              mappingConfidence: match?.confidence || 0,
            },
          },
        }));
      }
    }
    if (configChanged) {
      updates.push(this.prisma.staffReturnTemplate.update({
        where: { id: template.id },
        data: { config: config as any },
      }));
    }
    if (updates.length) await this.prisma.$transaction(updates);
  }

  async findAllTemplates(schoolId: string) {
    return this.prisma.staffReturnTemplate.findMany({
      where: { schoolId },
      include: {
        columns: { orderBy: { columnOrder: 'asc' } },
        _count: { select: { submissions: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async findTemplateById(id: string, schoolId: string) {
    const template = await this.prisma.staffReturnTemplate.findUnique({
      where: { id },
      include: {
        columns: { orderBy: { columnOrder: 'asc' } },
        submissions: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });

    if (!template || template.schoolId !== schoolId) {
      throw new NotFoundException('Template not found');
    }

    if (this.isCorruptImportedTemplate(template)) {
      await this.repairImportedTemplateHeaders(template).catch((error) =>
        this.logger.warn(`Could not repair imported template headers: ${error.message}`),
      );
      const repaired = await this.prisma.staffReturnTemplate.findUnique({
        where: { id },
        include: {
          columns: { orderBy: { columnOrder: 'asc' } },
          submissions: { orderBy: { createdAt: 'desc' }, take: 10 },
        },
      });
      if (repaired) return { ...repaired, config: this.normalizeTemplateConfig(repaired.config) };
    }

    return { ...template, config: this.normalizeTemplateConfig(template.config) };
  }

  async createTemplate(data: {
    name: string;
    description?: string;
    schoolId: string;
    returnType?: string;
    category?: string;
    columns?: {
      columnName: string;
      columnLabel: string;
      columnOrder: number;
      dataType?: string;
      isRequired?: boolean;
      width?: number;
      alignment?: string;
    }[];
  }) {
    const template = await this.prisma.staffReturnTemplate.create({
      data: {
        name: data.name,
        description: data.description,
        schoolId: data.schoolId,
        returnType: data.returnType || 'MONTHLY',
        category: data.category || 'DISTRICT',
        columns: data.columns
          ? {
              create: data.columns.map((col) => ({
                columnName: col.columnName,
                columnLabel: col.columnLabel,
                columnOrder: col.columnOrder,
                dataType: col.dataType || 'string',
                isRequired: col.isRequired || false,
                width: col.width || 120,
                alignment: col.alignment || 'left',
              })),
            }
          : undefined,
      },
      include: {
        columns: { orderBy: { columnOrder: 'asc' } },
      },
    });

    return template;
  }

  async updateTemplate(
    id: string,
    schoolId: string,
    data: {
      name?: string;
      description?: string;
      returnType?: string;
      isActive?: boolean;
      isDefault?: boolean;
      category?: string;
      config?: any;
    },
  ) {
    const existing = await this.prisma.staffReturnTemplate.findUnique({
      where: { id },
    });

    if (!existing || existing.schoolId !== schoolId) {
      throw new NotFoundException('Template not found');
    }

    return this.prisma.staffReturnTemplate.update({
      where: { id },
      data: {
        name: data.name,
        description: data.description,
        returnType: data.returnType,
        isActive: data.isActive,
        isDefault: data.isDefault,
        category: data.category,
        config: data.config !== undefined ? (this.normalizeTemplateConfig(data.config) as any) : undefined,
      },
      include: {
        columns: { orderBy: { columnOrder: 'asc' } },
      },
    });
  }

  async deleteTemplate(id: string, schoolId: string) {
    const existing = await this.prisma.staffReturnTemplate.findUnique({
      where: { id },
    });

    if (!existing || existing.schoolId !== schoolId) {
      throw new NotFoundException('Template not found');
    }

    await this.prisma.staffReturnTemplate.delete({ where: { id } });

    return { message: 'Template deleted successfully' };
  }

  async duplicateTemplate(id: string, schoolId: string, newName: string) {
    const existing = await this.prisma.staffReturnTemplate.findUnique({
      where: { id },
      include: { columns: true },
    });

    if (!existing || existing.schoolId !== schoolId) {
      throw new NotFoundException('Template not found');
    }

    return this.prisma.staffReturnTemplate.create({
      data: {
        name: newName || `${existing.name} (Copy)`,
        description: existing.description,
        schoolId: existing.schoolId,
        returnType: existing.returnType,
        category: existing.category,
        config: existing.config as any,
        columns: {
          create: existing.columns.map((col) => ({
            columnName: col.columnName,
            columnLabel: col.columnLabel,
            columnOrder: col.columnOrder,
            dataType: col.dataType,
            isRequired: col.isRequired,
            isVisible: col.isVisible,
            isEditable: col.isEditable,
            width: col.width,
            alignment: col.alignment,
            fontStyle: col.fontStyle,
            backgroundColor: col.backgroundColor,
            defaultValue: col.defaultValue,
            options: col.options as any,
            validationRules: col.validationRules as any,
          })),
        },
      },
      include: {
        columns: { orderBy: { columnOrder: 'asc' } },
      },
    });
  }

  // ── Columns ──

  async addColumn(
    templateId: string,
    schoolId: string,
    data: {
      columnName: string;
      columnLabel: string;
      columnOrder: number;
      dataType?: string;
      isRequired?: boolean;
      width?: number;
      alignment?: string;
      defaultValue?: string;
      validationRules?: any;
    },
  ) {
    const template = await this.prisma.staffReturnTemplate.findUnique({
      where: { id: templateId },
    });

    if (!template || template.schoolId !== schoolId) {
      throw new NotFoundException('Template not found');
    }

    return this.prisma.staffReturnColumn.create({
      data: {
        templateId,
        columnName: data.columnName,
        columnLabel: data.columnLabel,
        columnOrder: data.columnOrder,
        dataType: data.dataType || 'string',
        isRequired: data.isRequired || false,
        width: data.width || 120,
        alignment: data.alignment || 'left',
        defaultValue: data.defaultValue,
        validationRules: data.validationRules !== undefined ? (data.validationRules as any) : undefined,
      },
    });
  }

  async insertColumn(
    templateId: string,
    schoolId: string,
    data: {
      selectedColumnId: string;
      direction: 'before' | 'after';
      columnName: string;
      columnLabel: string;
      dataType?: string;
      isRequired?: boolean;
      width?: number;
      alignment?: string;
      validationRules?: any;
    },
  ) {
    const template = await this.prisma.staffReturnTemplate.findUnique({
      where: { id: templateId },
      include: { columns: { orderBy: { columnOrder: 'asc' } } },
    });
    if (!template || template.schoolId !== schoolId) throw new NotFoundException('Template not found');
    const selectedColumn = template.columns.find((column) => column.id === data.selectedColumnId);
    const sheetKey = (data.validationRules as any)?.sheetKey || (selectedColumn?.validationRules as any)?.sheetKey || 'main';
    const sheetColumns = template.columns.filter((column) => String((column.validationRules as any)?.sheetKey || 'main') === String(sheetKey));
    const selectedIndex = sheetColumns.findIndex((column) => column.id === data.selectedColumnId);
    if (selectedIndex < 0) throw new NotFoundException('Selected column not found');
    const insertOrder = selectedIndex + (data.direction === 'after' ? 2 : 1);

    return this.prisma.$transaction(async (tx) => {
      for (const column of sheetColumns.filter((item) => item.columnOrder >= insertOrder)) {
        await tx.staffReturnColumn.update({ where: { id: column.id }, data: { columnOrder: { increment: 1 } } });
      }
      return tx.staffReturnColumn.create({
        data: {
          templateId,
          columnName: data.columnName,
          columnLabel: data.columnLabel,
          columnOrder: insertOrder,
          dataType: data.dataType || 'string',
          isRequired: data.isRequired || false,
          width: data.width || 120,
          alignment: data.alignment || 'left',
          validationRules: data.validationRules !== undefined ? (data.validationRules as any) : undefined,
        },
      });
    }, { timeout: 120000, maxWait: 10000 });
  }

  async updateColumn(
    id: string,
    schoolId: string,
    data: {
      columnName?: string;
      columnLabel?: string;
      columnOrder?: number;
      dataType?: string;
      isRequired?: boolean;
      isVisible?: boolean;
      isEditable?: boolean;
      width?: number;
      alignment?: string;
      fontStyle?: string;
      backgroundColor?: string;
      defaultValue?: string;
      options?: any[];
      validationRules?: any;
    },
  ) {
    const existing = await this.prisma.staffReturnColumn.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException('Column not found');
    }
    const template = await this.prisma.staffReturnTemplate.findUnique({ where: { id: existing.templateId }, select: { schoolId: true } });
    if (!template || template.schoolId !== schoolId) throw new NotFoundException('Column not found');

    const exactSource = data.columnLabel ? resolveExactCanonicalFieldKey(data.columnLabel) : null;
    const validationRules = data.validationRules !== undefined
      ? data.validationRules
      : exactSource
        ? { ...((existing.validationRules as any) || {}), source: exactSource, manualSource: false }
        : undefined;
    const resolvedColumnName = exactSource || data.columnName;
    const headerOptions = data.columnLabel !== undefined ? extractHeaderOptions(data.columnLabel) : undefined;

    return this.prisma.staffReturnColumn.update({
      where: { id },
      data: {
        columnName: resolvedColumnName,
        columnLabel: data.columnLabel,
        columnOrder: data.columnOrder,
        dataType: data.dataType,
        isRequired: data.isRequired,
        isVisible: data.isVisible,
        isEditable: data.isEditable,
        width: data.width,
        alignment: data.alignment,
        fontStyle: data.fontStyle,
        backgroundColor: data.backgroundColor,
        defaultValue: data.defaultValue,
        options: headerOptions !== undefined ? (headerOptions as any) : data.options !== undefined ? (data.options as any) : undefined,
        validationRules: validationRules as any,
      },
    });
  }

  async deleteColumn(id: string, schoolId: string) {
    const existing = await this.prisma.staffReturnColumn.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException('Column not found');
    }
    const template = await this.prisma.staffReturnTemplate.findUnique({ where: { id: existing.templateId }, select: { schoolId: true } });
    if (!template || template.schoolId !== schoolId) throw new NotFoundException('Column not found');

    await this.prisma.staffReturnColumn.delete({ where: { id } });

    return { message: 'Column deleted successfully' };
  }

  async reorderColumns(templateId: string, schoolId: string, columnOrder: { id: string; order: number }[]) {
    const template = await this.prisma.staffReturnTemplate.findUnique({
      where: { id: templateId },
    });

    if (!template || template.schoolId !== schoolId) {
      throw new NotFoundException('Template not found');
    }

    for (const item of columnOrder) {
      const column = await this.prisma.staffReturnColumn.findFirst({ where: { id: item.id, templateId } });
      if (!column) throw new NotFoundException('Column not found');
      await this.prisma.staffReturnColumn.update({
        where: { id: item.id },
        data: { columnOrder: item.order },
      });
    }

    return this.prisma.staffReturnColumn.findMany({
      where: { templateId },
      orderBy: { columnOrder: 'asc' },
    });
  }

  // ── Submissions ──

  async findAllSubmissions(schoolId: string, templateId?: string) {
    const where: any = { schoolId };
    if (templateId) where.templateId = templateId;

    return this.prisma.staffReturnSubmission.findMany({
      where,
      include: {
        template: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async findSubmissionById(id: string, schoolId: string) {
    const submission = await this.prisma.staffReturnSubmission.findUnique({
      where: { id },
      include: {
        template: {
          include: { columns: { orderBy: { columnOrder: 'asc' } } },
        },
        logs: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!submission || submission.schoolId !== schoolId) {
      throw new NotFoundException('Submission not found');
    }

    const rows = this.recalculateRows(submission.template, (submission.data as any[]) || []);
    return { ...submission, data: rows, snapshot: { ...((submission.snapshot as any) || {}), rows } };
  }

  async createSubmission(data: {
    templateId: string;
    schoolId: string;
    period: string;
    academicYear?: string;
    term?: string;
    data?: any[];
  }) {
    const template = await this.prisma.staffReturnTemplate.findUnique({
      where: { id: data.templateId },
    });

    if (!template || template.schoolId !== data.schoolId) {
      throw new NotFoundException('Template not found');
    }

    return this.prisma.staffReturnSubmission.create({
      data: {
        templateId: data.templateId,
        schoolId: data.schoolId,
        period: data.period,
        academicYear: data.academicYear,
        term: data.term,
        data: (data.data || []) as any,
        status: 'DRAFT',
      },
      include: {
        template: {
          include: { columns: { orderBy: { columnOrder: 'asc' } } },
        },
      },
    });
  }

  async updateSubmission(id: string, schoolId: string, data: any[]) {
    const submission = await this.prisma.staffReturnSubmission.findUnique({
      where: { id },
    });

    if (!submission || submission.schoolId !== schoolId) {
      throw new NotFoundException('Submission not found');
    }
    if (['SUBMITTED', 'APPROVED', 'EXPORTED', 'ARCHIVED'].includes(submission.status)) {
      throw new BadRequestException('Historical returns are immutable. Duplicate the return to make changes.');
    }

    return this.prisma.staffReturnSubmission.update({
      where: { id },
      data: {
        data: data as any,
        status: 'DRAFT',
      },
    });
  }

  async updateSubmissionStaffField(id: string, schoolId: string, staffId: string, key: string, value: any, performedBy?: string) {
    const submission = await this.prisma.staffReturnSubmission.findUnique({
      where: { id },
      include: { template: { include: { columns: true } } },
    });
    if (!submission || submission.schoolId !== schoolId) throw new NotFoundException('Submission not found');
    if (['SUBMITTED', 'APPROVED', 'EXPORTED', 'ARCHIVED'].includes(submission.status)) {
      throw new BadRequestException('Historical returns are immutable. Duplicate the return to make changes.');
    }
    const rows = this.recalculateRows(submission.template, (submission.data as any[]) || []);
    const row = rows.find((candidate) => candidate.staffId === staffId);
    if (!row) throw new NotFoundException('Staff member is not part of this return snapshot');
    const column = submission.template.columns.find((candidate) => candidate.columnName === key);
    if (!column) throw new BadRequestException('Field is not configured for this return template');
    const sourceKey = resolveCanonicalFieldKey(column);
    const oldValue = row.values?.[key] ?? '';
    row.values = { ...(row.values || {}), [key]: value ?? '' };
    row.missing = submission.template.columns.filter((candidate) => candidate.isRequired && this.isMissingValue(row.values?.[candidate.columnName])).map((candidate) => ({ key: candidate.columnName, label: candidate.columnLabel }));
    row.status = row.missing.length ? 'INCOMPLETE' : 'COMPLETE';
    await this.updateCanonicalField(staffId, submission.schoolId, sourceKey, value);
    const updated = await this.prisma.staffReturnSubmission.update({
      where: { id },
      data: { data: rows as any, snapshot: { ...((submission.snapshot as any) || {}), rows } as any, status: 'DRAFT' },
      include: { template: { select: { id: true, name: true } } },
    });
    await this.createAuditLog({ submissionId: id, profileId: staffId, schoolId: submission.schoolId, action: 'UPDATE_RETURN_FIELD', entityType: 'INSTITUTIONAL_RETURN_FIELD', entityId: key, performedBy, changes: { key, oldValue, newValue: value } });
    return updated;
  }

  async updateSubmissionStaffFields(id: string, schoolId: string, staffId: string, fields: Record<string, any>, performedBy?: string) {
    if (!Object.keys(fields || {}).length) throw new BadRequestException('At least one field is required');
    const submission = await this.prisma.staffReturnSubmission.findUnique({ where: { id }, include: { template: { include: { columns: true } } } });
    if (!submission || submission.schoolId !== schoolId) throw new NotFoundException('Submission not found');
    if (['SUBMITTED', 'APPROVED', 'EXPORTED', 'ARCHIVED'].includes(submission.status)) throw new BadRequestException('Historical returns are immutable. Duplicate the return to make changes.');
    const row = this.recalculateRows(submission.template, (submission.data as any[]) || []).find((candidate) => candidate.staffId === staffId);
    if (!row) throw new NotFoundException('Staff member is not part of this return snapshot');
    const columns = new Map(submission.template.columns.map((column) => [column.columnName, column]));
    const oldValues: Record<string, any> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (!columns.has(key)) throw new BadRequestException(`Field ${key} is not configured for this return template`);
      oldValues[key] = row.values?.[key] ?? '';
      row.values = { ...(row.values || {}), [key]: value ?? '' };
    }
    row.missing = submission.template.columns.filter((column) => column.isRequired && (row.values?.[column.columnName] === null || row.values?.[column.columnName] === undefined || row.values?.[column.columnName] === '')).map((column) => ({ key: column.columnName, label: column.columnLabel }));
    row.status = row.missing.length ? 'INCOMPLETE' : 'COMPLETE';

    const profile = await this.prisma.staffHrProfile.findFirst({ where: { staffId, schoolId: submission.schoolId } });
    if (!profile) throw new NotFoundException('Canonical staff profile not found');
    const directFields: Record<string, string> = {
      'staff.nrcNumber': 'nrcNumber', 'staff.manTsNumber': 'tsNumber', 'staff.employeeNumber': 'employeeNumber', 'staff.gender': 'gender',
      'staff.maritalStatus': 'maritalStatus', 'staff.nationality': 'nationality', 'staff.district': 'district', 'staff.substantivePosition': 'substantivePosition', 'staff.substantiveScale': 'substantiveScale', 'staff.payrollPoint': 'payrollPoint',
      'staff.currentPosition': 'currentPosition', 'staff.highestLevelOfEducation': 'academicQualification', 'staff.highestAcademicQualification': 'academicQualification',
      'staff.highestTeacherQualification': 'professionalQualification', 'staff.employmentStatus': 'employmentStatus', 'staff.mainGradeTaught': 'gradeLevel',
      'staff.dateOfBirth': 'dateOfBirth', 'staff.firstAppointmentDate': 'dateOfFirstAppointment', 'staff.currentPostAppointmentDate': 'dateOfPresentAppointment', 'staff.phoneNumber': 'phoneNumber', 'staff.emailAddress': 'emailAddress',
    };
    const profileData: Record<string, any> = {};
    const dynamicFields = { ...((profile.dynamicFields as any) || {}) };
    const schoolData: Record<string, any> = {};
    let firstName: any;
    let middleName: any;
    let surname: any;
    for (const [key, value] of Object.entries(fields)) {
      const sourceKey = resolveCanonicalFieldKey(columns.get(key) || { columnName: key });
      if (sourceKey === 'staff.surname') { surname = value; continue; }
      if (sourceKey === 'staff.firstName') { firstName = value; continue; }
      if (sourceKey === 'staff.middleName') { middleName = value; continue; }
      if (sourceKey === 'staff.fullName') {
        profileData.teacherName = value || null;
      } else if (directFields[sourceKey]) {
        const field = directFields[sourceKey];
        profileData[field] = field === 'phoneNumber' ? this.normalizeZambianPhone(value) : ['dateOfBirth', 'dateOfFirstAppointment', 'dateOfPresentAppointment'].includes(field) && value ? new Date(value) : value || null;
      } else if (sourceKey.startsWith('school.')) {
        const schoolField: Record<string, string> = { 'school.province': 'province', 'school.district': 'district', 'school.constituency': 'constituency', 'school.ward': 'ward', 'school.zone': 'zone', 'school.location': 'locationType', 'school.runningAgency': 'runningAgency', 'school.type': 'schoolType', 'school.emisNumber': 'emisNumber', 'school.distanceFromDebOffice': 'distanceFromDebOffice' };
        if (schoolField[sourceKey]) schoolData[schoolField[sourceKey]] = sourceKey === 'school.distanceFromDebOffice' && value !== '' ? Number(value) : value || null;
      } else {
        dynamicFields[sourceKey.replace(/^staff\./, '')] = value ?? null;
      }
    }
    if (firstName !== undefined || middleName !== undefined || surname !== undefined) {
      const currentName = splitStaffName(profile.teacherName);
      profileData.teacherName = [firstName ?? currentName.firstName, middleName ?? currentName.middleName, surname ?? currentName.surname].filter(Boolean).join(' ');
    }
    profileData.dynamicFields = dynamicFields;
    await this.prisma.staffHrProfile.update({ where: { staffId }, data: profileData });
    if (Object.keys(schoolData).length) await this.prisma.school.update({ where: { id: submission.schoolId }, data: schoolData });
    const rows = ((submission.data as any[]) || []).map((candidate) => candidate.staffId === staffId ? row : candidate);
    const updated = await this.prisma.staffReturnSubmission.update({ where: { id }, data: { data: rows as any, snapshot: { ...((submission.snapshot as any) || {}), rows } as any, status: 'DRAFT' }, include: { template: { select: { id: true, name: true } } } });
    await this.createAuditLog({ submissionId: id, profileId: profile.id, schoolId: submission.schoolId, action: 'UPDATE_RETURN_FIELDS', entityType: 'INSTITUTIONAL_RETURN_FIELDS', entityId: staffId, performedBy, changes: { oldValues, newValues: fields } });
    return updated;
  }

  private async updateCanonicalField(staffId: string, schoolId: string, key: string, value: any) {
    const profile = await this.prisma.staffHrProfile.findFirst({ where: { staffId, schoolId } });
    if (!profile) throw new NotFoundException('Canonical staff profile not found');
    const directFields: Record<string, string> = {
      'staff.nrcNumber': 'nrcNumber', 'staff.manTsNumber': 'tsNumber', 'staff.employeeNumber': 'employeeNumber',
      'staff.gender': 'gender', 'staff.maritalStatus': 'maritalStatus', 'staff.nationality': 'nationality',
      'staff.district': 'district', 'staff.substantivePosition': 'substantivePosition', 'staff.substantiveScale': 'substantiveScale', 'staff.payrollPoint': 'payrollPoint', 'staff.currentPosition': 'currentPosition',
      'staff.highestLevelOfEducation': 'academicQualification', 'staff.highestAcademicQualification': 'academicQualification',
      'staff.highestTeacherQualification': 'professionalQualification', 'staff.employmentStatus': 'employmentStatus',
      'staff.mainGradeTaught': 'gradeLevel', 'staff.dateOfBirth': 'dateOfBirth',
      'staff.firstAppointmentDate': 'dateOfFirstAppointment', 'staff.currentPostAppointmentDate': 'dateOfPresentAppointment',
      'staff.phoneNumber': 'phoneNumber', 'staff.emailAddress': 'emailAddress',
    };
    if (key.startsWith('school.')) {
      const schoolField: Record<string, string> = {
        'school.province': 'province', 'school.district': 'district', 'school.constituency': 'constituency', 'school.ward': 'ward',
        'school.zone': 'zone', 'school.location': 'locationType', 'school.runningAgency': 'runningAgency', 'school.type': 'schoolType',
        'school.emisNumber': 'emisNumber', 'school.distanceFromDebOffice': 'distanceFromDebOffice',
      };
      const field = schoolField[key];
      if (field) await this.prisma.school.update({ where: { id: schoolId }, data: { [field]: key === 'school.distanceFromDebOffice' && value !== '' ? Number(value) : value || null } });
      return;
    }
    if (directFields[key]) {
      const field = directFields[key];
      const dateField = ['dateOfBirth', 'dateOfFirstAppointment', 'dateOfPresentAppointment'].includes(field);
      const normalizedValue = field === 'phoneNumber' ? this.normalizeZambianPhone(value) : value;
      await this.prisma.staffHrProfile.update({ where: { staffId }, data: { [field]: dateField && value ? new Date(value) : normalizedValue || null } });
      return;
    }
    if (key === 'staff.fullName') {
      await this.prisma.staffHrProfile.update({ where: { staffId }, data: { teacherName: String(value || '').trim() } });
      return;
    }
    if (key === 'staff.surname' || key === 'staff.firstName' || key === 'staff.middleName') {
      const current = splitStaffName(profile.teacherName);
      const firstName = key === 'staff.firstName' ? String(value || '') : current.firstName;
      const middleName = key === 'staff.middleName' ? String(value || '') : current.middleName;
      const surname = key === 'staff.surname' ? String(value || '') : current.surname;
      await this.prisma.staffHrProfile.update({ where: { staffId }, data: { teacherName: [firstName, middleName, surname].filter(Boolean).join(' ') } });
      return;
    }
    const dynamicFields = { ...((profile.dynamicFields as any) || {}), [key.replace(/^staff\./, '')]: value ?? null };
    await this.prisma.staffHrProfile.update({ where: { staffId }, data: { dynamicFields } });
  }

  private normalizeZambianPhone(value: any) {
    const input = String(value || '').trim().replace(/[\s()-]/g, '');
    if (!input) return null;
    if (input.startsWith('+')) return input;
    if (input.startsWith('260')) return `+${input}`;
    if (input.startsWith('0')) return `+260${input.slice(1)}`;
    return `+260${input}`;
  }

  async submitSubmission(id: string, schoolId: string, performedBy?: string) {
    const submission = await this.prisma.staffReturnSubmission.findUnique({
      where: { id },
      include: { template: { include: { columns: { orderBy: { columnOrder: 'asc' } } } } },
    });

    if (!submission || submission.schoolId !== schoolId) {
      throw new NotFoundException('Submission not found');
    }
    if (['APPROVED', 'ARCHIVED'].includes(submission.status)) {
      throw new BadRequestException('This return cannot be submitted again.');
    }

    const rows = this.recalculateRows(submission.template, (submission.data as any[]) || []);
    const incomplete = rows.filter((row) => row.status !== 'COMPLETE');
    await this.prisma.staffReturnSubmission.update({
      where: { id },
      data: { data: rows as any, snapshot: { ...((submission.snapshot as any) || {}), rows } as any, status: 'DRAFT' },
    });
    if (!rows.length) throw new BadRequestException('This return has no staff records. Load the required staff population before submitting.');
    await this.createAuditLog({
      submissionId: id,
      schoolId: submission.schoolId,
      action: 'SUBMIT',
      entityType: 'STAFF_RETURN',
      entityId: id,
      performedBy: performedBy || 'system',
      metadata: { incompleteRows: incomplete.length },
    });

    return this.prisma.staffReturnSubmission.update({
      where: { id },
      data: {
        status: 'SUBMITTED',
        submittedAt: new Date(),
        generatedBy: performedBy,
        generatedAt: new Date(),
      },
    });
  }

  private isMissingValue(value: any) {
    return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
  }

  private recalculateRows(template: any, sourceRows: any[]) {
    const columns = Array.isArray(template?.columns) ? template.columns : [];
    return sourceRows.map((sourceRow: any, rowIndex: number) => {
      const row = { ...sourceRow, values: { ...(sourceRow?.values || {}) } };
      for (const column of columns) {
        if (resolveCanonicalFieldKey(column) === 'return.serialNumber') row.values[column.columnName] = rowIndex + 1;
      }
      row.missing = columns.filter((column: any) => column.isRequired && this.isMissingValue(row.values[column.columnName])).map((column: any) => ({ key: column.columnName, label: column.columnLabel }));
      row.status = row.missing.length ? 'INCOMPLETE' : 'COMPLETE';
      return row;
    });
  }

  async reopenSubmission(id: string, schoolId: string, performedBy?: string) {
    const submission = await this.prisma.staffReturnSubmission.findUnique({ where: { id } });
    if (!submission || submission.schoolId !== schoolId) throw new NotFoundException('Submission not found');
    if (!['SUBMITTED', 'APPROVED', 'EXPORTED'].includes(submission.status)) return submission;
    const updated = await this.prisma.staffReturnSubmission.update({ where: { id }, data: { status: 'DRAFT', submittedAt: null, approvedAt: null, approvedBy: null } });
    await this.createAuditLog({ submissionId: id, schoolId: submission.schoolId, action: 'REOPEN_FOR_CORRECTION', entityType: 'INSTITUTIONAL_RETURN', entityId: id, performedBy });
    return updated;
  }

  async approveSubmission(id: string, schoolId: string, approvedBy: string) {
    const submission = await this.prisma.staffReturnSubmission.findUnique({
      where: { id },
    });

    if (!submission || submission.schoolId !== schoolId) {
      throw new NotFoundException('Submission not found');
    }

    await this.createAuditLog({
      submissionId: id,
      schoolId: submission.schoolId,
      action: 'APPROVE',
      entityType: 'STAFF_RETURN',
      entityId: id,
      performedBy: approvedBy,
    });

    return this.prisma.staffReturnSubmission.update({
      where: { id },
      data: {
        status: 'APPROVED',
        approvedBy,
        approvedAt: new Date(),
      },
    });
  }

  async deleteSubmission(id: string, schoolId: string) {
    const submission = await this.prisma.staffReturnSubmission.findUnique({ where: { id } });
    if (!submission || submission.schoolId !== schoolId) throw new NotFoundException('Submission not found');
    if (['SUBMITTED', 'APPROVED', 'EXPORTED', 'ARCHIVED'].includes(submission.status)) {
      throw new BadRequestException('Historical returns are immutable and cannot be deleted.');
    }
    await this.prisma.staffReturnSubmission.delete({ where: { id } });
    return { message: 'Submission deleted successfully' };
  }

  // ── Audit Log ──

  async createAuditLog(data: {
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

  async getAuditLogs(schoolId: string, limit = 50) {
    return this.prisma.staffAuditLog.findMany({
      where: { schoolId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}
