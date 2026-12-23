import { BadRequestException } from '@nestjs/common';
import { LessonPlanningService } from './lesson-planning.service';

describe('LessonPlanningService academic period validation', () => {
  function createService(term: any) {
    const prisma = {
      term: { findUnique: jest.fn().mockResolvedValue(term) },
      curriculumLessonPlan: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'plan-1', ...data })),
        findUnique: jest.fn(),
        update: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'plan-1', ...data })),
      },
    };
    const config = { get: jest.fn().mockReturnValue(undefined) };
    return { service: new LessonPlanningService(prisma as any, config as any), prisma };
  }

  const data = {
    title: 'Lesson',
    subjectId: 'subject-1',
    topicId: 'topic-1',
    termId: 'term-1',
    academicYearId: 'year-1',
    schoolId: 'school-1',
  };

  it('rejects a term and academic year mismatch', async () => {
    const { service, prisma } = createService({
      academicYearId: 'year-1',
      academicYear: { schoolId: 'school-1' },
    });

    await expect(service.createLessonPlan({ ...data, academicYearId: 'year-2' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.curriculumLessonPlan.create).not.toHaveBeenCalled();
  });

  it('derives the academic year from the selected term', async () => {
    const { service, prisma } = createService({
      academicYearId: 'year-1',
      academicYear: { schoolId: 'school-1' },
    });

    const plan = await service.createLessonPlan(data);

    expect(plan.academicYearId).toBe('year-1');
    expect(prisma.curriculumLessonPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ termId: 'term-1', academicYearId: 'year-1' }),
    }));
  });

  it('rejects a term belonging to another school', async () => {
    const { service, prisma } = createService({
      academicYearId: 'year-1',
      academicYear: { schoolId: 'school-2' },
    });

    await expect(service.createLessonPlan(data)).rejects.toThrow('Selected term does not belong to this school');
    expect(prisma.curriculumLessonPlan.create).not.toHaveBeenCalled();
  });
});
