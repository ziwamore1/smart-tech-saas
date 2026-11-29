import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

process.env.DATABASE_URL = process.env.DATABASE_URL
  ? process.env.DATABASE_URL + (process.env.DATABASE_URL.includes('?') ? '&' : '?') + 'sslmode=require'
  : process.env.DATABASE_URL;

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

const rowKey = (row: { studentId: string; subjectId: string; termId: string }) =>
  `${row.studentId}:${row.subjectId}:${row.termId}`;

const sheetKey = (sheet: { classId: string; termId: string }) => `${sheet.classId}:${sheet.termId}`;

async function main() {
  const school = await prisma.school.findFirst({
    where: { name: { equals: 'ADASTRA SECONDARY SCHOOL', mode: 'insensitive' } },
    select: { id: true, name: true },
  });

  if (!school) throw new Error('ADASTRA SECONDARY SCHOOL was not found');

  const terms = await prisma.term.findMany({
    where: {
      name: { equals: 'Term 3', mode: 'insensitive' },
      academicYear: { schoolId: school.id },
    },
    select: { id: true, name: true, academicYear: { select: { name: true } } },
  });

  if (terms.length === 0) throw new Error('No Term 3 was found for Adastra Secondary School');
  const termIds = terms.map((term) => term.id);

  const endTermComputed = await prisma.computedResult.findMany({
    where: { schoolId: school.id, termId: { in: termIds }, examType: 'END_TERM' },
    select: {
      id: true,
      studentId: true,
      subjectId: true,
      termId: true,
      classId: true,
      schoolId: true,
      totalRawScore: true,
      totalWeightedScore: true,
      finalPercentage: true,
      finalGrade: true,
      finalRemark: true,
      classRank: true,
      subjectRank: true,
      gpa: true,
      points: true,
      status: true,
      isAbsent: true,
      computedAt: true,
      verifiedBy: true,
      verifiedAt: true,
      metadata: true,
    },
  });

  const midTermKeys = new Set(
    (await prisma.computedResult.findMany({
      where: { schoolId: school.id, termId: { in: termIds }, examType: 'MID_TERM' },
      select: { studentId: true, subjectId: true, termId: true },
    })).map(rowKey),
  );

  const computedToMove = endTermComputed.filter((row) => !midTermKeys.has(rowKey(row)));

  const endTermSheets = await prisma.resultSheet.findMany({
    where: { schoolId: school.id, termId: { in: termIds }, examType: 'END_TERM' },
    select: { id: true, classId: true, termId: true, status: true },
  });

  const midTermSheetKeys = new Set(
    (await prisma.resultSheet.findMany({
      where: { schoolId: school.id, termId: { in: termIds }, examType: 'MID_TERM' },
      select: { classId: true, termId: true },
    })).map(sheetKey),
  );

  const sheetsToMove = endTermSheets.filter((sheet) => !midTermSheetKeys.has(sheetKey(sheet)));

  console.log(JSON.stringify({
    apply: APPLY,
    school: school.name,
    terms: terms.map((term) => `${term.academicYear.name} ${term.name}`),
    endTermComputedRows: endTermComputed.length,
    computedRowsToMove: computedToMove.length,
    skippedComputedRowsWithMidTermCounterpart: endTermComputed.length - computedToMove.length,
    endTermSheets: endTermSheets.length,
    sheetsToMove: sheetsToMove.length,
    skippedSheetsWithMidTermCounterpart: endTermSheets.length - sheetsToMove.length,
  }, null, 2));

  if (!APPLY) return;

  await prisma.$transaction(async (tx) => {
    for (const row of computedToMove) {
      const data = {
        classId: row.classId,
        schoolId: row.schoolId,
        totalRawScore: row.totalRawScore,
        totalWeightedScore: row.totalWeightedScore,
        finalPercentage: row.finalPercentage,
        finalGrade: row.finalGrade,
        finalRemark: row.finalRemark,
        classRank: row.classRank,
        subjectRank: row.subjectRank,
        gpa: row.gpa,
        points: row.points,
        status: row.status,
        isAbsent: row.isAbsent,
        computedAt: row.computedAt,
        verifiedBy: row.verifiedBy,
        verifiedAt: row.verifiedAt,
        metadata: row.metadata,
      };

      await tx.computedResult.upsert({
        where: {
          studentId_subjectId_termId_examType: {
            studentId: row.studentId,
            subjectId: row.subjectId,
            termId: row.termId,
            examType: 'MID_TERM',
          },
        },
        update: data,
        create: {
          studentId: row.studentId,
          subjectId: row.subjectId,
          termId: row.termId,
          examType: 'MID_TERM',
          ...data,
        },
      });
      await tx.computedResult.delete({ where: { id: row.id } });
    }

    for (const sheet of sheetsToMove) {
      await tx.resultSheet.update({ where: { id: sheet.id }, data: { examType: 'MID_TERM' } });
    }
  }, { maxWait: 30000, timeout: 120000 });

  const midTermSheets = await prisma.resultSheet.findMany({
    where: { schoolId: school.id, termId: { in: termIds }, examType: 'MID_TERM' },
    select: { id: true, classId: true, termId: true, academicYearId: true },
  });

  for (const sheet of midTermSheets) {
    const academicYearId = sheet.academicYearId
      || (await prisma.term.findUnique({ where: { id: sheet.termId }, select: { academicYearId: true } }))?.academicYearId;
    if (!academicYearId) continue;

    const totalStudents = await prisma.enrollment.count({
      where: { classId: sheet.classId, academicYearId, status: 'ACTIVE', student: { status: 'ACTIVE' } },
    });
    const enteredResults = await prisma.computedResult.groupBy({
      by: ['studentId'],
      where: {
        schoolId: school.id,
        classId: sheet.classId,
        termId: sheet.termId,
        examType: 'MID_TERM',
        OR: [{ finalPercentage: { not: null } }, { isAbsent: true }],
        student: { status: 'ACTIVE' },
      },
    });
    await prisma.resultSheet.update({
      where: { id: sheet.id },
      data: { totalStudents, enteredCount: enteredResults.length },
    });
  }

  console.log(`Reclassified ${computedToMove.length} computed results and ${sheetsToMove.length} result sheets to MID_TERM.`);
  console.log(`Recalculated counts for ${midTermSheets.length} Mid-Term sheets.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
