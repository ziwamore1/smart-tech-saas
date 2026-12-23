import { ResultsManagementService } from './results-management.service';

describe('ResultsManagementService result sheet reads', () => {
  function createService(prisma: any) {
    const service = Object.create(ResultsManagementService.prototype) as ResultsManagementService;
    (service as any).prisma = prisma;
    return service;
  }

  it('loads Mid-Term students from computed results when a legacy sheet has no academic year', async () => {
    const prisma = {
      resultSheet: {
        findUnique: jest.fn().mockResolvedValue({
          classId: 'class-1',
          termId: 'term-1',
          schoolId: 'school-1',
          academicYearId: null,
          examType: 'MID_TERM',
        }),
      },
      term: {
        findUnique: jest.fn().mockResolvedValue({ academicYearId: 'year-1' }),
      },
      enrollment: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      computedResult: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ studentId: 'student-1' }])
          .mockResolvedValueOnce([{
            id: 'computed-1',
            studentId: 'student-1',
            subjectId: 'subject-1',
            finalPercentage: 72,
            totalRawScore: 72,
            finalGrade: 'B',
            finalRemark: 'Good',
            isAbsent: false,
            metadata: {},
            subject: { id: 'subject-1', name: 'Mathematics', code: 'MATH' },
          }])
          .mockResolvedValue([]),
        deleteMany: jest.fn(),
      },
      student: {
        findMany: jest.fn().mockResolvedValue([{
          id: 'student-1',
          firstName: 'Ada',
          lastName: 'Lovelace',
          admissionNumber: 'A1',
          gender: 'FEMALE',
        }]),
      },
      result: {
        findMany: jest.fn(),
      },
    };

    const data = await createService(prisma).getSheetStudents('sheet-1');

    expect(data.students).toHaveLength(1);
    expect(data.students[0].results[0]).toMatchObject({
      subjectId: 'subject-1',
      score: 72,
      grade: 'B',
    });
    expect(prisma.enrollment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ academicYearId: 'year-1' }),
    }));
  });

  it('keeps legacy End-of-Term results visible when the computed mirror is missing', async () => {
    const prisma = {
      resultSheet: {
        findUnique: jest.fn().mockResolvedValue({
          classId: 'class-1', termId: 'term-1', schoolId: 'school-1', academicYearId: 'year-1', examType: 'END_TERM',
        }),
      },
      term: { findUnique: jest.fn().mockResolvedValue({ academicYearId: 'year-1' }) },
      enrollment: { findMany: jest.fn().mockResolvedValue([{
        student: { id: 'student-1', firstName: 'Ada', lastName: 'Lovelace', admissionNumber: 'A1', gender: 'FEMALE' },
      }]) },
      termAssessmentConfiguration: { findMany: jest.fn().mockResolvedValue([]) },
      computedResult: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() },
      studentAssessmentResult: { findMany: jest.fn().mockResolvedValue([]) },
      result: { findMany: jest.fn().mockResolvedValue([{
        id: 'legacy-1', studentId: 'student-1', termId: 'term-1', score: 81, grade: 'A', remark: 'Excellent',
        subject: { id: 'subject-1', name: 'Science', code: 'SCI' },
      }]) },
    };

    const data = await createService(prisma).getSheetStudents('sheet-1');

    expect(data.students[0].results[0]).toMatchObject({ subjectId: 'subject-1', score: 81, grade: 'A' });
  });

  it('shows a saved End-of-Term absence even when a mid-term absence has the same marker', async () => {
    const prisma = {
      resultSheet: {
        findUnique: jest.fn().mockResolvedValue({
          classId: 'class-1', termId: 'term-1', schoolId: 'school-1', academicYearId: 'year-1', examType: 'END_TERM',
        }),
      },
      term: { findUnique: jest.fn().mockResolvedValue({ academicYearId: 'year-1' }) },
      enrollment: { findMany: jest.fn().mockResolvedValue([{
        student: { id: 'student-1', firstName: 'Alice', lastName: 'Mafuleka', admissionNumber: 'ST-2026-048', gender: 'FEMALE' },
      }]) },
      termAssessmentConfiguration: { findMany: jest.fn().mockResolvedValue([]) },
      computedResult: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn() },
      studentAssessmentResult: { findMany: jest.fn().mockResolvedValue([]) },
      result: { findMany: jest.fn().mockResolvedValue([{
        id: 'legacy-absent', studentId: 'student-1', termId: 'term-1', score: 0, grade: null, remark: 'ABSENT (X)',
        subject: { id: 'subject-1', name: 'Mathematics', code: 'MATH' },
      }]) },
    };

    const data = await createService(prisma).getSheetStudents('sheet-1');

    expect(data.students[0].results[0]).toMatchObject({
      subjectId: 'subject-1',
      isAbsent: true,
      score: null,
      absentCode: 'X',
    });
    expect(prisma.computedResult.deleteMany).not.toHaveBeenCalled();
  });

  it('does not delete a direct End-of-Term score when a cross-exam weighted config has no component rows', async () => {
    const prisma = {
      resultSheet: {
        findUnique: jest.fn().mockResolvedValue({
          classId: 'class-1', termId: 'term-1', schoolId: 'school-1', academicYearId: 'year-1', examType: 'END_TERM',
        }),
      },
      term: { findUnique: jest.fn().mockResolvedValue({ academicYearId: 'year-1' }) },
      enrollment: { findMany: jest.fn().mockResolvedValue([{
        student: { id: 'student-1', firstName: 'Alice', lastName: 'Mafuleka', admissionNumber: 'ST-2026-048', gender: 'FEMALE' },
      }]) },
      termAssessmentConfiguration: { findMany: jest.fn().mockResolvedValue([
        { subjectId: 'subject-1', assessmentDefId: 'def-mid', weightPercentage: 30, aggregateExamType: 'MID_TERM', assessmentDef: { examType: 'MID_TERM' } },
        { subjectId: 'subject-1', assessmentDefId: 'def-end', weightPercentage: 70, aggregateExamType: 'MID_TERM', assessmentDef: { examType: 'END_TERM' } },
      ]) },
      computedResult: {
        findMany: jest.fn()
          .mockResolvedValueOnce([{
            id: 'cr-1', studentId: 'student-1', subjectId: 'subject-1', finalPercentage: 65, totalRawScore: 65,
            finalGrade: 'C', finalRemark: 'Good', isAbsent: false, metadata: {}, classId: 'class-1',
            subject: { id: 'subject-1', name: 'Mathematics', code: 'MATH' },
          }])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([]),
        deleteMany: jest.fn(),
      },
      studentAssessmentResult: { findMany: jest.fn().mockResolvedValue([]) },
      result: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const data = await createService(prisma).getSheetStudents('sheet-1');

    expect(data.students[0].results[0]).toMatchObject({ subjectId: 'subject-1', score: 65, isAbsent: false });
    expect(prisma.computedResult.deleteMany).not.toHaveBeenCalled();
  });
});

describe('ResultsManagementService result sheet creation', () => {
  function createService(prisma: any) {
    const service = Object.create(ResultsManagementService.prototype) as ResultsManagementService;
    (service as any).prisma = prisma;
    return service;
  }

  function createPrisma(term: any) {
    return {
      term: { findUnique: jest.fn().mockResolvedValue(term) },
      resultSheet: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'sheet-1', ...data })),
      },
      enrollment: { count: jest.fn().mockResolvedValue(0) },
      computedResult: { groupBy: jest.fn().mockResolvedValue([]) },
    };
  }

  const payload = {
    schoolId: 'school-1',
    classId: 'class-1',
    termId: 'term-1',
    academicYearId: 'year-1',
    examType: 'END_TERM',
    createdBy: 'user-1',
  };

  it('rejects a term and academic year mismatch before creating a sheet', async () => {
    const prisma = createPrisma({ id: 'term-1', academicYearId: 'year-1', academicYear: { schoolId: 'school-1' } });

    await expect(createService(prisma).createOrGetSheet({ ...payload, academicYearId: 'year-2' }))
      .rejects.toThrow('Selected academic year does not match the selected term');
    expect(prisma.resultSheet.create).not.toHaveBeenCalled();
  });

  it('derives the sheet academic year from the term', async () => {
    const prisma = createPrisma({ id: 'term-1', academicYearId: 'year-1', academicYear: { schoolId: 'school-1' } });

    const sheet = await createService(prisma).createOrGetSheet(payload);

    expect(sheet.academicYearId).toBe('year-1');
    expect(prisma.resultSheet.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ termId: 'term-1', academicYearId: 'year-1' }),
    }));
  });

  it('rejects a term belonging to another school', async () => {
    const prisma = createPrisma({ id: 'term-1', academicYearId: 'year-1', academicYear: { schoolId: 'school-2' } });

    await expect(createService(prisma).createOrGetSheet(payload))
      .rejects.toThrow('Selected term does not belong to this school');
    expect(prisma.resultSheet.create).not.toHaveBeenCalled();
  });
});
