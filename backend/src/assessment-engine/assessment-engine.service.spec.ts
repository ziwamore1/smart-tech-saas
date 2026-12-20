import { AssessmentEngineService } from './assessment-engine.service';

describe('AssessmentEngineService component sync preservation', () => {
  function createService(prisma: any) {
    const service = Object.create(AssessmentEngineService.prototype) as AssessmentEngineService;
    (service as any).prisma = prisma;
    (service as any).logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
    (service as any).gradingEngine = {
      computeGradeFull: jest.fn().mockResolvedValue({ grade: 'A', remark: 'Excellent', points: 4, gpa: 4 }),
    };
    return service;
  }

  function basePrisma(overrides: Record<string, any> = {}) {
    return {
      termAssessmentConfiguration: { findMany: jest.fn().mockResolvedValue([]) },
      assessmentDefinition: { findUnique: jest.fn().mockResolvedValue({ examType: 'END_TERM' }) },
      term: { findUnique: jest.fn().mockResolvedValue({ academicYearId: 'year-1' }) },
      enrollment: { findMany: jest.fn().mockResolvedValue([{ studentId: 'student-1' }]) },
      studentAssessmentResult: { findMany: jest.fn().mockResolvedValue([]) },
      computedResult: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      ...overrides,
    };
  }

  it('does not delete an entered score when the student has no component rows', async () => {
    const prisma = basePrisma({
      termAssessmentConfiguration: {
        findMany: jest.fn().mockResolvedValue([
          { assessmentDefId: 'def-end', maxScore: 100, weightPercentage: 100, assessmentDef: { examType: 'END_TERM' } },
        ]),
      },
    });
    prisma.computedResult.findMany.mockResolvedValue([
      { id: 'cr-1', studentId: 'student-1', finalPercentage: 80, totalRawScore: 80, isAbsent: false },
    ]);

    await (createService(prisma) as any).syncComputedResult(
      'class-1', 'subject-1', 'term-1', 'school-1', 'def-end', 'END_TERM',
    );

    expect(prisma.computedResult.deleteMany).not.toHaveBeenCalled();
    expect(prisma.computedResult.upsert).not.toHaveBeenCalled();
  });

  it('does not overwrite an entered score with an incomplete component aggregate', async () => {
    const prisma = basePrisma({
      termAssessmentConfiguration: {
        findMany: jest.fn().mockResolvedValue([
          { assessmentDefId: 'def-1', maxScore: 100, weightPercentage: 50, assessmentDef: { examType: 'END_TERM' } },
          { assessmentDefId: 'def-2', maxScore: 100, weightPercentage: 50, assessmentDef: { examType: 'END_TERM' } },
        ]),
      },
      studentAssessmentResult: {
        findMany: jest.fn().mockResolvedValue([
          { studentId: 'student-1', subjectId: 'subject-1', assessmentDefId: 'def-1', rawScore: 40, maxScore: 100, isAbsent: false, metadata: {}, assessmentDef: { examType: 'END_TERM' } },
        ]),
      },
    });
    prisma.computedResult.findMany.mockResolvedValue([
      { id: 'cr-1', studentId: 'student-1', finalPercentage: 80, totalRawScore: 80, isAbsent: false },
    ]);

    await (createService(prisma) as any).syncComputedResult(
      'class-1', 'subject-1', 'term-1', 'school-1', 'def-1', 'END_TERM',
    );

    expect(prisma.computedResult.upsert).not.toHaveBeenCalled();
    expect(prisma.computedResult.deleteMany).not.toHaveBeenCalled();
  });

  it('still deletes an empty phantom row when no components exist', async () => {
    const prisma = basePrisma({
      termAssessmentConfiguration: {
        findMany: jest.fn().mockResolvedValue([
          { assessmentDefId: 'def-end', maxScore: 100, weightPercentage: 100, assessmentDef: { examType: 'END_TERM' } },
        ]),
      },
    });
    prisma.computedResult.findMany.mockResolvedValue([
      { id: 'cr-phantom', studentId: 'student-1', finalPercentage: null, totalRawScore: null, isAbsent: false },
    ]);

    await (createService(prisma) as any).syncComputedResult(
      'class-1', 'subject-1', 'term-1', 'school-1', 'def-end', 'END_TERM',
    );

    expect(prisma.computedResult.deleteMany).toHaveBeenCalledWith({ where: { id: 'cr-phantom' } });
  });
});
