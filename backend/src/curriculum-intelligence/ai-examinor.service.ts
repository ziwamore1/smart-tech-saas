import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { PrismaService } from '../prisma/prisma.service';
import { ExaminationComposer } from '../exam-authoring/examination-composer';
import { renderDiagramSvg } from '../exam-authoring/exam-diagram-renderer';
import { normalizeBlueprintStructure } from '../exam-authoring/blueprint.types';
import { getSubjectProfile } from '../exam-authoring/exam-subject-profiles';

export interface AiExaminorSectionRequest {
  id?: string;
  code: string;
  title: string;
  instructions?: string;
  totalMarks: number;
  itemCount: number;
  answerRule: 'ALL' | 'ONE' | 'ANY';
  responseType?: string;
  taskPattern?: string;
  markingMethod?: string;
  candidateAnswerSpace?: string;
  questionTypes?: string[];
}

export interface AiExaminorRequest {
  schoolId?: string;
  subjectId: string;
  classId?: string;
  academicStageId?: string;
  totalMarks?: number;
  durationMinutes?: number;
  title?: string;
  sections?: AiExaminorSectionRequest[];
  includeTopics?: string[];
  includeSubtopics?: string[];
  includeEocs?: string[];
  difficultyDistribution?: Record<string, number>;
  cognitiveDistribution?: Record<string, number>;
  topicPlan?: Array<{ topic: string; marks: number; questionCount?: number }>;
  instruction?: string;
}

const SYSTEM_PROMPT = `You are AI-EXAMINOR, the examination authoring and marking-key specialist for Zambia CBC/ECZ examinations.
Create a fair, syllabus-grounded examination for any subject. Use only the supplied curriculum evidence and the selected topics and sub-topics. Do not invent syllabus codes or claim alignment that is not present.
Respect every section's answer rule and exact mark budget. Questions must be candidate-ready, culturally appropriate to Zambia, unambiguous, and use measurable command verbs. Use local Zambian contexts, places, foods, materials, institutions, currency (Kwacha) and everyday situations instead of foreign examples.
Follow ECZ item conventions: a question stem introduces one coherent scenario or data set; the tasks beneath it are separately labelled subquestions such as (a), (b), (c). Each task must be independently assessable, carry its own bracketed mark tariff, and never repeat the parent stem. A 10-mark or 20-mark structured item should normally have two or more meaningful tasks unless the assessment demand genuinely justifies one task. Use contexts that require method, accuracy, reasoning, interpretation or communication marks where appropriate. Distribute the section's marks across tasks and across the selected topics and sub-topics. Never build the entire paper from one topic with repeated questions.
The marking key must show the exact expected answer for every task it belongs to. Never choose an answer from a separate pool, and never write only instructions such as "Award marks for..." or "State the correct..." as an answer. Give method marks, accuracy marks, communication marks, acceptable alternatives and common errors where relevant. Keep marking keys examiner-only.
All subjects must be handled using their own marking conventions: Mathematics needs method/accuracy/communication and units; Biology, Chemistry, Physics and Agriculture need precise scientific terminology, expected observations, equations and calculations, and labelled diagrams for drawing/identification tasks; Geography, History, Civic Education and Religious Education need specific points, local evidence, dates/places or valid alternatives; Commerce and Accounts need correct calculations in Kwacha and complete workings; practical subjects need correct tools, materials, processes and safety points; languages/literature need textual evidence and valid supported interpretation.
When a task asks the candidate to draw, label, sketch, illustrate, plot or construct a graph, diagram, table or practical apparatus — especially in Biology, Chemistry, Physics, Agriculture, Geography, Fashion and Fabrics, or Design and Technology — the marking key for that task must include a complete machine-renderable "diagram" object with all expected labels, not a verbal description. Use one of these types: VENN_3_SET, CARTESIAN_GRAPH, SPEED_TIME_GRAPH, DISTANCE_TIME_GRAPH, HISTOGRAM, TRIANGLE_CONSTRUCTION, or SVG for a subject-specific labelled illustration. SVG must contain static, self-contained drawing elements with visible <text> labels; never include scripts, event handlers, external resources or executable URLs.
Diagram fields: VENN_3_SET {labels:[3 labels], regionValues:{onlyA,onlyB,onlyC,onlyAB,onlyAC,onlyBC,abc,outside}}; CARTESIAN_GRAPH/SPEED_TIME_GRAPH/DISTANCE_TIME_GRAPH {xMin,xMax,yMin,yMax,xLabel,yLabel,lines:[{from:{x,y},to:{x,y},label,dashed}],segments:[{points:[{x,y}],label}],shadedRegion:[{x,y}],points:[{x,y,label,highlight}]}; HISTOGRAM {classes:[{label,frequency}],frequencyPolygon:true}; TRIANGLE_CONSTRUCTION {sideAB,sideAC,angleA,units,scaleLabel,showCircumcircle,showHeight,showConstructionArcs}; SVG {svg,title,caption}.
Return JSON only with: {"sections":[{"code":"","title":"","instructions":"","questions":[{"number":1,"type":"STRUCTURED","stem":"","marks":0,"difficulty":"MEDIUM","bloomLevel":"APPLY","topic":"","subtopic":"","competency":"","tasks":[{"label":"(a)","prompt":"","marks":0}],"traceability":[{"source":"","evidence":""}],"markingKey":[{"task":"(a)","answer":"","markAllocation":[{"marks":1,"criterion":""}],"acceptableAlternatives":[],"diagram":{}}]}]}],"metadata":{"assumptions":[],"qualityChecks":[]}}
Do not include answers in the candidate stem. Every marking-key answer must state the expected answer explicitly for its own task. If a task requires a diagram, include a complete machine-renderable diagram specification with every expected label, axis, legend, class or construction annotation. Cover every selected topic and sub-topic and the cognitive distribution instead of reusing one topic or one command verb for the whole paper.`;

@Injectable()
export class AiExaminorService {
  private readonly composer = new ExaminationComposer();
  private readonly logger = new Logger(AiExaminorService.name);
  private readonly openai?: OpenAI;

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {
    const apiKey = this.config.get<string>('OPENAI_API_KEY');
    if (apiKey) this.openai = new OpenAI({ apiKey, timeout: 30000, maxRetries: 0 });
  }

  getProviderStatus() {
    return {
      providers: [{ id: 'openai', name: 'OpenAI', configured: Boolean(this.openai), model: this.config.get<string>('OPENAI_EXAMINOR_MODEL') || 'gpt-4o' }],
      generationAvailable: Boolean(this.openai),
    };
  }

  async getCurriculumOptions(subjectId: string, classId: string, schoolId?: string) {
    const [subject, classRecord] = await Promise.all([
      this.prisma.subject.findFirst({
        where: { id: subjectId, ...(schoolId ? { schoolId } : {}) },
        select: { id: true, name: true, code: true },
      }),
      this.prisma.class.findFirst({
        where: { id: classId, ...(schoolId ? { schoolId } : {}) },
        include: { levelType: { select: { name: true } } },
      }),
    ]);
    if (!subject) throw new BadRequestException('Subject not found');
    if (!classRecord) throw new BadRequestException('Class not found');

    const formNumber = this.classFormNumber(classRecord.name, classRecord.levelType?.name);
    const entries = await this.prisma.syllabusEntry.findMany({
      where: { subjectId, ...(formNumber ? { formNumber } : {}) },
      orderBy: [{ formNumber: 'asc' }, { sourcePage: 'asc' }, { unitCode: 'asc' }],
    });
    const topics = new Map<string, any>();
    for (const entry of entries) {
      const topicName = this.cleanEvidenceText(entry.topic);
      const topic = topics.get(topicName) || {
        name: topicName,
        code: entry.unitCode,
        subtopics: new Map<string, any>(),
        competencies: [],
        expectedStandards: [],
      };
      if (entry.subtopic) {
        const subtopicName = this.cleanEvidenceText(entry.subtopic);
        const subtopic = topic.subtopics.get(subtopicName) || { name: subtopicName, code: entry.subUnitCode, competencies: [], expectedStandards: [] };
        if (entry.competency) subtopic.competencies.push({ code: entry.competencyCode, name: this.cleanEvidenceText(entry.competency) });
        if (entry.expectedStandard) subtopic.expectedStandards.push(this.cleanEvidenceText(entry.expectedStandard));
        topic.subtopics.set(subtopicName, subtopic);
      }
      if (entry.competency) topic.competencies.push({ code: entry.competencyCode, name: this.cleanEvidenceText(entry.competency) });
      if (entry.expectedStandard) topic.expectedStandards.push(this.cleanEvidenceText(entry.expectedStandard));
      topics.set(topicName, topic);
    }
    return {
      subject,
      class: { id: classRecord.id, name: classRecord.name, formNumber },
      topics: Array.from(topics.values()).map(topic => ({
        ...topic,
        subtopics: Array.from(topic.subtopics.values()),
        competencies: this.uniqueEvidence(topic.competencies),
        expectedStandards: [...new Set(topic.expectedStandards)],
      })),
      source: entries.length ? 'CBC syllabus entries' : 'No form-specific syllabus entries found',
    };
  }

  async generate(request: AiExaminorRequest, options: { requireProvider?: boolean } = {}) {
    if (options.requireProvider && !this.openai) throw new ServiceUnavailableException('AI-EXAMINOR generation requires a configured AI provider');
    const blueprint = this.normaliseBlueprint(request);
    const curriculum = await this.loadCurriculum(request);
    if (!curriculum.subject) throw new BadRequestException('Subject not found');
    const subtopicPairs = this.parseSubtopicSelections(request.includeSubtopics || []);
    const hasExplicitSelection = Boolean(request.includeTopics?.length || subtopicPairs.length);
    if (!blueprint.topicPlan.length || hasExplicitSelection) {
      const pairTopics = Array.from(new Set(subtopicPairs.map(pair => pair.topic || this.findTopicForSubtopic(curriculum, pair.subtopic)).filter(Boolean)));
      const requestedTopics = request.includeTopics?.length ? request.includeTopics : pairTopics;
      const selected = requestedTopics?.length
        ? curriculum.topics.filter(topic => requestedTopics.some(value => value === topic.id || this.normalise(value) === this.normalise(topic.name)))
        : curriculum.topics;
      const topics = selected.length ? selected : curriculum.topics;
      if (topics.length) blueprint.topicPlan = topics.map(topic => ({ topic: topic.name, marks: blueprint.totalMarks / topics.length }));
    }
    blueprint.topicPlan = this.assignTopicQuestionCounts(blueprint.topicPlan, blueprint.sections);
    let artifact = this.buildFallback(blueprint, curriculum);

    if (this.openai) {
      try {
        const response = await this.openai.chat.completions.create({
          model: this.config.get<string>('OPENAI_EXAMINOR_MODEL') || 'gpt-4o',
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: JSON.stringify({ blueprint, curriculum, instruction: request.instruction || null }) },
          ],
        });
        const raw = response.choices[0]?.message?.content;
        if (raw) {
          const candidate = this.parseJson(raw);
           if (this.matchesBlueprintShape(candidate, blueprint) && this.isCandidateReady(candidate, curriculum) && this.hasTopicCoverage(candidate, curriculum, blueprint)) artifact = candidate;
          else this.logger.warn('AI-EXAMINOR returned an incomplete or blueprint-mismatched paper; using deterministic composer.');
        }
      } catch (error) {
        this.logger.warn(`AI-EXAMINOR enrichment failed; using validated fallback: ${(error as Error).message}`);
      }
    }
    return this.validateArtifact(artifact, blueprint, curriculum);
  }

  private normaliseBlueprint(request: AiExaminorRequest) {
    const sections = request.sections?.length ? request.sections : [
      { code: 'A', title: 'Section A', totalMarks: 80, itemCount: 4, answerRule: 'ALL' as const, questionTypes: ['STRUCTURED'] },
      { code: 'B', title: 'Section B', totalMarks: 20, itemCount: 2, answerRule: 'ONE' as const, questionTypes: ['STRUCTURED', 'ESSAY'] },
    ];
    const totalMarks = request.totalMarks ?? sections.reduce((sum, section) => sum + section.totalMarks, 0);
    if (totalMarks <= 0 || sections.some(section => section.totalMarks <= 0 || section.itemCount <= 0)) throw new BadRequestException('Exam marks and item counts must be positive');
    if (sections.reduce((sum, section) => sum + section.totalMarks, 0) !== totalMarks) throw new BadRequestException('Section marks must add up to totalMarks');
    return {
      title: request.title || 'CBC Examination Paper',
      totalMarks,
      durationMinutes: request.durationMinutes || 150,
      sections: normalizeBlueprintStructure({ totalMarks, durationMinutes: request.durationMinutes || 150, sections }).sections,
      topicPlan: request.topicPlan || [],
      cognitiveDistribution: request.cognitiveDistribution || {},
      difficultyDistribution: request.difficultyDistribution || { EASY: 0.2, MEDIUM: 0.5, HARD: 0.3 },
    };
  }

  private async loadCurriculum(request: AiExaminorRequest) {
    const classRecord = request.classId
      ? await this.prisma.class.findFirst({ where: { id: request.classId, ...(request.schoolId ? { schoolId: request.schoolId } : {}) }, include: { levelType: { select: { name: true } } } })
      : null;
    const formNumber = classRecord ? this.classFormNumber(classRecord.name, classRecord.levelType?.name) : undefined;
    const subject = await this.prisma.subject.findFirst({
      where: { id: request.subjectId, ...(request.schoolId ? { schoolId: request.schoolId } : {}) },
      include: {
        Topic: { include: { competencies: true, learningOutcomes: true }, orderBy: { sortOrder: 'asc' } },
        SyllabusEntry: { where: formNumber ? { formNumber } : undefined, orderBy: [{ formNumber: 'asc' }, { sourcePage: 'asc' }] },
      },
    });
    const eocs = await this.prisma.elementOfConstruct.findMany({
      where: { subjectId: request.subjectId, ...(request.includeEocs?.length ? { id: { in: request.includeEocs } } : {}) },
      include: { competencies: true },
      orderBy: { sortOrder: 'asc' },
    });
    const allEntries = subject?.SyllabusEntry || [];
    const allTopicRecords = (subject?.Topic || []).map(topic => ({
      id: topic.id,
      name: this.cleanEvidenceText(topic.name),
      subtopics: [] as any[],
      competencies: topic.competencies.map(c => ({ id: c.id, name: this.cleanEvidenceText(c.name), description: c.description, bloomLevel: c.bloomLevel })),
      expectedStandards: [] as string[],
    }));
    const requestedTopics = (request.includeTopics || []).map(String).filter(Boolean);
    const subtopicPairs = this.parseSubtopicSelections(request.includeSubtopics || []);
    const topicIdToName = new Map(allTopicRecords.map(topic => [topic.id, topic.name]));
    const syllabusIdToName = new Map(allEntries.map(entry => {
      const name = this.cleanEvidenceText(entry.topic);
      return [`syllabus-${this.normalise(name).replace(/[^a-z0-9]+/g, '-')}`, name];
    }));
    const requestedTopicNames = requestedTopics.map(value => topicIdToName.get(value) || syllabusIdToName.get(value) || value);
    const allowedTopic = (name: string) => {
      const topicOk = !requestedTopicNames.length || requestedTopicNames.some(value => this.labelsMatch(name, value));
      const pairOk = !subtopicPairs.length || subtopicPairs.some(pair => !pair.topic || this.labelsMatch(name, pair.topic)) || requestedTopicNames.some(value => this.labelsMatch(name, value));
      return topicOk && pairOk;
    };
    const filteredEntries = allEntries.filter(entry => {
      const topicOk = !requestedTopicNames.length || requestedTopicNames.some(value => this.labelsMatch(entry.topic, value));
      const pairTopicOk = requestedTopicNames.length > 0 || !subtopicPairs.length || subtopicPairs.some(pair => !pair.topic || this.labelsMatch(entry.topic, pair.topic));
      const topicPairs = subtopicPairs.filter(pair => !pair.topic || this.labelsMatch(entry.topic, pair.topic));
      const subtopicOk = !subtopicPairs.length || !topicPairs.length || topicPairs.some(pair => !pair.subtopic || this.labelsMatch(entry.subtopic || '', pair.subtopic));
      return topicOk && pairTopicOk && subtopicOk;
    });
    const subtopicsFor = (topicName: string) => {
      const subtopics = new Map<string, any>();
      for (const entry of filteredEntries) {
        if (!this.labelsMatch(entry.topic, topicName)) continue;
        const name = this.cleanEvidenceText(entry.subtopic);
        if (!name) continue;
        const record = subtopics.get(name) || { name, code: entry.subUnitCode, competencies: [] as Array<{ code?: string | null; name: string }>, expectedStandards: [] as string[] };
        if (entry.competency) record.competencies.push({ code: entry.competencyCode, name: this.cleanEvidenceText(entry.competency) });
        if (entry.expectedStandard) record.expectedStandards.push(this.cleanEvidenceText(entry.expectedStandard));
        subtopics.set(name, record);
      }
      return Array.from(subtopics.values()).map(subtopic => ({
        ...subtopic,
        competencies: this.uniqueEvidence(subtopic.competencies),
        expectedStandards: [...new Set(subtopic.expectedStandards)],
      }));
    };
    const topicRecords = allTopicRecords
      .filter(topic => allowedTopic(topic.name))
      .map(topic => {
        const subtopics = subtopicsFor(topic.name);
        return {
          ...topic,
          subtopics,
          expectedStandards: [...new Set(subtopics.flatMap(subtopic => subtopic.expectedStandards))],
        };
      });
    const knownTopicNames = new Set(topicRecords.map(topic => this.normalise(topic.name)));
    const syllabusTopicRecords = filteredEntries.reduce((records: any[], entry) => {
      const name = this.cleanEvidenceText(entry.topic);
      const normalized = this.normalise(name);
      if (!name || !allowedTopic(name) || knownTopicNames.has(normalized) || records.some(topic => this.normalise(topic.name) === normalized)) return records;
      records.push({
        id: `syllabus-${normalized.replace(/[^a-z0-9]+/g, '-')}`,
        name,
        subtopics: subtopicsFor(name),
        competencies: [],
        expectedStandards: [],
      });
      return records;
    }, []);
    const topics = [...topicRecords, ...syllabusTopicRecords];
    return {
      subject: subject ? { id: subject.id, name: subject.name, code: subject.code } : null,
      topics,
      eocs: eocs.map(eoc => ({ id: eoc.id, name: eoc.name, competencies: eoc.competencies.map(c => c.name) })),
      syllabusEntries: filteredEntries.map(entry => ({
        code: entry.competencyCode,
        topic: this.cleanEvidenceText(entry.topic),
        subtopic: entry.subtopic ? this.cleanEvidenceText(entry.subtopic) : undefined,
        competency: entry.competency ? this.cleanEvidenceText(entry.competency) : undefined,
        standard: entry.expectedStandard ? this.cleanEvidenceText(entry.expectedStandard) : undefined,
        learningActivities: this.serializeLearningActivities(entry.learningActivities),
        sourcePage: entry.sourcePage,
        formNumber: entry.formNumber,
      })),
      formNumber,
    };
  }

  private classFormNumber(...labels: Array<string | null | undefined>) {
    const match = labels.join(' ').match(/(?:form|grade|year|level)\s*([1-4])(?:\b|[a-z])/i);
    return match ? Number(match[1]) : undefined;
  }

  private uniqueEvidence(items: Array<{ code?: string | null; name: string }>) {
    return Array.from(new Map(items.map(item => [`${item.code || ''}:${item.name}`, item])).values());
  }

  private cleanEvidenceText(value: string | null | undefined) {
    return String(value || '')
      .replace(/\s*(?:(?:[.·…]\s*){3,})\d+\s*$/, '')
      .replace(/\b\d+(?:\.\d+)+\b/g, ' ')
      .replace(/[•·…]+/g, ' ')
      .replace(/\s+(?:and|in|of|the|a|an)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private parseSubtopicSelections(values: string[]) {
    return values
      .map(value => String(value || '').trim())
      .filter(Boolean)
      .map(value => {
        const parts = value.split(/\s+[—–-]\s+|::|\|\|/);
        if (parts.length >= 2) {
          return { topic: this.cleanEvidenceText(parts[0]), subtopic: this.cleanEvidenceText(parts.slice(1).join(' — ')) };
        }
        return { topic: '', subtopic: this.cleanEvidenceText(value) };
      })
      .filter(item => item.subtopic);
  }

  private findTopicForSubtopic(curriculum: any, subtopic: string) {
    const entry = (curriculum.syllabusEntries || []).find((item: any) => item.subtopic && this.labelsMatch(item.subtopic, subtopic));
    return entry ? this.cleanEvidenceText(entry.topic) : '';
  }

  private labelsMatch(left: string | null | undefined, right: string | null | undefined) {
    const a = this.normalise(left);
    const b = this.normalise(right);
    if (!a || !b) return false;
    if (a === b || a.includes(b) || b.includes(a)) return true;
    const leftTokens = a.split(/[^a-z0-9]+/).filter(Boolean).map(token => token.replace(/ies$/, 'y').replace(/s$/, ''));
    const rightTokens = b.split(/[^a-z0-9]+/).filter(Boolean).map(token => token.replace(/ies$/, 'y').replace(/s$/, ''));
    const shorter = leftTokens.length <= rightTokens.length ? leftTokens : rightTokens;
    const longer = leftTokens.length <= rightTokens.length ? rightTokens : leftTokens;
    return shorter.length > 0 && shorter.every((token, index) => token === longer[index]);
  }

  private serializeLearningActivities(value: unknown): string | undefined {
    if (!value) return undefined;
    if (typeof value === 'string') return this.cleanEvidenceText(value) || undefined;
    if (Array.isArray(value)) {
      const parts = value.map(item => this.serializeLearningActivities(item)).filter(Boolean) as string[];
      return parts.length ? parts.join('; ') : undefined;
    }
    if (typeof value === 'object') {
      const parts = Object.values(value as Record<string, unknown>)
        .flatMap(item => Array.isArray(item) ? item : [item])
        .map(item => typeof item === 'string' ? this.cleanEvidenceText(item) : '')
        .filter(Boolean);
      return parts.length ? parts.join('; ') : undefined;
    }
    return undefined;
  }

  private buildFallback(blueprint: any, curriculum: any) {
    return this.composer.compose(blueprint, curriculum);
  }

  private assignTopicQuestionCounts(topicPlan: Array<{ topic: string; marks: number; questionCount?: number }>, sections: any[]) {
    const plan = topicPlan.filter(item => String(item.topic || '').trim() && Number(item.marks) > 0);
    if (!plan.length) return [];
    const slots = sections.reduce((sum, section) => sum + Number(section.itemCount || 0), 0);
    const counts = plan.map(() => 0);
    if (slots >= plan.length) plan.forEach((_, index) => { counts[index] = 1; });

    const remaining = slots - counts.reduce((sum, count) => sum + count, 0);
    const totalMarks = plan.reduce((sum, item) => sum + Number(item.marks), 0);
    for (let index = 0; index < Math.max(0, remaining); index += 1) {
      const target = plan.reduce((best, item, itemIndex) => {
        const desired = (slots * Number(item.marks)) / totalMarks;
        const score = desired - counts[itemIndex];
        return score > best.score ? { itemIndex, score } : best;
      }, { itemIndex: 0, score: Number.NEGATIVE_INFINITY });
      counts[target.itemIndex] += 1;
    }

    if (slots < plan.length) {
      counts.fill(0);
      for (let index = 0; index < slots; index += 1) counts[Math.floor((index * plan.length) / slots)] = 1;
    }
    return plan.map((item, index) => ({ ...item, questionCount: counts[index] }));
  }

  private matchesBlueprintShape(artifact: any, blueprint: any) {
    if (!artifact || !Array.isArray(artifact.sections) || artifact.sections.length !== blueprint.sections.length) return false;
    return artifact.sections.every((section: any, index: number) => {
      const expected = blueprint.sections[index];
      if (!Array.isArray(section.questions) || section.questions.length !== expected.itemCount) return false;
      return expected.answerRule === 'ONE'
        ? section.questions.every((question: any) => Number(question.marks || 0) === expected.totalMarks)
        : section.questions.reduce((sum: number, question: any) => sum + Number(question.marks || 0), 0) === expected.totalMarks;
    });
  }

  private isCandidateReady(artifact: any, curriculum?: any) {
    const subjectName = curriculum?.subject?.name || '';
    const questions = artifact.sections.flatMap((section: any) => section.questions || []);
    if (!questions.length) return false;
    const stems = questions.map((question: any) => this.normalise(question.stem));
    if (new Set(stems).size !== stems.length) return false;
    const firstTaskPrompts = questions.map((question: any) => this.normalise(question.tasks?.[0]?.prompt));
    if (questions.length > 1 && new Set(firstTaskPrompts).size < Math.min(questions.length, 3)) return false;
    return questions.every((question: any, index: number) => {
      const stem = stems[index];
      const tasks = Array.isArray(question.tasks) ? question.tasks : [];
      if (stem.length < 40 || tasks.length < this.minimumTaskCount(question)) return false;
      if (this.isGenericScaffold(stem, tasks.map((task: any) => this.normalise(task.prompt)))) return false;
      const prompts = tasks.map((task: any) => this.normalise(task.prompt));
      if (new Set(prompts).size !== prompts.length) return false;
      if (prompts.some(prompt => prompt.length < 12 || prompt === stem || this.isPlaceholderPrompt(prompt))) return false;
      const taskMarks = tasks.reduce((sum: number, task: any) => sum + Number(task.marks || 0), 0);
      if (taskMarks !== Number(question.marks || 0)) return false;
      return this.markingKeyCoversTasks(question, tasks) && this.diagramsCoverTasks(question, tasks, subjectName);
    });
  }

  private minimumTaskCount(question: any) {
    return Number(question.marks || 0) >= 10 ? 2 : 1;
  }

  private isPlaceholderPrompt(prompt: string) {
    return /using the syllabus content|demonstrate the competency|show your working and give a clear final response|show the method, calculations and justification needed to answer the question|state the answer and justify your conclusion/i.test(prompt);
  }

  private isGenericScaffold(stem: string, prompts: string[]) {
    const scaffoldMarkers = [
      'school improvement team',
      'community committee',
      'small enterprise',
      'public service team',
      'defensible recommendation',
      'key terms associated with',
      'information in the scenario',
      'communicate the final recommendation',
    ];
    const markerCount = scaffoldMarkers.filter(marker => stem.includes(marker) || prompts.some(prompt => prompt.includes(marker))).length;
    return markerCount >= 2;
  }

  private hasTopicCoverage(artifact: any, curriculum: any, blueprint: any) {
    const questions = artifact.sections.flatMap((section: any) => section.questions || []);
    const generated = questions.map((question: any) => this.normalise(question.topic));
    const selected = (blueprint.topicPlan?.length ? blueprint.topicPlan.filter((topic: any) => topic.questionCount !== 0) : curriculum.topics || [])
      .map((topic: any) => this.normalise(this.baseTopic(topic.topic || topic.name || topic)))
      .filter(Boolean);
    if (selected.length <= 1) return true;
    return selected.slice(0, questions.length).every(topic => generated.some(value => value.includes(topic) || topic.includes(value)));
  }

  private baseTopic(value: any) {
    return String(value || '').split(/\s+[—–-]\s+|::|\|\|/)[0].trim();
  }

  private markingKeyCoversTasks(question: any, tasks: any[]) {
    const keys = Array.isArray(question.markingKey) ? question.markingKey : [];
    if (!keys.length) return false;
    return tasks.every((task: any) => keys.some((key: any) => this.normalise(key.task) === this.normalise(task.label) && this.hasExplicitAnswer(key.answer)));
  }

  private hasExplicitAnswer(answer: any) {
    const value = this.normalise(answer);
    if (value.length < 3) return false;
    if (/^award marks?\b/.test(value) || /^mark(s)? should be awarded\b/.test(value)) return false;
    if (/^expected answer:\s*apply (knowledge|understanding) of\b/.test(value)) return false;
    if (/use the evidence to (knowledge|understanding)\b/.test(value)) return false;
    const content = value.replace(/^expected answer:\s*/, '');
    if (/^(state the (correct|expected|main|key)|describe the expected|explain the expected|give the expected|name the expected|list the expected|outline the expected|apply the (knowledge|understanding)|show your working|award marks?|mark(s)? should be awarded)\b/.test(content)) return false;
    return true;
  }

  private diagramsCoverTasks(question: any, tasks: any[], subjectName = '') {
    const keys = Array.isArray(question.markingKey) ? question.markingKey : [];
    return tasks.every((task: any) => {
      if (!this.requiresDiagram(task.prompt, subjectName)) return true;
      const key = keys.find((item: any) => this.normalise(item.task) === this.normalise(task.label));
      return this.hasRenderableDiagram(key);
    });
  }

  private requiresDiagram(prompt: string, subjectName = '') {
    const value = this.normalise(prompt);
    const family = getSubjectProfile(subjectName).family;
    const drawing = /\b(draw|construct|plot|sketch|represent|illustrate|label|annotate)\b/.test(value);
    const diagram = /\b(venn|diagram|graph|histogram|frequency polygon|frequency curve|cartesian|feasible region|circumcircle|scale drawing|scale model|construction|apparatus|table|circuit|ray|cell|flower|seed|microscope|reflex arc|food web|particle|atomic|electrolysis|heart|structure)\b/.test(value);
    const scienceDrawing = ['biology', 'chemistry', 'physics', 'agriculture', 'fashion-fabrics', 'design-technology', 'geography'].includes(family)
      && /\b(draw|sketch|illustrate|label|annotate|diagram)\b/.test(value);
    return (drawing && diagram) || scienceDrawing;
  }

  private hasRenderableDiagram(key: any) {
    if (!key?.diagram || typeof key.diagram !== 'object') return false;
    const diagram = key.diagram;
    if (diagram.type === 'VENN_3_SET' && (!Array.isArray(diagram.labels) || diagram.labels.length !== 3)) return false;
    if (['CARTESIAN_GRAPH', 'SPEED_TIME_GRAPH', 'DISTANCE_TIME_GRAPH'].includes(diagram.type) && (!diagram.xLabel || !diagram.yLabel)) return false;
    if (diagram.type === 'HISTOGRAM' && (!Array.isArray(diagram.classes) || diagram.classes.some((item: any) => !item.label))) return false;
    if (diagram.type === 'TRIANGLE_CONSTRUCTION' && (!diagram.units || !diagram.scaleLabel)) return false;
    if (diagram.type === 'SVG' && (typeof diagram.svg !== 'string' || !/<text|<tspan/i.test(diagram.svg))) return false;
    try {
      const svg = renderDiagramSvg(diagram);
      return Boolean(svg && svg.includes('<svg'));
    } catch {
      return false;
    }
  }

  private parseJson(raw: string) {
    try {
      return JSON.parse(raw.replace(/^```json\s*|```$/g, '').trim());
    } catch {
      throw new BadRequestException('AI-EXAMINOR returned invalid JSON');
    }
  }

  private validateArtifact(artifact: any, blueprint: any, curriculum: any) {
    if (!artifact || !Array.isArray(artifact.sections) || artifact.sections.length !== blueprint.sections.length) throw new BadRequestException('Generated paper does not match its section blueprint');
    const questions = artifact.sections.flatMap((section: any, index: number) => {
      const expected = blueprint.sections[index];
      if (!Array.isArray(section.questions) || section.questions.length !== expected.itemCount) throw new BadRequestException(`Section ${expected.code} has an invalid item count`);
      const sectionMarks = section.questions.reduce((sum: number, question: any) => sum + Number(question.marks || 0), 0);
      if (expected.answerRule === 'ONE' ? section.questions.some((question: any) => Number(question.marks || 0) !== expected.totalMarks) : sectionMarks !== expected.totalMarks) throw new BadRequestException(`Section ${expected.code} marks do not match its blueprint`);
      return section.questions;
    });
    const plannedTopics = (blueprint.topicPlan || [])
      .filter((item: any) => item.questionCount !== 0)
      .map((item: any) => this.normalise(this.baseTopic(item.topic)))
      .filter(Boolean);
    const availableTopics = plannedTopics.length
      ? plannedTopics
      : curriculum.topics.map((topic: any) => this.normalise(topic.name));
    const generatedTopics = questions.map((question: any) => this.normalise(question.topic));
    const requiredTopics = availableTopics.slice(0, questions.length);
    if (requiredTopics.length > 1 && !requiredTopics.every(topic => generatedTopics.some(value => value.includes(topic) || topic.includes(value)))) {
      throw new BadRequestException('Generated paper does not distribute questions across the selected syllabus topics');
    }
    const firstTaskPrompts = questions.map((question: any) => this.normalise(question.tasks?.[0]?.prompt));
    if (questions.length > 1 && new Set(firstTaskPrompts).size < Math.min(questions.length, 3)) {
      throw new BadRequestException('Generated paper repeats the same assessment demand across questions');
    }
    const stems = new Set<string>();
    for (const question of questions) {
      if (!question.stem || !question.markingKey?.length || !question.tasks?.length) throw new BadRequestException('Every generated question requires tasks and a marking key');
      const normalizedStem = this.normalise(question.stem);
      if (stems.has(normalizedStem)) throw new BadRequestException(`Duplicate question text detected for question ${question.number}`);
      stems.add(normalizedStem);
      const tasks = question.tasks;
      if (tasks.length < this.minimumTaskCount(question)) throw new BadRequestException(`Question ${question.number} needs more than one independently assessable task for its mark tariff`);
      const prompts = tasks.map((task: any) => this.normalise(task.prompt));
      if (this.isGenericScaffold(normalizedStem, prompts)) throw new BadRequestException(`Question ${question.number} uses the legacy generic examination scaffold`);
      if (new Set(prompts).size !== prompts.length) throw new BadRequestException(`Question ${question.number} contains duplicate task prompts`);
      if (tasks.some((task: any) => Number(task.marks || 0) <= 0)) throw new BadRequestException(`Question ${question.number} has a task with invalid marks`);
      const labels = tasks.filter((task: any) => String(task.label || '').trim()).map((task: any) => this.normalise(task.label));
      if (labels.length && new Set(labels).size !== labels.length) throw new BadRequestException(`Question ${question.number} contains duplicate task labels`);
      const taskMarks = tasks.reduce((sum: number, task: any) => sum + Number(task.marks || 0), 0);
      const keyMarks = question.markingKey.reduce((sum: number, key: any) => sum + (key.markAllocation || []).reduce((inner: number, mark: any) => inner + Number(mark.marks || 0), 0), 0);
      if (tasks.some((task: any) => this.normalise(task.prompt) === normalizedStem)) throw new BadRequestException(`Question ${question.number} repeats its parent text as a task`);
      if (!this.markingKeyCoversTasks(question, tasks)) throw new BadRequestException(`Question ${question.number} marking key does not cover every task`);
      if (!this.diagramsCoverTasks(question, tasks, curriculum.subject?.name || '')) throw new BadRequestException(`Question ${question.number} is missing a required marking-key diagram`);
      if (taskMarks !== Number(question.marks) || keyMarks !== taskMarks) throw new BadRequestException(`Question ${question.number} marking allocations do not equal its marks`);
      question.markingKey = (question.markingKey || []).map((key: any) => {
        const diagramSvg = key.diagram ? renderDiagramSvg(key.diagram) : key.diagramSvg;
        if (key.diagram && !diagramSvg) throw new BadRequestException(`Question ${question.number} contains an invalid marking-key diagram`);
        return { ...key, diagramSvg };
      });
    }
    return {
      title: blueprint.title,
      subject: curriculum.subject,
      durationMinutes: blueprint.durationMinutes,
      totalMarks: blueprint.totalMarks,
      sections: artifact.sections.map((section: any, index: number) => ({
        ...section,
        answerRule: blueprint.sections[index].answerRule,
        instructions: this.sectionInstructions(blueprint.sections[index].answerRule),
        questions: section.questions.map((question: any) => ({
          ...question,
          difficulty: question.difficulty || 'MEDIUM',
          bloomLevel: question.bloomLevel || 'APPLY',
          topic: question.topic || 'General syllabus content',
          competency: question.competency || 'Apply the assessed competency',
        })),
      })),
      markingKey: questions.flatMap((question: any) => question.markingKey.map((key: any) => ({ questionNumber: question.number, ...key }))),
      metadata: { ...artifact.metadata, generatedBy: 'AI-EXAMINOR', aiEnriched: Boolean(this.openai), blueprint },
    };
  }

  private sectionInstructions(answerRule: AiExaminorSectionRequest['answerRule']) {
    if (answerRule === 'ONE') return 'Answer one item in this section.';
    if (answerRule === 'ANY') return 'Answer the required number of items indicated by the examination instructions.';
    return 'Answer all items in this section.';
  }

  private normalise(value: any) {
    return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }
}
