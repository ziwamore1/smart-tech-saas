import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { PrismaService } from '../prisma/prisma.service';
import { ExaminationComposer } from '../exam-authoring/examination-composer';
import { renderDiagramSvg } from '../exam-authoring/exam-diagram-renderer';
import { candidateSectionMarks, normalizeBlueprintStructure } from '../exam-authoring/blueprint.types';
import { canonicalSubjectTopicLabel, getSubjectProfile } from '../exam-authoring/exam-subject-profiles';
import { loadCbcSyllabusRows } from './cbc-syllabus-source';
import {
  CBC_SYLLABUS_CURRICULUM,
  CBC_SYLLABUS_DOCUMENT_TYPE,
  isPublishedCbcSyllabusMetadata,
  resolveCbcSyllabusUploadPath,
} from './cbc-syllabus-storage';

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
Respect every section's answer rule, responseType, taskPattern, markingMethod, candidateAnswerSpace and exact mark budget. A section's configured response type is mandatory: MULTIPLE_CHOICE and OBJECTIVE sections must produce multiple-choice questions with answer options, ESSAY sections must produce essay questions, STRUCTURED sections must produce structured written items, and PRACTICAL/DRAWING sections must produce practical or drawing items. Never replace every section with the same short-answer format.
Respect the configured number of items and marks. Distribute section marks evenly across items unless the blueprint allows one item; each item's task marks must reconcile exactly to its item total. A section with 10 items and 20 marks produces 10 items of 2 marks each.
Follow ECZ item conventions for written questions: a question stem introduces one coherent scenario or data set; the tasks beneath it are separately labelled subquestions such as (a), (b), (c). Each task must be independently assessable, carry its own bracketed mark tariff, and never repeat the parent stem. If taskPattern is SINGLE_TASK, use one task for the item; if MULTI_TASK, use two or more meaningful tasks where the mark tariff warrants it. Use contexts that require method, accuracy, reasoning, interpretation, evidence or communication marks where appropriate. Distribute marks across the selected topics and sub-topics and never build the whole paper from one repeated question.
The marking key must show the exact expected answer for every task it belongs to. Answer depth must match the task's mark allocation: a 1-mark item needs one precise point, a 2-mark item needs a complete short answer, and a 4-6 mark task needs a developed answer with several distinct creditworthy points, explanation of cause/effect or mechanism, and application to the context. A 8-20 mark essay needs a developed argument with multiple points, evidence or examples, analysis and a clear judgement. Never give a one-line answer for a high-tariff task. Never write only instructions such as "Award marks for..." or "State the correct..." as an answer. Give method marks, accuracy marks, communication marks, acceptable alternatives and common errors where relevant. Keep marking keys examiner-only.
Multiple-choice questions must be shaped as {"number":1,"type":"MULTIPLE_CHOICE","stem":"complete scenario and question","marks":0,"difficulty":"MEDIUM","bloomLevel":"APPLY","topic":"","subtopic":"","competency":"","options":["A. ...","B. ...","C. ...","D. ..."],"correctAnswer":"B. ... exact matching option text ...","explanation":"why the option is correct","tasks":[],"traceability":[{"source":"","evidence":""}],"markingKey":[{"task":"","answer":"B. ... exact matching option text ...","markAllocation":[{"marks":1,"criterion":"Correct option selected."}],"acceptableAlternatives":[]}]}. Each multiple-choice item must have exactly four plausible, distinct options, one unambiguous correct option and distractors drawn from common misconceptions in the same subject.
Written questions must use "type":"STRUCTURED" for structured items and "type":"ESSAY" for essay items, shaped as {"number":1,"type":"STRUCTURED","stem":"","marks":0,"difficulty":"MEDIUM","bloomLevel":"APPLY","topic":"","subtopic":"","competency":"","tasks":[{"label":"(a)","prompt":"","marks":0}],"traceability":[{"source":"","evidence":""}],"markingKey":[{"task":"(a)","answer":"developed expected answer proportional to the task marks","markAllocation":[{"marks":2,"criterion":"..."},{"marks":2,"criterion":"..."}],"acceptableAlternatives":[],"diagram":{}}]}.
All subjects must follow their own marking conventions: Mathematics needs method/accuracy/communication and units; Biology, Chemistry, Physics and Agriculture need precise scientific terminology, expected observations, equations and calculations, and labelled diagrams for drawing/identification tasks; Geography, History, Civic Education and Religious Education need specific points, local evidence, dates/places or valid alternatives; Commerce and Accounts need correct calculations in Kwacha and complete workings; practical subjects need correct tools, materials, processes and safety points; languages/literature need textual evidence and valid supported interpretation. Use local Zambian contexts, places, foods, materials, institutions, currency (Kwacha) and everyday situations instead of foreign examples.
When a task asks the candidate to draw, label, sketch, illustrate, plot or construct a graph, diagram, table or practical apparatus — especially in Biology, Chemistry, Physics, Agriculture, Geography, Fashion and Fabrics, or Design and Technology — the marking key for that task must include a complete machine-renderable "diagram" object with all expected labels, not a verbal description. Use one of these types: VENN_3_SET, CARTESIAN_GRAPH, SPEED_TIME_GRAPH, DISTANCE_TIME_GRAPH, HISTOGRAM, TRIANGLE_CONSTRUCTION, or SVG for a subject-specific labelled illustration. SVG must contain static, self-contained drawing elements with visible <text> labels; never include scripts, event handlers, external resources or executable URLs.
Diagram fields: VENN_3_SET {labels:[3 labels], regionValues:{onlyA,onlyB,onlyC,onlyAB,onlyAC,onlyBC,abc,outside}}; CARTESIAN_GRAPH/SPEED_TIME_GRAPH/DISTANCE_TIME_GRAPH {xMin,xMax,yMin,yMax,xLabel,yLabel,lines:[{from:{x,y},to:{x,y},label,dashed}],segments:[{points:[{x,y}],label}],shadedRegion:[{x,y}],points:[{x,y,label,highlight}]}; HISTOGRAM {classes:[{label,frequency}],frequencyPolygon:true}; TRIANGLE_CONSTRUCTION {sideAB,sideAC,angleA,units,scaleLabel,showCircumcircle,showHeight,showConstructionArcs}; SVG {svg,title,caption}.
Return JSON only with sections matching the supplied blueprint exactly and a metadata object containing assumptions and qualityChecks. Do not include answers in the candidate stem. Cover every selected topic and sub-topic and the cognitive distribution instead of reusing one topic or one command verb for the whole paper.`;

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
        select: { id: true, name: true, code: true, schoolId: true },
      }),
      this.prisma.class.findFirst({
        where: { id: classId, ...(schoolId ? { schoolId } : {}) },
        include: { levelType: { select: { name: true } } },
      }),
    ]);
    if (!subject) throw new BadRequestException('Subject not found');
    if (!classRecord) throw new BadRequestException('Class not found');

    const formNumber = this.classFormNumber(classRecord.name, classRecord.levelType?.name);
    const uploadedSyllabusPath = await this.resolvePublishedSyllabusFile(subject, schoolId || subject.schoolId);
    const pdfRows = await loadCbcSyllabusRows(subject, formNumber, { filePath: uploadedSyllabusPath });
    const entries: any[] = pdfRows.length
      ? pdfRows.map(row => ({
        formNumber: row.formNumber,
        sourcePage: row.sourcePage,
        unitCode: row.conceptCode,
        subUnitCode: row.subtopicCode,
        competencyCode: row.competencyCode,
        topic: row.concept,
        subtopic: row.subtopic,
        competency: row.competency,
        expectedStandard: row.expectedStandard,
        learningActivities: row.learningActivities.join(' '),
        rawText: row.rawText,
      }))
      : await this.prisma.syllabusEntry.findMany({
        where: { subjectId, ...(formNumber ? { formNumber } : {}) },
        orderBy: [{ formNumber: 'asc' }, { sourcePage: 'asc' }, { unitCode: 'asc' }],
      });
    const topicLabels = entries.map(entry => canonicalSubjectTopicLabel(subject.name, entry.topic)).filter(Boolean);
    const subtopicLabels = entries.map(entry => this.cleanEvidenceText(entry.subtopic)).filter(Boolean);
    const topics = new Map<string, any>();
    for (const entry of entries) {
      const topicName = this.canonicalLabel(canonicalSubjectTopicLabel(subject.name, entry.topic), topicLabels);
      if (!topicName) continue;
      const topic = topics.get(topicName) || {
        name: topicName,
        code: entry.unitCode,
        subtopics: new Map<string, any>(),
        competencies: [],
        expectedStandards: [],
      };
      if (entry.subtopic) {
        const subtopicName = this.canonicalLabel(entry.subtopic, subtopicLabels);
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
      source: entries.length
        ? (pdfRows.length ? 'CBC syllabus PDF (authoritative)' : 'CBC syllabus entries')
        : 'No form-specific syllabus entries found',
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
    let artifact: any;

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
          if (this.matchesBlueprintShape(candidate, blueprint) && this.isCandidateReady(candidate, curriculum, blueprint) && this.hasTopicCoverage(candidate, curriculum, blueprint)) artifact = candidate;
          else this.logger.warn('AI-EXAMINOR returned an incomplete, generic or blueprint-mismatched paper; using verified item-bank composer.');
        }
      } catch (error) {
        this.logger.warn(`AI-EXAMINOR enrichment failed; using verified item-bank composer: ${(error as Error).message}`);
      }
    }
    if (!artifact) artifact = this.buildFallback(blueprint, curriculum);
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

  private async resolvePublishedSyllabusFile(subject: { id: string; schoolId?: string | null }, schoolId?: string | null) {
    const scopeSchoolId = subject.schoolId || schoolId;
    if (!scopeSchoolId || !this.prisma.syllabusDocument?.findMany) return null;
    const documents = await this.prisma.syllabusDocument.findMany({
      where: {
        schoolId: scopeSchoolId,
        documentType: CBC_SYLLABUS_DOCUMENT_TYPE,
        curriculum: CBC_SYLLABUS_CURRICULUM,
        subjects: { some: { subjectId: subject.id } },
      },
      select: { filePath: true, metadata: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
    });
    const published = documents.find(document => isPublishedCbcSyllabusMetadata(document.metadata));
    return published ? resolveCbcSyllabusUploadPath(published.filePath) : null;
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
    const subjectName = subject?.name;
    const uploadedSyllabusPath = subject
      ? await this.resolvePublishedSyllabusFile({ id: subject.id, schoolId: subject.schoolId }, request.schoolId || subject.schoolId)
      : null;
    const pdfRows = subject ? await loadCbcSyllabusRows({ name: subject.name, code: subject.code }, formNumber, { filePath: uploadedSyllabusPath }) : [];
    const usingPdf = pdfRows.length > 0;
    const rawAllEntries = usingPdf
      ? pdfRows.map(row => ({
        formNumber: row.formNumber,
        sourcePage: row.sourcePage,
        unitCode: row.conceptCode,
        subUnitCode: row.subtopicCode,
        competencyCode: row.competencyCode,
        topic: row.concept,
        subtopic: row.subtopic,
        competency: row.competency,
        expectedStandard: row.expectedStandard,
        learningActivities: row.learningActivities.join(' '),
        rawText: row.rawText,
      }))
      : subject?.SyllabusEntry || [];
    const rawAllTopicRecords = usingPdf ? [] : subject?.Topic || [];
    const topicCandidateLabels = [
      ...rawAllTopicRecords.map(topic => this.cleanEvidenceText(topic.name)),
      ...rawAllEntries.map(entry => this.cleanEvidenceText(entry.topic)),
    ].map(label => canonicalSubjectTopicLabel(subjectName, label)).filter(Boolean);
    const subtopicCandidateLabels = rawAllEntries.map(entry => this.cleanEvidenceText(entry.subtopic)).filter(Boolean);
    const canonicalTopic = (value: string | null | undefined) => this.canonicalLabel(canonicalSubjectTopicLabel(subjectName, this.cleanEvidenceText(value)), topicCandidateLabels);
    const allEntries = rawAllEntries.map(entry => ({
      ...entry,
      topic: canonicalTopic(entry.topic),
      subtopic: entry.subtopic ? this.canonicalLabel(entry.subtopic, subtopicCandidateLabels) : entry.subtopic,
    }));
    const allTopicRecords = rawAllTopicRecords.map(topic => ({
      id: topic.id,
      name: canonicalTopic(topic.name),
      subtopics: [] as any[],
      competencies: topic.competencies.map(c => ({ id: c.id, name: this.cleanEvidenceText(c.name), description: c.description, bloomLevel: c.bloomLevel })),
      expectedStandards: [] as string[],
    }));
    const requestedTopics = (request.includeTopics || []).map(String).filter(Boolean);
    const subtopicPairs = this.parseSubtopicSelections(request.includeSubtopics || []);
    const topicIdToName = new Map(allTopicRecords.map(topic => [topic.id, topic.name]));
    const syllabusIdToName = new Map(allEntries.map(entry => {
      const name = entry.topic;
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
      })
      .filter((topic, index, records) => records.findIndex(candidate => this.normalise(candidate.name) === this.normalise(topic.name)) === index);
    const knownTopicNames = new Set(topicRecords.map(topic => this.normalise(topic.name)));
    const syllabusTopicRecords = filteredEntries.reduce((records: any[], entry) => {
      const name = canonicalTopic(entry.topic);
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
        topic: entry.topic,
        subtopic: entry.subtopic || undefined,
        competency: entry.competency ? this.cleanEvidenceText(entry.competency) : undefined,
        standard: entry.expectedStandard ? this.cleanEvidenceText(entry.expectedStandard) : undefined,
        learningActivities: this.serializeLearningActivities(entry.learningActivities),
        sourcePage: entry.sourcePage,
        formNumber: entry.formNumber,
      })),
      formNumber,
      source: usingPdf ? 'CBC syllabus PDF (authoritative)' : 'Database syllabus entries',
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
      .replace(/\s+/g, ' ')
      .trim();
  }

  private canonicalLabel(value: string | null | undefined, candidates: string[]) {
    const cleaned = this.cleanEvidenceText(value);
    if (!cleaned) return '';
    const list = Array.from(new Set([cleaned, ...candidates.map(candidate => this.cleanEvidenceText(candidate))].filter(Boolean)));
    const normalized = this.normalise(cleaned);
    const exact = list.filter(candidate => this.normalise(candidate) === normalized);
    if (exact.length) return this.preferredLabel(exact);
    const tokenKey = (text: string) => text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(token => token.replace(/ies$/, 'y').replace(/s$/, ''))
      .join(' ');
    const key = tokenKey(cleaned);
    const equivalent = list.filter(candidate => tokenKey(candidate) === key);
    if (equivalent.length) return this.preferredLabel(equivalent);
    const abbreviated = list.filter(candidate => this.tokenPrefixMatch(candidate, cleaned));
    if (abbreviated.length) return this.preferredLabel(abbreviated);
    return cleaned;
  }

  private preferredLabel(labels: string[]) {
    return [...labels].sort((a, b) => {
      const incompleteA = /\b(?:and|in|of|the|a|an)$/i.test(a) ? 1 : 0;
      const incompleteB = /\b(?:and|in|of|the|a|an)$/i.test(b) ? 1 : 0;
      if (incompleteA !== incompleteB) return incompleteA - incompleteB;
      const tokenDifference = this.labelTokens(b).length - this.labelTokens(a).length;
      if (tokenDifference !== 0) return tokenDifference;
      return b.length - a.length;
    })[0];
  }

  private tokenPrefixMatch(left: string, right: string) {
    const a = this.labelTokens(left);
    const b = this.labelTokens(right);
    if (!a.length || !b.length) return false;
    const shorter = a.length <= b.length ? a : b;
    const longer = a.length <= b.length ? b : a;
    return shorter.every((token, index) => token === longer[index]);
  }

  private labelTokens(value: string) {
    return value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(token => token.replace(/ies$/, 'y').replace(/s$/, ''));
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
    if (a === b) return true;
    return this.tokenPrefixMatch(a, b) || this.tokenPrefixMatch(b, a);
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
      const responseType = String(expected.responseType || 'STRUCTURED').toUpperCase();
      if (!section.questions.every((question: any) => this.questionMatchesResponse(question, responseType))) return false;
      if (responseType === 'MULTIPLE_CHOICE' || responseType === 'OBJECTIVE') {
        if (!section.questions.every((question: any) => this.multipleChoiceReady(question))) return false;
      }
      const configuredMarksMatch = expected.questionMarks?.length
        ? section.questions.every((question: any, itemIndex: number) => Number(question.marks || 0) === Number(expected.questionMarks[itemIndex]))
        : expected.answerRule === 'ONE'
          ? section.questions.every((question: any) => Number(question.marks || 0) === expected.totalMarks)
          : true;
      return configuredMarksMatch && candidateSectionMarks(expected, section.questions) === expected.totalMarks;
    });
  }

  private isCandidateReady(artifact: any, curriculum?: any, blueprint?: any) {
    const subjectName = curriculum?.subject?.name || '';
    const sections = Array.isArray(artifact.sections) ? artifact.sections : [];
    const questions = sections.flatMap((section: any) => section.questions || []);
    if (!questions.length) return false;
    const stems = questions.map((question: any) => this.normalise(question.stem));
    if (new Set(stems).size !== stems.length) return false;
    const writtenQuestions = questions.filter((question: any, index: number) => {
      const sectionIndex = sections.findIndex((section: any) => (section.questions || []).includes(question));
      const expected = blueprint?.sections?.[sectionIndex] || sections[sectionIndex];
      return !this.isMultipleChoiceType(expected?.responseType);
    });
    const firstTaskPrompts = writtenQuestions.map((question: any) => this.normalise(question.tasks?.[0]?.prompt));
    if (writtenQuestions.length > 1 && new Set(firstTaskPrompts).size < Math.min(writtenQuestions.length, 3)) return false;
    return sections.every((section: any, sectionIndex: number) => {
      const expected = blueprint?.sections?.[sectionIndex] || section;
      const responseType = String(expected.responseType || section.responseType || 'STRUCTURED').toUpperCase();
      const sectionQuestions = Array.isArray(section.questions) ? section.questions : [];
      return sectionQuestions.every((question: any) => {
        const stem = this.normalise(question.stem);
        if (stem.length < 25) return false;
        if (!this.questionMatchesResponse(question, responseType)) return false;
        if (this.isMultipleChoiceType(responseType)) {
          if (!this.multipleChoiceReady(question)) return false;
          if (this.hasMalformedLabel(question.topic) || this.hasMalformedLabel(question.subtopic)) return false;
          return true;
        }
        const tasks = Array.isArray(question.tasks) ? question.tasks : [];
        if (stem.length < 40 || tasks.length < this.minimumTaskCount(question, responseType, expected.taskPattern)) return false;
        if (this.isGenericScaffold(stem, tasks.map((task: any) => this.normalise(task.prompt)))) return false;
        const prompts = tasks.map((task: any) => this.normalise(task.prompt));
        if (new Set(prompts).size !== prompts.length) return false;
        if (prompts.some(prompt => prompt.length < 12 || prompt === stem || this.isPlaceholderPrompt(prompt))) return false;
        const taskMarks = tasks.reduce((sum: number, task: any) => sum + Number(task.marks || 0), 0);
        if (taskMarks !== Number(question.marks || 0)) return false;
        if (this.hasMalformedLabel(question.topic) || this.hasMalformedLabel(question.subtopic)) return false;
        const keys = Array.isArray(question.markingKey) ? question.markingKey : [];
        const answerProblem = keys.some((key: any) => {
          const task = tasks.find((candidate: any) => this.normalise(candidate.label) === this.normalise(key.task));
          return task && (this.hasGenericAnswerLanguage(key.answer) || this.answerRepeatsPrompt(task.prompt, key.answer) || this.answerDepthInsufficient(key.answer, task.marks));
        });
        if (answerProblem) return false;
        return this.markingKeyCoversTasks(question, tasks) && this.diagramsCoverTasks(question, tasks, subjectName);
      });
    });
  }

  private minimumTaskCount(question: any, responseType = 'STRUCTURED', taskPattern = 'MULTI_TASK') {
    if (String(taskPattern).toUpperCase() === 'SINGLE_TASK') return 1;
    if (String(responseType).toUpperCase() === 'ESSAY') return Number(question.marks || 0) >= 8 ? 2 : 1;
    return Number(question.marks || 0) >= 10 ? 2 : 1;
  }

  private isMultipleChoiceType(responseType: any) {
    const value = String(responseType || '').toUpperCase();
    return value === 'MULTIPLE_CHOICE' || value === 'OBJECTIVE';
  }

  private questionMatchesResponse(question: any, responseType: string) {
    const value = String(responseType || 'STRUCTURED').toUpperCase();
    const type = String(question?.type || '').toUpperCase();
    if (this.isMultipleChoiceType(value)) return type === 'MULTIPLE_CHOICE';
    if (value === 'ESSAY') return type === 'ESSAY';
    if (value === 'PRACTICAL' || value === 'DRAWING') return type === 'PRACTICAL';
    return type === 'STRUCTURED' || type === 'ESSAY';
  }

  private multipleChoiceReady(question: any) {
    const options = Array.isArray(question?.options) ? question.options.map((option: any) => String(option || '').trim()).filter(Boolean) : [];
    if (options.length !== 4 || new Set(options.map(option => option.toLowerCase())).size !== 4) return false;
    const correctAnswer = String(question?.correctAnswer || '').trim();
    if (!correctAnswer || !options.some(option => option.toLowerCase() === correctAnswer.toLowerCase())) return false;
    if (Array.isArray(question.tasks) && question.tasks.length) return false;
    const keys = Array.isArray(question.markingKey) ? question.markingKey : [];
    if (keys.length !== 1) return false;
    const key = keys[0];
    if (String(key.answer || '').trim().toLowerCase() !== correctAnswer.toLowerCase()) return false;
    const keyMarks = (key.markAllocation || []).reduce((sum: number, mark: any) => sum + Number(mark.marks || 0), 0);
    return keyMarks === Number(question.marks || 0) && Number(question.marks || 0) > 0;
  }

  private answerDepthInsufficient(answer: any, marks: any) {
    const total = Number(marks || 0);
    if (total < 3) return false;
    const words = this.normalise(String(answer || '').replace(/^expected answer:\s*/i, '')).split(/\s+/).filter(Boolean).length;
    const minimum = Math.min(60, total * 3 + 2);
    return words < minimum;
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
    if (this.hasGenericAnswerLanguage(content)) return false;
    if (/^(state|describe|explain|define|identify|name|list|outline|discuss|analyse|analyze|compare|calculate|draw|label|give|show|use|apply)\b/.test(content) && content.split(/\s+/).length <= 8) return false;
    return true;
  }

  private hasGenericAnswerLanguage(answer: any) {
    const value = this.normalise(answer).replace(/^expected answer:\s*/, '').replace(/[.!?;:,]+$/, '');
    if (!value) return true;
    const patterns = [
      /apply the key ideas? of\b/,
      /knowledge and processes through which\b/,
      /expected standard is to\b/,
      /demonstrate the expected competence\b/,
      /the learner should\b/,
      /important idea .* is that\b/,
      /precise meaning .* is the understanding\b/,
      /this is the expected understanding of\b/,
      /understanding and skill required to\b/,
      /key idea of .* is that\b/,
      /\bpropagate different plants using\b/,
      /\b(?:using|with|from|of|to|for|and|or|the|a|an)$/,
    ];
    return patterns.some(pattern => pattern.test(value));
  }

  private answerRepeatsPrompt(prompt: any, answer: any) {
    const stopWords = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'to', 'and', 'or', 'is', 'are', 'be', 'state', 'give', 'name', 'list', 'describe', 'explain', 'define', 'identify', 'outline', 'two', 'three', 'four', 'five', 'one', 'following', 'your', 'answer']);
    const tokenise = (value: any) => Array.from(new Set(this.normalise(value).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(token => token.length > 2 && !stopWords.has(token))));
    const promptTokens = new Set(tokenise(prompt));
    const answerTokens = tokenise(answer);
    if (!answerTokens.length) return true;
    const shared = answerTokens.filter(token => promptTokens.has(token)).length;
    return answerTokens.length <= 10 && shared / answerTokens.length >= 0.75;
  }

  private hasMalformedLabel(label: any) {
    const value = this.normalise(label);
    if (!value) return false;
    if (/\b(?:and|in|of|the|a|an)$/.test(value)) return true;
    if (/^(principles of cellular|maintenance of)$/.test(value)) return true;
    if (/^(.+?)\s+in\s+\1$/.test(value)) return true;
    const tokens = this.labelTokens(value);
    return tokens.length >= 4 && tokens.slice(0, Math.floor(tokens.length / 2)).join(' ') === tokens.slice(Math.floor(tokens.length / 2)).join(' ');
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
    const questionConfig = new Map<any, { responseType: string; taskPattern: string }>();
    const questions = artifact.sections.flatMap((section: any, index: number) => {
      const expected = blueprint.sections[index];
      const responseType = String(expected.responseType || section.responseType || 'STRUCTURED').toUpperCase();
      const taskPattern = String(expected.taskPattern || section.taskPattern || 'MULTI_TASK').toUpperCase();
      if (!Array.isArray(section.questions) || section.questions.length !== expected.itemCount) throw new BadRequestException(`Section ${expected.code} has an invalid item count`);
      const configuredMarksMatch = expected.questionMarks?.length
        ? section.questions.every((question: any, itemIndex: number) => Number(question.marks || 0) === Number(expected.questionMarks[itemIndex]))
        : expected.answerRule === 'ONE'
          ? section.questions.every((question: any) => Number(question.marks || 0) === expected.totalMarks)
          : true;
      if (!configuredMarksMatch || candidateSectionMarks(expected, section.questions) !== expected.totalMarks) throw new BadRequestException(`Section ${expected.code} marks do not match its blueprint`);
      for (const question of section.questions) {
        if (!this.questionMatchesResponse(question, responseType)) throw new BadRequestException(`Section ${expected.code} did not generate the configured ${responseType.replace('_', ' ').toLowerCase()} item format`);
        if (this.isMultipleChoiceType(responseType) && !this.multipleChoiceReady(question)) throw new BadRequestException(`Section ${expected.code} contains an incomplete multiple-choice item`);
        questionConfig.set(question, { responseType, taskPattern });
      }
      return section.questions;
    });
    const writtenQuestions = questions.filter((question: any) => !this.isMultipleChoiceType(questionConfig.get(question)?.responseType));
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
    const firstTaskPrompts = writtenQuestions.map((question: any) => this.normalise(question.tasks?.[0]?.prompt));
    if (writtenQuestions.length > 1 && new Set(firstTaskPrompts).size < Math.min(writtenQuestions.length, 3)) {
      throw new BadRequestException('Generated paper repeats the same assessment demand across questions');
    }
    const stems = new Set<string>();
    for (const question of questions) {
      const config = questionConfig.get(question) || { responseType: 'STRUCTURED', taskPattern: 'MULTI_TASK' };
      if (!question.stem || !question.markingKey?.length) throw new BadRequestException('Every generated question requires candidate content and a marking key');
      const normalizedStem = this.normalise(question.stem);
      if (stems.has(normalizedStem)) throw new BadRequestException(`Duplicate question text detected for question ${question.number}`);
      stems.add(normalizedStem);
      if (this.isMultipleChoiceType(config.responseType)) {
        if (!this.multipleChoiceReady(question)) throw new BadRequestException(`Multiple-choice question ${question.number} is missing four distinct options or a matching correct answer`);
        if (this.hasMalformedLabel(question.topic) || this.hasMalformedLabel(question.subtopic)) throw new BadRequestException(`Question ${question.number} has a malformed or truncated topic label`);
        question.markingKey = question.markingKey.map((key: any) => ({ ...key, diagramSvg: key.diagram ? renderDiagramSvg(key.diagram) : key.diagramSvg }));
        continue;
      }
      if (!question.tasks?.length) throw new BadRequestException(`Question ${question.number} requires independently assessable tasks`);
      const tasks = question.tasks;
      if (tasks.length < this.minimumTaskCount(question, config.responseType, config.taskPattern)) throw new BadRequestException(`Question ${question.number} does not match the configured ${config.taskPattern === 'SINGLE_TASK' ? 'single-task' : 'multi-task'} pattern and mark tariff`);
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
      if (this.hasMalformedLabel(question.topic) || this.hasMalformedLabel(question.subtopic)) throw new BadRequestException(`Question ${question.number} has a malformed or truncated topic label`);
      const answerProblem = question.markingKey.some((key: any) => {
        const task = tasks.find((candidate: any) => this.normalise(candidate.label) === this.normalise(key.task));
        return task && (this.hasGenericAnswerLanguage(key.answer) || this.answerRepeatsPrompt(task.prompt, key.answer) || this.answerDepthInsufficient(key.answer, task.marks));
      });
      if (answerProblem) throw new BadRequestException(`Question ${question.number} contains a generic, prompt-restating or under-developed marking-key answer for its mark tariff`);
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
      sections: artifact.sections.map((section: any, index: number) => {
        const config = blueprint.sections[index];
        const responseType = String(config.responseType || section.responseType || 'STRUCTURED').toUpperCase();
        return {
          ...section,
          answerRule: config.answerRule,
          responseType,
          taskPattern: String(config.taskPattern || section.taskPattern || 'MULTI_TASK').toUpperCase(),
          markingMethod: String(config.markingMethod || section.markingMethod || (this.isMultipleChoiceType(responseType) ? 'OBJECTIVE_KEY' : 'ANALYTIC')).toUpperCase(),
          candidateAnswerSpace: String(config.candidateAnswerSpace || section.candidateAnswerSpace || (this.isMultipleChoiceType(responseType) ? 'NONE' : 'LINED')).toUpperCase(),
          totalMarks: Number(config.totalMarks || section.totalMarks || 0),
          itemCount: Number(config.itemCount || section.itemCount || 0),
          requiredCount: config.requiredCount,
          questionMarks: config.questionMarks,
          taskCounts: config.taskCounts,
          instructions: config.instructions || this.sectionInstructions(config.answerRule, responseType),
          questions: section.questions.map((question: any) => ({
            ...question,
            difficulty: question.difficulty || 'MEDIUM',
            bloomLevel: question.bloomLevel || 'APPLY',
            topic: question.topic || 'General syllabus content',
            competency: question.competency || 'Apply the assessed competency',
          })),
        };
      }),
      markingKey: questions.flatMap((question: any) => question.markingKey.map((key: any) => ({ questionNumber: question.number, ...key }))),
      metadata: { ...artifact.metadata, generatedBy: 'AI-EXAMINOR', aiEnriched: Boolean(this.openai), blueprint },
    };
  }

  private sectionInstructions(answerRule: AiExaminorSectionRequest['answerRule'], responseType = 'STRUCTURED') {
    const base = answerRule === 'ONE'
      ? 'Answer one item in this section.'
      : answerRule === 'ANY'
        ? 'Answer the required number of items indicated by the examination instructions.'
        : 'Answer all items in this section.';
    if (this.isMultipleChoiceType(responseType)) return `${base} Each item has four options; write the letter of the correct option.`;
    if (responseType === 'ESSAY') return `${base} Write in continuous prose and support your points with relevant evidence or examples.`;
    if (responseType === 'PRACTICAL' || responseType === 'DRAWING') return `${base} Show all diagrams, labels, readings or working clearly.`;
    return base;
  }

  private normalise(value: any) {
    return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }
}
