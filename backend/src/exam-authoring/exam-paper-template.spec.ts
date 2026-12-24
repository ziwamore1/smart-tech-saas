import { renderExamPaperHtml } from './exam-paper-template';

const snapshot = {
  durationMinutes: 150,
  totalMarks: 100,
  sections: [
    {
      title: 'Section A',
      answerRule: 'ALL',
      instructions: 'Answer all items.',
      questions: [{
        number: 1,
        stem: 'Draw a graph for the data.',
        marks: 10,
        tasks: [{ label: '(a)', prompt: 'Draw a graph.', marks: 10 }],
        markingKey: [{ task: '(a)', answer: 'Correct graph.', markAllocation: [{ marks: 10, criterion: 'Correct graph' }], diagram: { type: 'SVG', svg: '<svg><circle cx="10" cy="10" r="5"/></svg>' } }],
      }],
    },
    { title: 'Section B', answerRule: 'ONE', instructions: 'Answer one item.', questions: [{ number: 2, stem: 'Explain the result.', marks: 20, tasks: [{ label: '(a)', prompt: 'Explain the result.', marks: 20 }] }] },
  ],
};

describe('exam paper HTML template', () => {
  it('renders a branded cover, candidate identity fields and candidate graph space', () => {
    const html = renderExamPaperHtml({
      version: 1,
      title: 'Term Examination',
      subjectName: 'Biology',
      className: 'Grade 12',
      termName: 'Term 2',
      academicYearName: '2026',
      durationMinutes: 150,
      totalMarks: 100,
      school: { name: 'Sample Academy', motto: 'Learn and Serve', primaryColor: '#173b68' },
      snapshot,
      includeAnswers: false,
    });

    expect(html).toContain('Sample Academy');
    expect(html).toContain('Candidate name:');
    expect(html).toContain('Paper structure and marks');
    expect(html).toContain('graph-answer-space');
    expect(html).not.toContain('Marking key');
  });

  it('renders examiner diagrams without using a browser print window', () => {
    const html = renderExamPaperHtml({
      version: 1,
      title: 'Term Examination',
      subjectName: 'Biology',
      className: 'Grade 12',
      durationMinutes: 150,
      totalMarks: 100,
      school: { name: 'Sample Academy' },
      snapshot,
      includeAnswers: true,
    });

    expect(html).toContain('EXAMINER MARKING SCHEME');
    expect(html).toContain('Marking key');
    expect(html).toContain('<circle');
    expect(html).not.toContain('window.print');
  });

  it('gives every labeled task its own full-width drawing area', () => {
    const html = renderExamPaperHtml({
      version: 1,
      title: 'Drawing Paper',
      subjectName: 'Mathematics',
      className: 'Grade 12',
      durationMinutes: 60,
      totalMarks: 20,
      school: { name: 'Sample Academy' },
      snapshot: {
        sections: [{ title: 'Section A', answerRule: 'ALL', questions: [{ number: 1, stem: 'Draw the required figures.', marks: 20, tasks: [
          { label: '(a)', prompt: 'Draw a graph.', marks: 8 },
          { label: '(b)', prompt: 'Draw a suitable Venn diagram.', marks: 6 },
          { label: '(c)', prompt: 'Construct the triangle.', marks: 6 },
        ] }] }],
      },
      includeAnswers: false,
    });

    expect((html.match(/class="task-block"/g) || []).length).toBe(3);
    expect((html.match(/graph-answer-space/g) || []).length).toBe(1);
    expect((html.match(/venn-answer-space/g) || []).length).toBe(1);
    expect((html.match(/construction-answer-space/g) || []).length).toBe(1);
  });

  it('renders multiple-choice options without written answer lines and honors configured answer spaces', () => {
    const html = renderExamPaperHtml({
      version: 1,
      title: 'Mixed Paper',
      subjectName: 'Biology',
      className: 'Grade 12',
      durationMinutes: 60,
      totalMarks: 30,
      school: { name: 'Sample Academy' },
      snapshot: {
        sections: [
          {
            title: 'Section A',
            answerRule: 'ALL',
            responseType: 'MULTIPLE_CHOICE',
            candidateAnswerSpace: 'NONE',
            questions: [{
              number: 1,
              type: 'MULTIPLE_CHOICE',
              stem: 'Which option identifies the independent variable?',
              marks: 2,
              options: ['A. Temperature', 'B. Oxygen volume', 'C. Potato mass', 'D. Time'],
              correctAnswer: 'A. Temperature',
              tasks: [],
              markingKey: [{ task: '', answer: 'A. Temperature', markAllocation: [{ marks: 2, criterion: 'Correct option.' }] }],
            }],
          },
          {
            title: 'Section B',
            answerRule: 'ALL',
            responseType: 'ESSAY',
            candidateAnswerSpace: 'LINED',
            questions: [{
              number: 2,
              type: 'ESSAY',
              stem: 'Discuss the importance of fair testing in biological investigations.',
              marks: 8,
              tasks: [{ label: '', prompt: 'Write a developed essay.', marks: 8 }],
              markingKey: [{ task: '', answer: 'A developed response.', markAllocation: [{ marks: 8, criterion: 'Developed argument.' }] }],
            }],
          },
        ],
      },
      includeAnswers: false,
    });

    expect(html).toContain('mcq-options');
    expect(html).toContain('A. Temperature');
    expect(html).toContain('D. Time');
    expect(html).toContain('mcq-box');
    expect(html).toContain('aria-label="Written answer area"');
    expect(html).not.toContain('graph-answer-space');
  });
});
