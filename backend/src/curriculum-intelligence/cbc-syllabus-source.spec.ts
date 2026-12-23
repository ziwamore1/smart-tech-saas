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

  it('repairs Mathematics decoding and extraction artefacts', () => {
    const rows = normalizeCbcSyllabusRows([
      {
        formNumber: 2,
        conceptCode: '2.6.0',
        concept: 'TRA=VEL *5$3+6',
        subtopicCode: '2.6.1',
        subtopic: 'Distance time Graphs',
        competencyCode: '2.6.1.1',
        competency: 'Interpret travel graphs',
        learningActivities: [
          '$ISTINGUISHING and coe൶cients',
          '%XPLORING matrices',
          '$ETERMINING the circumference =ʌ',
          'Exploring probability in real-life situations tra৽c jam',
        ],
        expectedStandard: 'Interpreted correctly ሻ׫ሺ',
        sourcePage: 12,
        rawText: '',
      },
    ], 'Mathematics I');

    expect(rows).toHaveLength(1);
    expect(rows[0].concept).toBe('TRAVEL GRAPHS');
    expect(rows[0].learningActivities).toEqual([
      'Distinguishing and coefficients',
      'Exploring matrices',
      'Determining the circumference',
      'Exploring probability in real-life situations traffic jam',
    ]);
    expect(rows[0].expectedStandard).toBe('Interpreted correctly');
  });

  it('repairs History legacy font encodings', () => {
    const rows = normalizeCbcSyllabusRows([
      {
        formNumber: 1,
        conceptCode: '1.1.0',
        concept: 'MEASURING TIME IN +,6725<',
        subtopicCode: '1.1.1',
        subtopic: 'Stone Age Sites in DPELD',
        competencyCode: '1.1.1.1',
        competency: 'Explain HFRQRPLF history and J>K human %(,1*',
        learningActivities: [
          'LIBERATION STRUGGLE IN 6287+(51 AFRICA',
          'Countries include 0R]DPELTXH',
          'Adamson 0XV KDOD',
        ],
        expectedStandard: 'CONTEMPORARY,668(6',
        sourcePage: 10,
        rawText: '',
      },
    ], 'History');

    expect(rows).toHaveLength(1);
    expect(rows[0].concept).toBe('MEASURING TIME IN HISTORY');
    expect(rows[0].subtopic).toBe('Stone Age Sites in ZAMBIA');
    expect(rows[0].competency).toBe('Explain economic history and THE human BEING');
    expect(rows[0].learningActivities).toEqual([
      'LIBERATION STRUGGLE IN SOUTHERN AFRICA',
      'Countries include MOZAMBIQUE',
      'Adamson MUSHALA',
    ]);
    expect(rows[0].expectedStandard).toBe('CONTEMPORARY ISSUES');
  });

  it('repairs Food and Nutrition mixed-font encodings', () => {
    const rows = normalizeCbcSyllabusRows([
      {
        formNumber: 4,
        conceptCode: '4.2.0',
        concept: 'FOOD SERVICE',
        subtopicCode: '4.2.3',
        subtopic: 'The Art of %NTERTAINING',
        competencyCode: '4.2.3.1',
        competency: '3UHSDUH',
        learningActivities: [
          'Discussing FODVVHV and %LVFXLWV',
          'Explaining +ROLGD\\ classics',
        ],
        expectedStandard: 'Apply SUHVHQWDWLRQ VNLOOIXOO\\',
        sourcePage: 38,
        rawText: '',
      },
    ], 'Food and Nutrition');

    expect(rows).toHaveLength(1);
    expect(rows[0].concept).toBe('FOOD SERVICE');
    expect(rows[0].subtopic).toBe('The Art of ENTERTAINING');
    expect(rows[0].competency).toBe('PREPARE');
    expect(rows[0].learningActivities).toEqual([
      'Discussing classes and BISCUITS',
      'Explaining HOLIDAY classics',
    ]);
    expect(rows[0].expectedStandard).toBe('Apply presentation skillfully');
  });
});
