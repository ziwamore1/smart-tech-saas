import { biologyBankItems } from './exam-biology-bank';
import { ExaminationComposer } from './examination-composer';

const blueprint = {
  title: 'Mathematics I Pilot Paper',
  totalMarks: 100,
  durationMinutes: 150,
  sections: [
    { code: 'A', title: 'Section A', totalMarks: 80, itemCount: 4, answerRule: 'ALL' as const },
    { code: 'B', title: 'Section B', totalMarks: 20, itemCount: 2, answerRule: 'ONE' as const },
  ],
};

const curriculum = {
  subject: { id: 'subject-1', name: 'Mathematics', code: 'MATH' },
  topics: [{ id: 'topic-1', name: 'Number', competencies: [{ id: 'competency-1', name: 'Use number operations' }] }],
  eocs: [],
  syllabusEntries: [{ code: 'M1', topic: 'Number', competency: 'Use number operations', standard: 'Accurate calculation', sourcePage: 1 }],
};

describe('ExaminationComposer', () => {
  it('composes the ECZ 80/20 structure with real subquestions and reconciled marking keys', () => {
    const result = new ExaminationComposer().compose(blueprint, curriculum);
    const questions = result.sections.flatMap((section: any) => section.questions);
    const candidateMarks = result.sections.reduce((sum: number, section: any) => {
      const expected = blueprint.sections.find(item => item.code === section.code);
      const sectionMarks = section.questions.reduce((inner: number, question: any) => inner + question.marks, 0);
      return sum + (expected?.answerRule === 'ONE' ? section.questions[0].marks : sectionMarks);
    }, 0);

    expect(result.sections).toHaveLength(2);
    expect(result.sections[0].questions).toHaveLength(4);
    expect(result.sections[1].questions).toHaveLength(2);
    expect(result.sections[1].questions.every((question: any) => question.marks === 20)).toBe(true);
    expect(candidateMarks).toBe(100);
    expect(new Set(questions.map((question: any) => question.stem)).size).toBe(questions.length);
    expect(new Set(questions.map((question: any) => question.topic)).size).toBeGreaterThanOrEqual(5);
    expect(questions.every((question: any) => question.tasks.length >= 2)).toBe(true);
    expect(questions.every((question: any) => question.tasks.every((task: any) => task.prompt !== question.stem))).toBe(true);
    expect(questions.every((question: any) => question.tasks.reduce((sum: number, task: any) => sum + task.marks, 0) === question.marks)).toBe(true);
    expect(questions.every((question: any) => question.markingKey.reduce((sum: number, key: any) => sum + key.markAllocation.reduce((inner: number, mark: any) => inner + mark.marks, 0), 0) === question.marks)).toBe(true);
    expect(result.sections[1].instructions).toContain('one');
  });

  it('attaches renderable marking-key diagrams for drawing tasks', () => {
    const result = new ExaminationComposer().compose(blueprint, curriculum);
    const questions = result.sections.flatMap((section: any) => section.questions);
    const keys = questions.flatMap((question: any) => question.markingKey);
    const diagramKeys = keys.filter((key: any) => key.diagram);

    expect(diagramKeys.length).toBeGreaterThanOrEqual(5);
    expect(diagramKeys.every((key: any) => String(key.diagramSvg || '').includes('<svg'))).toBe(true);
    expect(diagramKeys.some((key: any) => key.diagram.type === 'VENN_3_SET')).toBe(true);
    expect(diagramKeys.some((key: any) => key.diagram.type === 'HISTOGRAM')).toBe(true);
    expect(diagramKeys.some((key: any) => key.diagram.type === 'DISTANCE_TIME_GRAPH')).toBe(true);
    expect(diagramKeys.some((key: any) => key.diagram.type === 'TRIANGLE_CONSTRUCTION')).toBe(true);
    const linearProgramming = questions.find((question: any) => question.topic === 'Linear programming');
    expect(linearProgramming.markingKey[2].answer).toContain('K3 300');
  });

  it('maps requested topic-plan topics into the composed paper', () => {
    const topicPlan = [
      { topic: 'Number and financial mathematics', marks: 20 },
      { topic: 'Statistics and probability', marks: 20 },
      { topic: 'Geometry and trigonometry', marks: 20 },
      { topic: 'Linear programming', marks: 20 },
      { topic: 'Relations, functions and graphs', marks: 10 },
      { topic: 'Sets, variation and simultaneous equations', marks: 10 },
    ];
    const result = new ExaminationComposer().compose({ ...blueprint, topicPlan }, curriculum);
    const questions = result.sections.flatMap((section: any) => section.questions);

    expect(topicPlan.every(target => questions.some((question: any) =>
      question.topic.toLowerCase().includes(target.topic.toLowerCase())))).toBe(true);
    expect(new Set(questions.map((question: any) => question.stem)).size).toBe(questions.length);
  });

  it('covers a topic-plan topic that has no fixed mathematics template', () => {
    const topicPlan = [{ topic: 'Vectors', marks: 100 }];
    const result = new ExaminationComposer().compose({
      ...blueprint,
      sections: [{ code: 'A', title: 'Section A', totalMarks: 100, itemCount: 5, answerRule: 'ALL' as const }],
      topicPlan,
    }, curriculum);
    const questions = result.sections.flatMap((section: any) => section.questions);

    expect(questions.every((question: any) => question.topic.toLowerCase().includes('vectors'))).toBe(true);
    expect(new Set(questions.map((question: any) => question.stem)).size).toBe(questions.length);
    expect(questions.every((question: any) => question.tasks.length >= 2)).toBe(true);
  });

  it('keeps verified non-mathematics questions distinct across the official Biology topics', () => {
    const topics = [
      { topic: 'Concepts and Methods in Biology', subtopic: 'Research Project in Biology' },
      { topic: 'Principles of Cellular Life', subtopic: 'Cell Division' },
      { topic: 'Maintenance of the Organism', subtopic: 'Excretion in Plants and Animals' },
      { topic: 'Continuity of Life', subtopic: 'Heredity' },
      { topic: 'Coordination and Response', subtopic: 'Sense Organs in Human beings' },
      { topic: 'Ecological Relationships and Evolution', subtopic: 'Biodiversity' },
    ];
    const result = new ExaminationComposer().compose({
      ...blueprint,
      sections: [{ code: 'A', title: 'Section A', totalMarks: 100, itemCount: 6, answerRule: 'ALL' as const }],
      topicPlan: topics.map((item, index) => ({ topic: item.topic, marks: index === 5 ? 15 : 17 })),
    }, {
      subject: { id: 'biology', name: 'Biology', code: '4012' },
      topics: topics.map((item, index) => ({ id: `topic-${index}`, name: item.topic, competencies: [{ id: `competency-${index}`, name: `Apply ${item.topic}` }] })),
      eocs: [],
      syllabusEntries: topics.map((item, index) => ({ code: `B${index}`, topic: item.topic, subtopic: item.subtopic, competency: `Apply ${item.subtopic}` })),
    });
    const questions = result.sections[0].questions;

    expect(new Set(questions.map((question: any) => question.stem)).size).toBe(6);
    expect(new Set(questions.map((question: any) => question.topic)).size).toBe(6);
    expect(questions.every((question: any) => !/genetic|DNA|allele/i.test(question.stem) || /heredity/i.test(`${question.topic} ${question.subtopic || ''}`))).toBe(true);
  });

  it('rejects topics without verified item-bank evidence instead of emitting generic answers', () => {
    expect(() => new ExaminationComposer().compose({
      ...blueprint,
      sections: [{ code: 'A', title: 'Section A', totalMarks: 100, itemCount: 1, answerRule: 'ALL' as const }],
      topicPlan: [{ topic: 'Genetics', marks: 100 }],
    }, {
      subject: { id: 'biology', name: 'Biology', code: '4012' },
      topics: [{ id: 'topic-1', name: 'Genetics', competencies: [] }],
      eocs: [],
      syllabusEntries: [{ code: 'B1', topic: 'Genetics', subtopic: 'Inheritance', competency: 'Apply genetics' }],
    })).toThrow(/No verified Biology item/);
  });

  it('uses full curriculum topic labels and grammatical marking keys for abbreviated biology plans', () => {
    const biologyCurriculum = {
      subject: { id: 'biology', name: 'Biology', code: '4012' },
      topics: [
        { id: 'topic-1', name: 'Concepts and Methods in Biology', competencies: [{ id: 'competency-1', name: 'Conduct a research project' }] },
        { id: 'topic-2', name: 'Principles of Cellular Life', competencies: [{ id: 'competency-2', name: 'Demonstrate understanding of cell division' }] },
      ],
      eocs: [],
      syllabusEntries: [
        { code: 'B1', topic: 'Concepts and Methods in Biology', subtopic: 'Research Project in Biology', competency: 'Conduct a research project', standard: 'Research project data conducted accordingly', sourcePage: 54 },
        { code: 'B2', topic: 'Principles of Cellular Life', subtopic: 'Cell Division', competency: 'Demonstrate understanding of the process of cell division', standard: 'Cell division stages described correctly', sourcePage: 54 },
      ],
    };
    const result = new ExaminationComposer().compose({
      ...blueprint,
      sections: [{ code: 'A', title: 'Section A', totalMarks: 100, itemCount: 2, answerRule: 'ALL' as const }],
      topicPlan: [
        { topic: 'Concepts and Method in Biology', marks: 50 },
        { topic: 'Principles of Cellular', marks: 50 },
      ],
    }, biologyCurriculum);
    const questions = result.sections[0].questions;
    const paperText = questions.map((question: any) => `${question.topic} ${question.stem}`).join(' ');
    const answers = questions.flatMap((question: any) => question.markingKey.map((key: any) => key.answer)).join('\n');

    expect(paperText).toContain('Concepts and Methods in Biology');
    expect(paperText).toContain('Principles of Cellular Life');
    expect(paperText).not.toMatch(/Concepts and Method(?!s)/);
    expect(paperText).not.toMatch(/Principles of Cellular(?! Life)/);
    expect(answers).not.toMatch(/the learner should|apply the key ideas|demonstrate the expected competence/i);
    expect(answers).toContain('Expected answer: The independent variable is the temperature of the potato and hydrogen peroxide mixture');
    expect(answers).toContain('Expected answer: Mitosis');
  });

  it('uses verified topic-level quick checks when selected biology subtopics have no dedicated item', () => {
    const biologyCurriculum = {
      subject: { id: 'biology', name: 'Biology', code: '4012' },
      topics: [{ id: 'topic-1', name: 'Concepts and Methods in Biology', competencies: [] }],
      eocs: [],
      syllabusEntries: [
        { code: 'B1', topic: 'Concepts and Methods in Biology', subtopic: 'Experimental Design', competency: 'Apply experimental design' },
        { code: 'B2', topic: 'Concepts and Methods in Biology', subtopic: 'Limits of Science', competency: 'Identify limits of science' },
        { code: 'B3', topic: 'Concepts and Methods in Biology', subtopic: 'Scientific Ethics', competency: 'Apply scientific ethics' },
      ],
    };
    const result = new ExaminationComposer().compose({
      ...blueprint,
      sections: [{ code: 'A', title: 'Section A', totalMarks: 3, itemCount: 3, answerRule: 'ALL' as const }],
      topicPlan: [
        { topic: 'Concepts and Methods in Biology — Experimental Design', marks: 1 },
        { topic: 'Concepts and Methods in Biology — Limits of Science', marks: 1 },
        { topic: 'Concepts and Methods in Biology — Scientific Ethics', marks: 1 },
      ],
    }, biologyCurriculum);

    const questions = result.sections[0].questions;
    expect(questions).toHaveLength(3);
    expect(new Set(questions.map((question: any) => question.stem)).size).toBe(3);
    expect(questions.every((question: any) => question.topic === 'Concepts and Methods in Biology')).toBe(true);
  });

  it('uses verified same-topic Biology items for syllabus labels without exact bank aliases', () => {
    const biologyCurriculum = {
      subject: { id: 'biology', name: 'Biology', code: '4012' },
      topics: [{ id: 'topic-1', name: 'Principles of Cellular Life', competencies: [] }],
      eocs: [],
      syllabusEntries: [{
        code: 'B1',
        topic: 'Principles of Cellular Life',
        subtopic: 'Micrographs, Staining Specimen and Preparation of permanent Slides, Detailed cell structure, Properties of Water',
        competency: 'Interpret micrographs and apply staining techniques',
      }],
    };
    const result = new ExaminationComposer().compose({
      ...blueprint,
      sections: [{ code: 'A', title: 'Section A', totalMarks: 1, itemCount: 1, answerRule: 'ALL' as const }],
      topicPlan: [{ topic: 'Principles of Cellular Life — Micrographs, Staining Specimen and Preparation of permanent Slides, Detailed cell structure, Properties of Water', marks: 1 }],
    }, biologyCurriculum);

    expect(result.sections[0].questions).toHaveLength(1);
    expect(result.sections[0].questions[0].topic).toBe('Principles of Cellular Life');
  });

  it('uses a verified full Biology item for a multi-mark health and disease question', () => {
    const result = new ExaminationComposer().compose({
      ...blueprint,
      sections: [{ code: 'A', title: 'Section A', totalMarks: 12, itemCount: 1, answerRule: 'ALL' as const }],
      topicPlan: [{ topic: 'Coordination and Response — Health and Disease', marks: 12 }],
    }, {
      subject: { id: 'biology', name: 'Biology', code: '4012' },
      topics: [{ id: 'topic-1', name: 'Coordination and Response', competencies: [] }],
      eocs: [],
      syllabusEntries: [{
        code: 'B1',
        topic: 'Coordination and Response',
        subtopic: 'Health and Disease',
        competency: 'Explore infectious diseases that affect human beings',
        standard: 'Infectious diseases that affect human beings explored',
      }],
    });

    const question = result.sections[0].questions[0];
    expect(question.topic).toBe('Coordination and Response');
    expect(question.subtopic).toBe('Health and Disease');
    expect(question.marks).toBe(12);
  });

  it('honors configured MCQ and essay layouts with item-based marks and mark-appropriate depth', () => {
    const topics = [
      { topic: 'Concepts and Methods in Biology', subtopic: 'Research Project in Biology' },
      { topic: 'Principles of Cellular Life', subtopic: 'Cell Division' },
      { topic: 'Maintenance of the Organism', subtopic: 'Excretion in Plants and Animals' },
      { topic: 'Continuity of Life', subtopic: 'Heredity' },
      { topic: 'Coordination and Response', subtopic: 'Sense Organs in Human beings' },
      { topic: 'Ecological Relationships and Evolution', subtopic: 'Biodiversity' },
    ];
    const result = new ExaminationComposer().compose({
      title: 'Biology Mixed Layout Paper',
      totalMarks: 100,
      durationMinutes: 120,
      sections: [
        { code: 'A', title: 'Multiple Choice', totalMarks: 20, itemCount: 10, answerRule: 'ALL', responseType: 'MULTIPLE_CHOICE', taskPattern: 'SINGLE_TASK', markingMethod: 'OBJECTIVE_KEY', candidateAnswerSpace: 'NONE' },
        { code: 'B', title: 'Essay', totalMarks: 80, itemCount: 4, answerRule: 'ALL', responseType: 'ESSAY', taskPattern: 'SINGLE_TASK', markingMethod: 'ANALYTIC', candidateAnswerSpace: 'LINED' },
      ],
      topicPlan: topics.map((item, index) => ({ topic: `${item.topic} — ${item.subtopic}`, marks: index === 5 ? 15 : 17 })),
    } as any, {
      subject: { id: 'biology', name: 'Biology', code: '4012' },
      topics: topics.map((item, index) => ({ id: `topic-${index}`, name: item.topic, competencies: [] })),
      eocs: [],
      syllabusEntries: topics.map((item, index) => ({ code: `B${index}`, topic: item.topic, subtopic: item.subtopic, competency: `Apply ${item.subtopic}` })),
    });

    const mcqSection: any = result.sections[0];
    const essaySection: any = result.sections[1];
    const mcq = mcqSection.questions;
    const essays = essaySection.questions;

    expect(mcqSection.responseType).toBe('MULTIPLE_CHOICE');
    expect(mcqSection.candidateAnswerSpace).toBe('NONE');
    expect(mcq).toHaveLength(10);
    expect(mcq.every((question: any) => question.type === 'MULTIPLE_CHOICE' && question.marks === 2)).toBe(true);
    expect(new Set(mcq.map((question: any) => question.stem)).size).toBe(10);
    expect(mcq.every((question: any) => question.options?.length === 4)).toBe(true);
    expect(mcq.every((question: any) => question.options.includes(question.correctAnswer))).toBe(true);
    expect(mcq.every((question: any) => question.markingKey?.[0]?.answer === question.correctAnswer)).toBe(true);
    expect(mcq.every((question: any) => question.tasks.length === 0)).toBe(true);

    expect(essaySection.responseType).toBe('ESSAY');
    expect(essays).toHaveLength(4);
    expect(essays.every((question: any) => question.type === 'ESSAY' && question.marks === 20 && question.tasks.length === 1)).toBe(true);
    expect(essays.every((question: any) => String(question.markingKey?.[0]?.answer || '').split(/\s+/).filter(Boolean).length >= 60)).toBe(true);
  });

  it('uses only curated topic-relevant distractors for every Biology quick multiple-choice item', () => {
    const composer = new ExaminationComposer();
    const quickItems = biologyBankItems.filter(item => item.quick);
    expect(quickItems).toHaveLength(63);

    for (const item of quickItems) {
      expect(item.distractors).toHaveLength(3);
      const template = (composer as any).templateFromBankItem(item, item.topic || '', [], 0);
      const task = template.tasks[0];
      const correct = (composer as any).conciseOption(task.answer);
      const distractors = (composer as any).mcqDistractors(template, task, correct, {
        subject: { id: 'biology', name: 'Biology', code: '4012' },
        topics: [],
        eocs: [],
        syllabusEntries: [],
      }, 1);
      const expectedDistractors = new Set((item.distractors || []).map(value => (composer as any).conciseOption(value)));
      const optionKeys = [correct, ...distractors].map(value => String(value).toLowerCase());

      expect(distractors).toHaveLength(3);
      expect(new Set(optionKeys).size).toBe(4);
      expect(distractors.every(value => expectedDistractors.has(value))).toBe(true);
    }
  });
});
