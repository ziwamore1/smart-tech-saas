jest.mock('../scripts/cbc-syllabus-extractor', () => {
  const rows = [1, 2, 3, 4].map(formNumber => ({
    formNumber,
    conceptCode: `${formNumber}.1.0`,
    concept: `Topic ${formNumber}`,
    subtopicCode: `${formNumber}.1.1`,
    subtopic: `Subtopic ${formNumber}`,
    competencyCode: `${formNumber}.1.1.1`,
    competency: `Competency ${formNumber}`,
    learningActivities: [],
    expectedStandard: `Standard ${formNumber}`,
    sourcePage: formNumber,
    rawText: '',
  }));

  return {
    extractStructuredSyllabusRows: jest.fn(async () => rows),
  };
});

import { loadCbcSyllabusRows, normalizeCbcSyllabusRows } from './cbc-syllabus-source';

describe('CBC syllabus source', () => {
  const chemistry = { name: 'Chemistry', code: '4014' };

  it('loads Chemistry rows for every form and filters by the requested form', async () => {
    const allRows = await loadCbcSyllabusRows(chemistry);
    expect(new Set(allRows.map(row => row.formNumber))).toEqual(new Set([1, 2, 3, 4]));

    for (const formNumber of [1, 2, 3, 4]) {
      const formRows = await loadCbcSyllabusRows(chemistry, formNumber);
      expect(formRows).toHaveLength(1);
      expect(formRows.every(row => row.formNumber === formNumber)).toBe(true);
    }
  });

  it('does not fall back to rows from another form when the requested form is unavailable', async () => {
    await expect(loadCbcSyllabusRows(chemistry, 5)).resolves.toEqual([]);
  });

  it('canonicalizes Chemistry unit topics', () => {
    const rows = normalizeCbcSyllabusRows([
      {
        formNumber: 3,
        conceptCode: '3.2.0',
        concept: 'THERMOCHEMISTRY',
        subtopicCode: '3.2.1',
        subtopic: 'Thermochemical Reactions',
        competencyCode: '3.2.1.1',
        competency: 'Demonstrate understanding of thermal reactions',
        learningActivities: [],
        expectedStandard: 'Understanding demonstrated correctly',
        sourcePage: 34,
        rawText: '',
      },
      {
        formNumber: 4,
        conceptCode: '4.4.0',
        concept: 'ENVIRONMENTAL CHEMISTRY',
        subtopicCode: '4.4.1',
        subtopic: 'Chemistry and the Environment',
        competencyCode: '4.4.1.1',
        competency: 'Analyse the role of chemistry in sustaining the environment',
        learningActivities: [],
        expectedStandard: 'Role analysed correctly',
        sourcePage: 64,
        rawText: '',
      },
    ], 'Chemistry');

    expect(rows.map(row => row.concept)).toEqual(['THERMOCHEMISTRY', 'ENVIRONMENTAL CHEMISTRY']);
  });
});
