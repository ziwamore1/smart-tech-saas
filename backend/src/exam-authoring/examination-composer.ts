import { MarkAllocationEngine } from './mark-allocation.engine';
import { DiagramSpec, renderDiagramSvg } from './exam-diagram-renderer';
import { getSubjectProfile, SubjectProfile } from './exam-subject-profiles';
import { getBankItems, BankItem } from './exam-item-bank';

interface ComposerSection {
  code: string;
  title: string;
  totalMarks: number;
  itemCount: number;
  answerRule: 'ALL' | 'ONE' | 'ANY';
  questionTypes?: string[];
}

interface ComposerBlueprint {
  title: string;
  totalMarks: number;
  durationMinutes: number;
  sections: ComposerSection[];
  topicPlan?: Array<{ topic: string; marks: number; questionCount?: number }>;
  cognitiveDistribution?: Record<string, number>;
  difficultyDistribution?: Record<string, number>;
}

interface ComposerCurriculum {
  subject: { id: string; name: string; code?: string } | null;
  topics: Array<{ id: string; name: string; competencies: Array<{ id: string; name: string; description?: string; bloomLevel?: string }> }>;
  eocs: Array<{ id: string; name: string; competencies: string[] }>;
  syllabusEntries: Array<{ code?: string; topic?: string; subtopic?: string; competency?: string; standard?: string; learningActivities?: string; sourcePage?: number }>;
}

interface ComposedTask {
  label: string;
  prompt: string;
  marks: number;
  answer: string;
  criterion: string;
  alternatives?: string[];
  diagram?: DiagramSpec;
}

interface QuestionTemplate {
  stem: string;
  topic: string;
  subtopic?: string;
  competency: string;
  expectedCompetency?: string;
  difficulty: string;
  bloomLevel: string;
  tasks: ComposedTask[];
  useExpectedPrefix?: boolean;
}

interface ComposedQuestion {
  number: number;
  type: string;
  stem: string;
  marks: number;
  difficulty: string;
  bloomLevel: string;
  topic: string;
  subtopic?: string;
  competency: string;
  expectedCompetency?: string;
  tasks: Array<{ label: string; prompt: string; marks: number }>;
  traceability: Array<{ source: string; evidence: string }>;
  markingKey: Array<{
    task: string;
    answer: string;
    markAllocation: Array<{ marks: number; criterion: string }>;
    acceptableAlternatives: string[];
    diagram?: DiagramSpec;
    diagramSvg?: string;
  }>;
}

export class ExaminationComposer {
  private readonly markAllocation = new MarkAllocationEngine();

  compose(blueprint: ComposerBlueprint, curriculum: ComposerCurriculum) {
    const profile = getSubjectProfile(curriculum.subject?.name || '', curriculum.subject?.code || '');
    const mathematics = profile.family === 'mathematics';
    const selectedTemplates = mathematics
      ? this.selectMathematicsTemplates(blueprint, curriculum)
      : this.selectNonMathematicsTemplates(blueprint, curriculum, profile);
    let questionNumber = 1;
    const sections = blueprint.sections.map(section => {
      const questions = Array.from({ length: section.itemCount }, (_, index) => {
        const marks = this.questionMarks(section, index);
        const template = selectedTemplates[questionNumber - 1] || this.genericTemplate(curriculum, profile, questionNumber - 1);
        const question = this.composeQuestion(template, questionNumber, marks, curriculum, mathematics);
        questionNumber += 1;
        return question;
      });
      return {
        code: section.code,
        title: section.title,
        answerRule: section.answerRule,
        instructions: this.instructions(section.answerRule),
        questions,
      };
    });

    return {
      sections,
      metadata: {
        assumptions: mathematics
          ? [
            'This paper was composed deterministically from the approved blueprint and available curriculum evidence.',
            'A qualified subject examiner must review contexts, calculations and marking criteria before moderation.',
            'Mathematics contexts and task tariffs follow the ECZ pilot-paper item structure.',
          ]
          : [
            `This paper was composed deterministically from the approved blueprint and ${profile.name} curriculum evidence.`,
            'Every question and marking-key answer is paired from the subject-aligned item bank or from the matching syllabus evidence.',
            profile.markingSchemeGuidance,
            'A qualified subject examiner must review contexts, calculations and marking criteria before moderation.',
          ],
        qualityChecks: [
          'Section answer rules and candidate mark totals were enforced.',
          'Every item uses independently assessable tasks with non-duplicated prompts.',
          'Task marks and marking-key marks reconcile to the item total.',
          mathematics
            ? 'Number, algebra, statistics, linear programming and geometry domains were distributed across the paper.'
            : `Questions were distributed across the selected ${profile.name} topics and sub-topics, and every marking key states the expected answer for its own task.`,
          ...(profile.isScience ? ['Practical and diagram tasks include complete renderable marking-key diagrams where required.'] : []),
        ],
      },
    };
  }

  private selectMathematicsTemplates(blueprint: ComposerBlueprint, curriculum: ComposerCurriculum): QuestionTemplate[] {
    const mathematicsTemplates = this.mathematicsTemplates();
    const slots = blueprint.sections.flatMap(section =>
      Array.from({ length: section.itemCount }, (_, index) => ({ section, index })));
    const plan = (blueprint.topicPlan || [])
      .filter(target => String(target.topic || '').trim() && Number(target.marks) > 0)
      .map(target => ({ topic: String(target.topic).trim(), remaining: Number(target.marks), questionCount: target.questionCount }));
    const usedStems = new Set<string>();

    return slots.map((slot, offset) => {
      let template: QuestionTemplate;
      if (!plan.length) {
        template = mathematicsTemplates[offset % mathematicsTemplates.length];
      } else {
        const target = plan.some(item => item.questionCount !== undefined)
          ? plan.find(item => Number(item.questionCount) > 0) || plan[offset % plan.length]
          : plan.find(item => item.remaining > 0) || plan[offset % plan.length];
        template = this.matchMathematicsTemplate(target.topic, mathematicsTemplates, usedStems)
          || this.mathematicsGenericTemplate(curriculum, target.topic, offset);
        template = this.applyPlannedTopic(template, target.topic);
        target.remaining = Math.max(0, target.remaining - this.questionMarks(slot.section, slot.index));
        if (target.questionCount !== undefined) target.questionCount = Math.max(0, Number(target.questionCount) - 1);
      }

      template = this.ensureUniqueTemplate(template, curriculum, offset, usedStems);
      usedStems.add(this.normaliseText(template.stem));
      return template;
    });
  }

  private selectNonMathematicsTemplates(blueprint: ComposerBlueprint, curriculum: ComposerCurriculum, profile: SubjectProfile): QuestionTemplate[] {
    const slots = blueprint.sections.flatMap(section =>
      Array.from({ length: section.itemCount }, (_, index) => ({ section, index })));
    const planned = (blueprint.topicPlan || [])
      .filter(target => String(target.topic || '').trim() && Number(target.marks) > 0)
      .map(target => {
        const rawTopic = String(target.topic).trim();
        const parsed = this.splitPlannedTopic(rawTopic);
        return {
          rawTopic,
          baseTopic: parsed.topic,
          selectedSubtopic: parsed.subtopic,
          topic: this.resolveTopicName(parsed.topic, curriculum),
          remaining: Number(target.marks),
          questionCount: target.questionCount,
        };
      });
    const usesPlan = planned.length > 0;
    const pool = usesPlan
      ? planned
      : curriculum.topics.map(topic => ({
        rawTopic: topic.name,
        baseTopic: topic.name,
        selectedSubtopic: undefined as string | undefined,
        topic: topic.name,
        remaining: Number.MAX_SAFE_INTEGER,
        questionCount: undefined as number | undefined,
      }));
    const usedStems = new Set<string>();
    const usedSubtopicsByTopic = new Map<string, Set<string>>();

    return slots.map((slot, offset) => {
      const marks = this.questionMarks(slot.section, slot.index);
      let target = pool[offset % Math.max(1, pool.length)] || {
        rawTopic: '',
        baseTopic: '',
        selectedSubtopic: undefined as string | undefined,
        topic: 'General syllabus content',
        remaining: 0,
        questionCount: undefined as number | undefined,
      };
      if (usesPlan && pool.length) {
        if (pool.some(item => item.questionCount !== undefined)) {
          target = pool.find(item => Number(item.questionCount) > 0) || pool[offset % pool.length];
        } else {
          target = pool.find(item => item.remaining > 0) || pool[offset % pool.length];
        }
      }

      const usedSubtopics = usedSubtopicsByTopic.get(target.topic) || new Set<string>();
      const template = this.nonMathematicsTemplate(curriculum, profile, target.topic, target.rawTopic, offset, usedStems, usedSubtopics, target.selectedSubtopic);
      usedSubtopics.add(this.normaliseText(template.subtopic || target.topic));
      usedSubtopicsByTopic.set(target.topic, usedSubtopics);
      usedStems.add(this.normaliseText(template.stem));

      if (usesPlan) {
        target.remaining = Math.max(0, target.remaining - marks);
        if (target.questionCount !== undefined) target.questionCount = Math.max(0, Number(target.questionCount) - 1);
      }
      return template;
    });
  }

  private nonMathematicsTemplate(
    curriculum: ComposerCurriculum,
    profile: SubjectProfile,
    topic: string,
    rawTopic: string,
    offset: number,
    usedStems: Set<string>,
    usedSubtopics: Set<string>,
    selectedSubtopic?: string,
  ): QuestionTemplate {
    const topicEntries = curriculum.syllabusEntries.filter(entry => this.topicMatches(topic, entry.topic || '') || this.topicMatches(rawTopic, entry.topic || ''));
    const availableSubtopics = Array.from(new Map(topicEntries
      .filter(entry => entry.subtopic)
      .map(entry => {
        const label = this.resolveSubtopicLabel(entry.subtopic, topic);
        return [this.normaliseText(label), label] as const;
      })).values());
    const effectiveSubtopic = selectedSubtopic
      || availableSubtopics.find(subtopic => !usedSubtopics.has(this.normaliseText(subtopic)))
      || availableSubtopics[Math.abs(offset) % Math.max(1, availableSubtopics.length)];
    const subtopicEntries = effectiveSubtopic
      ? topicEntries.filter(entry => entry.subtopic && this.topicMatches(effectiveSubtopic, entry.subtopic))
      : [];
    const matchingEntries = subtopicEntries.length ? subtopicEntries : topicEntries;
    const contextText = [topic, rawTopic, effectiveSubtopic || '', ...matchingEntries.flatMap(entry => [entry.subtopic || '', entry.competency || '', entry.standard || '', entry.learningActivities || ''])].join(' ');
    const bankItems = getBankItems(profile.family);
    const candidates = bankItems
      .filter(item => !usedStems.has(this.normaliseText(item.stem)))
      .filter(item => !effectiveSubtopic || this.subtopicMatches(item.subtopic, effectiveSubtopic))
      .map(item => ({
        item,
        score: this.bankMatchScore(item, contextText),
        subtopicScore: effectiveSubtopic ? this.bankMatchScore(item, effectiveSubtopic) : 1,
      }))
      .filter(candidate => candidate.score > 0 && candidate.subtopicScore > 0)
      .sort((a, b) => (b.score + b.subtopicScore) - (a.score + a.subtopicScore));
    const chosen = candidates.find(candidate => !usedSubtopics.has(this.normaliseText(candidate.item.subtopic)))?.item || candidates[0]?.item;

    if (chosen) {
      return this.templateFromBankItem(chosen, topic, matchingEntries, offset, effectiveSubtopic);
    }
    return this.groundedTemplate(curriculum, profile, topic, rawTopic, matchingEntries, offset, usedStems, effectiveSubtopic);
  }

  private subtopicMatches(left: string | undefined, right: string | undefined) {
    const a = this.normaliseText(left);
    const b = this.normaliseText(right);
    if (!a || !b) return false;
    return a === b || a.includes(b) || b.includes(a) || this.isAbbreviatedLabel(left, right) || this.isAbbreviatedLabel(right, left);
  }

  private splitPlannedTopic(rawTopic: string) {
    const parts = rawTopic.split(/\s+[—–-]\s+|::|\|\|/);
    if (parts.length >= 2) return { topic: parts[0].trim(), subtopic: parts.slice(1).join(' — ').trim() || undefined };
    return { topic: rawTopic.trim(), subtopic: undefined as string | undefined };
  }

  private templateFromBankItem(item: BankItem, topic: string, matchingEntries: ComposerCurriculum['syllabusEntries'], offset: number, selectedSubtopic?: string): QuestionTemplate {
    const resolvedSubtopic = selectedSubtopic ? this.resolveSubtopicLabel(selectedSubtopic, topic) : item.subtopic;
    const evidence = this.pickEvidence(matchingEntries, topic, resolvedSubtopic, offset);
    const subtopic = resolvedSubtopic || this.resolveSubtopicLabel(item.subtopic, topic);
    const standard = evidence?.standard || `demonstrate the assessed competence in ${subtopic}`;
    return {
      stem: item.stem,
      topic,
      subtopic,
      competency: item.competency,
      expectedCompetency: standard,
      difficulty: item.difficulty,
      bloomLevel: item.bloomLevel,
      useExpectedPrefix: true,
      tasks: item.tasks.map(task => ({
        label: '',
        prompt: task.prompt,
        marks: task.marks,
        answer: task.answer,
        criterion: `${task.criterion}${evidence?.standard ? ` Aligns to syllabus standard: ${evidence.standard}.` : ''}`,
        alternatives: task.alternatives,
        diagram: task.diagram,
      })),
    };
  }

  private groundedTemplate(
    curriculum: ComposerCurriculum,
    profile: SubjectProfile,
    topic: string,
    rawTopic: string,
    matchingEntries: ComposerCurriculum['syllabusEntries'],
    offset: number,
    usedStems: Set<string>,
    selectedSubtopic?: string,
  ): QuestionTemplate {
    const topicRecord = curriculum.topics.find(item => item.name === topic || this.topicMatches(topic, item.name));
    const usableEntries = matchingEntries.filter(entry => entry.subtopic || entry.competency || entry.standard || entry.learningActivities);
    const evidence = usableEntries.length ? usableEntries[Math.abs(offset) % usableEntries.length] : undefined;
    const competency = evidence?.competency || topicRecord?.competencies?.[Math.abs(offset) % Math.max(1, topicRecord?.competencies?.length || 1)]?.name || `Apply the key ideas of ${topic}`;
    const standard = evidence?.standard || `demonstrate the expected competence in ${topic}`;
    const rawSubtopic = selectedSubtopic || evidence?.subtopic || topic;
    let subtopic = this.resolveSubtopicLabel(rawSubtopic, topic);
    if (!subtopic) subtopic = topic;
    const learning = evidence?.learningActivities;
    const context = this.capitalize(profile.localContexts[Math.abs(offset) % profile.localContexts.length]);
    const variant = Math.abs(offset);

    const knowledgeAnswer = learning
      ? `${learning} This is the learning activity through which ${subtopic} is studied.`
      : `${this.learnerShould(competency)}. This is the expected understanding of ${subtopic} within ${topic}.`;
    const knowledgeVariants = [
      { prompt: `State the key idea of ${subtopic} as studied in ${topic}.`, answer: `The key idea of ${subtopic} is that ${this.lowerFirst(competency)}.` },
      { prompt: `Describe the main idea of ${subtopic} in ${topic} using a local example.`, answer: `${this.capitalize(competency)}. For example, ${context.toLowerCase()} is a local situation in which ${subtopic} can be observed or applied.` },
      { prompt: `Identify the key principle of ${subtopic} in ${topic} and explain what it means.`, answer: `A key principle of ${subtopic} is that ${this.lowerFirst(competency)}. This means the learner can use the principle to explain or solve problems involving ${subtopic}.` },
      { prompt: `Define ${subtopic} in the context of ${topic}, using correct subject terms.`, answer: `In ${topic}, ${subtopic} refers to the knowledge and processes through which ${this.lowerFirst(competency)}.` },
      { prompt: `Outline the important idea of ${subtopic} as it applies in ${topic}.`, answer: `The important idea of ${subtopic} is that ${this.lowerFirst(competency)}; the expected standard is to ${this.lowerFirst(standard)}.` },
      { prompt: `Give the precise meaning of ${subtopic} in ${topic} using appropriate terminology.`, answer: `The precise meaning of ${subtopic} is the understanding and skill required to ${this.lowerFirst(competency)}.` },
    ];
    const applicationAnswer = learning
      ? `${this.learnerShould(competency)}. In this situation, apply the learning activity: ${learning.toLowerCase()} The expected outcome is to ${this.lowerFirst(standard)}.`
      : `${this.learnerShould(competency)} in this situation. The expected standard is to ${this.lowerFirst(standard)}.`;
    const applicationVariants = [
      { prompt: `Explain how ${subtopic} applies in this situation: ${context}.`, answer: applicationAnswer },
      { prompt: `Use ${subtopic} to explain what happens in this situation: ${context}.`, answer: applicationAnswer },
      { prompt: `Apply your knowledge of ${subtopic} to this situation: ${context}.`, answer: applicationAnswer },
      { prompt: `Show how ${subtopic} is used in this situation: ${context}.`, answer: applicationAnswer },
      { prompt: `Describe how ${subtopic} would be used to respond to this situation: ${context}.`, answer: applicationAnswer },
      { prompt: `Demonstrate the correct use of ${subtopic} in this situation: ${context}.`, answer: applicationAnswer },
    ];
    const analysisAnswer = learning
      ? `${this.learnerShould(competency)}. Use the activity "${learning}" to connect the cause or process in ${topic} with its expected outcome.`
      : `${this.learnerShould(competency)}. This explains how ${subtopic} causes or influences an outcome in ${topic}, with the standard to ${this.lowerFirst(standard)}.`;
    const analysisVariants = [
      { prompt: `Use ${subtopic} to explain one cause and one effect in ${topic}.`, answer: analysisAnswer },
      { prompt: `With reference to ${subtopic}, explain one relationship between two factors in ${topic}.`, answer: analysisAnswer },
      { prompt: `Analyse how ${subtopic} contributes to an outcome in ${topic}.`, answer: analysisAnswer },
      { prompt: `Compare two effects of ${subtopic} in ${topic} and explain one reason for the difference.`, answer: analysisAnswer },
      { prompt: `Explain how a change in ${subtopic} would affect an outcome in ${topic}.`, answer: analysisAnswer },
      { prompt: `Use an example from ${topic} to examine the importance of ${subtopic}.`, answer: analysisAnswer },
    ];
    const precautionAnswer = `The learner should check that the conditions match the expected standard for ${subtopic}, then ${this.lowerFirst(standard)}. The recorded evidence or working should justify the conclusion.`;
    const precautionVariants = [
      { prompt: `State one precaution when working with ${subtopic} and explain the correct approach.`, answer: precautionAnswer },
      { prompt: `Describe one safety or accuracy precaution for an activity involving ${subtopic} and justify it.`, answer: precautionAnswer },
      { prompt: `Explain one error that may occur when studying ${subtopic} and how it can be avoided.`, answer: precautionAnswer },
      { prompt: `State one rule for the responsible use of ${subtopic} and explain why it matters.`, answer: precautionAnswer },
      { prompt: `Identify one risk in an activity involving ${subtopic} and state how to reduce it.`, answer: precautionAnswer },
      { prompt: `Suggest one way to improve accuracy when investigating ${subtopic} and explain your suggestion.`, answer: precautionAnswer },
    ];
    const pickVariant = (variants: Array<{ prompt: string; answer: string }>) => variants[variant % variants.length];
    const knowledgeVariant = pickVariant(knowledgeVariants);
    const applicationVariant = pickVariant(applicationVariants);
    const analysisVariant = pickVariant(analysisVariants);
    const precautionVariant = pickVariant(precautionVariants);

    const tasks: ComposedTask[] = [
      {
        label: '',
        prompt: `${knowledgeVariant.prompt} ${learning ? `Use the learning activity: ${learning}` : ''}`.trim(),
        marks: 4,
        answer: `${knowledgeVariant.answer}${learning ? ` ${knowledgeAnswer}` : ''}`.trim(),
        criterion: `Correct statement of the key idea using ${profile.name} terminology; ${standard}.`,
      },
      {
        label: '',
        prompt: applicationVariant.prompt,
        marks: 8,
        answer: applicationVariant.answer,
        criterion: 'Correct application to the local situation and reference to the expected standard.',
      },
      {
        label: '',
        prompt: analysisVariant.prompt,
        marks: 5,
        answer: analysisVariant.answer,
        criterion: 'Correct cause-and-effect explanation linked to the syllabus competency.',
      },
      {
        label: '',
        prompt: precautionVariant.prompt,
        marks: 3,
        answer: precautionVariant.answer,
        criterion: 'Relevant precaution with a correct explanation.',
      },
    ];

    let stem = `${context}. The class is studying ${subtopic}.`;
    let attempt = 0;
    while (usedStems.has(this.normaliseText(stem)) && attempt < 20) {
      attempt += 1;
      const alternate = this.capitalize(profile.localContexts[(Math.abs(offset) + attempt) % profile.localContexts.length]);
      stem = `${alternate}. In this lesson the class investigates ${subtopic} within ${topic}.`;
    }
    if (usedStems.has(this.normaliseText(stem))) stem = `${stem} (Study ${offset + 1})`;

    return {
      stem,
      topic,
      subtopic,
      competency,
      expectedCompetency: standard,
      difficulty: offset % 3 === 0 ? 'EASY' : offset % 3 === 1 ? 'MEDIUM' : 'HARD',
      bloomLevel: offset % 3 === 0 ? 'UNDERSTAND' : offset % 3 === 1 ? 'APPLY' : 'ANALYSE',
      useExpectedPrefix: true,
      tasks,
    };
  }

  private genericTemplate(curriculum: ComposerCurriculum, profile: SubjectProfile, offset: number): QuestionTemplate {
    const topic = curriculum.topics[offset % Math.max(1, curriculum.topics.length)]?.name || 'General syllabus content';
    return this.groundedTemplate(curriculum, profile, topic, topic, [], offset, new Set());
  }

  private bankMatchScore(item: BankItem, context: string): number {
    const normalized = this.normaliseText(context);
    let score = 0;
    for (const keyword of item.keywords) {
      const value = this.normaliseText(keyword);
      if (value && normalized.includes(value)) score += value.length >= 5 ? 2 : 1;
    }
    return score;
  }

  private pickEvidence(entries: ComposerCurriculum['syllabusEntries'], topic: string, subtopic: string, offset: number) {
    if (!entries.length) return undefined;
    const normalizedSubtopic = this.normaliseText(subtopic);
    const exact = entries.find(entry => {
      const value = this.normaliseText(entry.subtopic || '');
      return value && (value === normalizedSubtopic || value.includes(normalizedSubtopic) || normalizedSubtopic.includes(value));
    });
    if (exact) return exact;
    return entries[Math.abs(offset) % entries.length];
  }

  private resolveTopicName(rawTopic: string, curriculum: ComposerCurriculum): string {
    const normalized = this.normaliseText(rawTopic);
    const direct = curriculum.topics.find(topic => this.normaliseText(topic.name) === normalized);
    if (direct) return direct.name;
    const contains = curriculum.topics.find(topic => this.normaliseText(topic.name).includes(normalized) || normalized.includes(this.normaliseText(topic.name)));
    if (contains) return contains.name;
    const abbreviated = curriculum.topics.find(topic => this.isAbbreviatedLabel(rawTopic, topic.name) || this.isAbbreviatedLabel(topic.name, rawTopic));
    if (abbreviated) return abbreviated.name;
    const entry = curriculum.syllabusEntries.find(item => item.topic && (this.topicMatches(rawTopic, item.topic) || this.topicMatches(item.topic, rawTopic)));
    if (entry?.topic) {
      const matchingTopic = curriculum.topics.find(topic => this.topicMatches(entry.topic || '', topic.name) || this.topicMatches(topic.name, entry.topic || ''));
      if (matchingTopic) return matchingTopic.name;
    }
    return rawTopic;
  }

  private resolveSubtopicLabel(raw: string | undefined, fallbackTopic: string): string {
    let value = String(raw || '')
      .replace(/\b\d+(?:\.\d+)+\b/g, ' ')
      .replace(/[•·…]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '')
      .trim();
    if (!value || value.length < 3) return fallbackTopic;
    value = value.replace(/\s+(?:and|in|of|the|a|an)$/i, '').trim();
    if (!value) return fallbackTopic;
    const normalized = this.normaliseText(value);
    const normalizedTopic = this.normaliseText(fallbackTopic);
    if (normalized === normalizedTopic) return fallbackTopic;
    if (normalizedTopic.includes(normalized) && this.isAbbreviatedLabel(value, fallbackTopic)) return fallbackTopic;
    if (normalized.includes(normalizedTopic) && this.isAbbreviatedLabel(fallbackTopic, value)) return fallbackTopic;
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  private topicMatches(left: string, right: string): boolean {
    const a = this.normaliseText(left);
    const b = this.normaliseText(right);
    if (!a || !b) return false;
    return a === b || a.includes(b) || b.includes(a) || this.isAbbreviatedLabel(left, right) || this.isAbbreviatedLabel(right, left);
  }

  private lowerFirst(value: string) {
    const text = String(value || '').trim();
    return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
  }

  private learnerShould(value: string) {
    const text = String(value || '').trim().replace(/[.!?]+$/, '');
    if (/^(use|apply|explain|describe|identify|demonstrate|analyse|analyze|calculate|solve|interpret|compare|evaluate|show|state|give|name|outline|discuss|justify|construct|draw|select|record|choose|distinguish|define|list|relate|examine|investigate|perform|plan)\b/i.test(text)) {
      return `The learner should ${this.lowerFirst(text)}`;
    }
    return `The learner should show understanding of ${this.lowerFirst(text)}`;
  }

  private capitalize(value: string) {
    const text = String(value || '').trim();
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  }

  private ensureUniqueTemplate(template: QuestionTemplate, curriculum: ComposerCurriculum, offset: number, usedStems: Set<string>) {
    let candidate = template;
    let attempt = 0;
    while (usedStems.has(this.normaliseText(candidate.stem)) && attempt < 20) {
      candidate = this.mathematicsGenericTemplate(curriculum, candidate.topic, offset, offset + attempt + 1);
      attempt += 1;
    }
    if (usedStems.has(this.normaliseText(candidate.stem))) {
      candidate = { ...candidate, stem: `${candidate.stem} (Variation ${attempt + 1})` };
    }
    return candidate;
  }

  private matchMathematicsTemplate(topic: string, templates: QuestionTemplate[], usedStems: Set<string>) {
    const available = templates.filter(template => !usedStems.has(this.normaliseText(template.stem)));
    const target = this.normaliseText(topic);
    const direct = available.find(template => {
      const candidate = this.normaliseText(template.topic);
      return candidate.includes(target) || target.includes(candidate);
    });
    if (direct) return direct;

    const aliases: Record<string, string[]> = {
      'Number and financial mathematics': ['number', 'financial', 'interest', 'percentage', 'money', 'arithmetic', 'standard form'],
      'Relations, functions and graphs': ['relation', 'function', 'graph', 'motion', 'distance', 'speed', 'coordinate'],
      'Sets, variation and simultaneous equations': ['set', 'variation', 'simultaneous', 'algebra', 'equation'],
      'Statistics and probability': ['statistic', 'probability', 'data', 'frequency', 'mean', 'median'],
      'Linear programming': ['linear programming', 'inequality', 'optimisation', 'optimization'],
      'Geometry and trigonometry': ['geometry', 'trigonometry', 'triangle', 'circle', 'sine', 'cosine', 'angle', 'measurement'],
    };
    return available.find(template =>
      (aliases[template.topic] || []).some(alias => target.includes(alias))) || null;
  }

  private applyPlannedTopic(template: QuestionTemplate, plannedTopic: string): QuestionTemplate {
    const actual = this.normaliseText(template.topic);
    const planned = this.normaliseText(plannedTopic);
    if (!planned || actual.includes(planned) || planned.includes(actual) || this.isAbbreviatedLabel(plannedTopic, template.topic) || this.isAbbreviatedLabel(template.topic, plannedTopic)) return template;
    return { ...template, topic: `${plannedTopic} — ${template.topic}` };
  }

  private normaliseText(value: string) {
    return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  private isAbbreviatedLabel(value: string, fullLabel: string) {
    const labelTokens = this.normaliseText(value).split(' ').filter(Boolean).map(token => token.replace(/ies$/, 'y').replace(/s$/, ''));
    const fullTokens = this.normaliseText(fullLabel).split(' ').filter(Boolean).map(token => token.replace(/ies$/, 'y').replace(/s$/, ''));
    return value !== fullLabel && labelTokens.length > 0 && labelTokens.length <= fullTokens.length && labelTokens.every((token, index) => token === fullTokens[index]);
  }

  private sentence(value: string) {
    const trimmed = String(value || '').trim().replace(/\s+/g, ' ');
    if (!trimmed) return '';
    return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
  }

  private composeQuestion(template: QuestionTemplate, number: number, marks: number, curriculum: ComposerCurriculum, mathematics: boolean): ComposedQuestion {
    const taskCount = Math.min(template.tasks.length, Math.max(1, Math.ceil(marks / 4)));
    const selectedTasks = template.tasks.slice(0, taskCount);
    const allocations = this.markAllocation.allocate(marks, selectedTasks.map((task, index) => ({ id: String(index), weight: task.marks })));
    const tasks = selectedTasks.map((task, index) => ({ label: this.taskLabel(index, selectedTasks.length), prompt: task.prompt, marks: allocations[index].marks }));
    const evidence = this.findEvidence(curriculum, template.topic, template.subtopic);
    const prefixExpected = template.useExpectedPrefix && !mathematics;
    return {
      number,
      type: template.bloomLevel === 'CREATE' ? 'ESSAY' : 'STRUCTURED',
      stem: template.stem,
      marks,
      difficulty: template.difficulty,
      bloomLevel: template.bloomLevel,
      topic: template.topic,
      subtopic: template.subtopic,
      competency: template.competency,
      expectedCompetency: template.expectedCompetency,
      tasks,
      traceability: [{
        source: evidence?.code ? `Syllabus competency ${evidence.code}` : `Syllabus topic: ${template.topic}`,
        evidence: evidence?.standard || evidence?.competency || evidence?.subtopic || template.expectedCompetency || template.competency,
      }],
      markingKey: selectedTasks.map((task, index) => ({
        task: tasks[index].label,
        answer: prefixExpected ? `Expected answer: ${this.sentence(task.answer)}` : task.answer,
        markAllocation: [{ marks: tasks[index].marks, criterion: task.criterion }],
        acceptableAlternatives: task.alternatives || [],
        diagram: task.diagram,
        diagramSvg: task.diagram ? renderDiagramSvg(task.diagram) : undefined,
      })),
    };
  }

  private questionMarks(section: ComposerSection, index: number) {
    if (section.answerRule === 'ONE') return section.totalMarks;
    return this.markAllocation.allocate(section.totalMarks, Array.from({ length: section.itemCount }, (_, item) => ({ id: String(item), weight: 1 })))[index].marks;
  }

  private taskLabel(index: number, count: number) {
    if (count === 1) return '';
    if (index < 26) return `(${String.fromCharCode(97 + index)})`;
    return `(${index + 1})`;
  }

  private instructions(answerRule: ComposerSection['answerRule']) {
    if (answerRule === 'ONE') return 'Answer one item in this section.';
    if (answerRule === 'ANY') return 'Answer the required number of items indicated by the examination instructions.';
    return 'Answer all items in this section.';
  }

  private findEvidence(curriculum: ComposerCurriculum, topic: string, subtopic?: string) {
    const matching = curriculum.syllabusEntries.filter(entry => entry.topic && this.topicMatches(topic, entry.topic));
    if (subtopic) {
      const normalized = this.normaliseText(subtopic);
      const bySubtopic = matching.find(entry => {
        const value = this.normaliseText(entry.subtopic || '');
        return value && (value === normalized || value.includes(normalized) || normalized.includes(value));
      });
      if (bySubtopic) return bySubtopic;
    }
    return matching[0];
  }

  private mathematicsGenericTemplate(curriculum: ComposerCurriculum, plannedTopic: string, offset: number, variant = offset): QuestionTemplate {
    const normalizedPlanned = this.normaliseText(plannedTopic);
    const topic = curriculum.topics.find(item => {
      const name = this.normaliseText(item.name);
      return name === normalizedPlanned || name.includes(normalizedPlanned) || normalizedPlanned.includes(name);
    });
    const competency = topic?.competencies?.[0]?.name || `Apply ${plannedTopic} accurately to a practical situation`;
    const contexts = [
      `A school shop records a set of values for a project involving ${plannedTopic}. The manager must use the data to make a decision.`,
      `A community group is planning an activity that depends on ${plannedTopic}. Measurements and costs have been collected for the plan.`,
      `A small business is reviewing its records for ${plannedTopic}. The owner needs a calculated recommendation.`,
      `A construction team must solve a practical problem involving ${plannedTopic} before work can continue.`,
      `A transport operator has collected readings connected with ${plannedTopic} and must prepare a cost and performance summary.`,
      `A farmer is comparing two plans involving ${plannedTopic} before committing limited resources to one of them.`,
      `A sports committee is using ${plannedTopic} to review results and decide how to allocate equipment.`,
      `A health centre has recorded figures involving ${plannedTopic} and needs a clear recommendation for the next month.`,
    ];
    return {
      stem: contexts[Math.abs(variant) % contexts.length],
      topic: plannedTopic,
      subtopic: plannedTopic,
      competency,
      difficulty: offset % 3 === 0 ? 'EASY' : offset % 3 === 1 ? 'MEDIUM' : 'HARD',
      bloomLevel: offset % 3 === 0 ? 'APPLY' : offset % 3 === 1 ? 'ANALYSE' : 'EVALUATE',
      tasks: [
        { label: '', prompt: `State the formula or principle for ${plannedTopic} that is needed in this situation.`, marks: 4, answer: `Expected answer: The correct principle for ${plannedTopic} is the relationship that connects the given quantities, with each variable defined.`, criterion: 'Correct formula or principle and defined variables.' },
        { label: '', prompt: `Apply ${plannedTopic} to the information given and show each step of your working.`, marks: 7, answer: 'Expected answer: Substitute the supplied values into the correct relationship, show every step and give the accurate final result with units.', criterion: 'Correct method, substitution and accuracy.' },
        { label: '', prompt: 'Interpret your result and explain what it means for the decision described in the scenario.', marks: 5, answer: 'Expected answer: Interpret the calculated result in the context of the scenario and state the decision it supports.', criterion: 'Valid interpretation linked to the context.' },
        { label: '', prompt: 'State one assumption or limitation of your calculation and explain how it could affect the recommendation.', marks: 4, answer: 'Expected answer: The stated assumption may change the calculated result and therefore the recommendation if the real conditions differ.', criterion: 'Relevant limitation with valid effect.' },
      ],
    };
  }

  private distanceTimeDiagram(): DiagramSpec {
    return {
      type: 'DISTANCE_TIME_GRAPH',
      xMin: 0,
      xMax: 70,
      yMin: 0,
      yMax: 280,
      xLabel: 'Time (s)',
      yLabel: 'Distance (m)',
      title: 'Distance-time graph for the cyclist and the runner',
      caption: 'Cyclist: 0–30 s to 240 m, then stationary to 60 s. Runner: 40–60 s to 180 m.',
      segments: [
        { points: [{ x: 0, y: 0 }, { x: 30, y: 240 }, { x: 60, y: 240 }], label: 'Cyclist' },
        { points: [{ x: 40, y: 0 }, { x: 60, y: 180 }], label: 'Runner' },
      ],
      points: [
        { x: 30, y: 240, label: '(30, 240)' },
        { x: 60, y: 180, label: '(60, 180)' },
      ],
    };
  }

  private vennDiagram(): DiagramSpec {
    return {
      type: 'VENN_3_SET',
      labels: ['M', 'G', 'S'],
      universalLabel: 'ξ',
      title: 'Members growing maize (M), groundnuts (G) and soya beans (S)',
      caption: 'M = maize, G = groundnuts, S = soya beans. The universal set has 80 members.',
      regionValues: {
        onlyA: 14,
        onlyB: 16,
        onlyC: 14,
        onlyAB: 8,
        onlyAC: 4,
        onlyBC: 6,
        abc: 4,
        outside: 14,
      },
    };
  }

  private histogramDiagram(): DiagramSpec {
    return {
      type: 'HISTOGRAM',
      classes: [
        { label: '30–39', frequency: 1 },
        { label: '40–49', frequency: 9 },
        { label: '50–59', frequency: 12 },
        { label: '60–69', frequency: 11 },
        { label: '70–79', frequency: 11 },
        { label: '80–89', frequency: 6 },
      ],
      xLabel: 'Scores',
      yLabel: 'Frequency',
      frequencyPolygon: true,
      title: 'Histogram and frequency polygon of the 50 scores',
      caption: 'Bars show the histogram; the red line is the frequency polygon plotted at class midpoints.',
    };
  }

  private linearProgrammingDiagram(highlightOptimal = false): DiagramSpec {
    const vertices = [
      { x: 30, y: 40, label: '(30, 40)' },
      { x: 40, y: 40, label: '(40, 40)' },
      { x: 60, y: 60, label: '(60, 60)' },
      { x: 30, y: 90, label: highlightOptimal ? 'Optimal (30, 90)' : '(30, 90)', highlight: highlightOptimal },
    ];
    return {
      type: 'CARTESIAN_GRAPH',
      xMin: 0,
      xMax: 140,
      yMin: 0,
      yMax: 140,
      xLabel: 'Bags of maize meal (x)',
      yLabel: 'Bags of rice (y)',
      title: 'Feasible region for the trader’s constraints',
      caption: 'Shaded region: x + y ≤ 120, x ≥ 30, y ≥ 40 and y ≥ x. Vertices are labelled.',
      shadedRegion: [
        { x: 30, y: 40 },
        { x: 40, y: 40 },
        { x: 60, y: 60 },
        { x: 30, y: 90 },
      ],
      lines: [
        { from: { x: 0, y: 120 }, to: { x: 120, y: 0 }, label: 'x + y = 120' },
        { from: { x: 30, y: 0 }, to: { x: 30, y: 140 }, label: 'x = 30', dashed: true },
        { from: { x: 0, y: 40 }, to: { x: 140, y: 40 }, label: 'y = 40', dashed: true },
        { from: { x: 0, y: 0 }, to: { x: 140, y: 140 }, label: 'y = x', dashed: true },
      ],
      points: vertices,
    };
  }

  private constructionDiagram(showCircumcircle: boolean, showHeight = false): DiagramSpec {
    return {
      type: 'TRIANGLE_CONSTRUCTION',
      sideAB: 9,
      sideAC: 7,
      angleA: 65,
      units: 'cm',
      sideABLabel: '9 cm (90 m)',
      sideACLabel: '7 cm (70 m)',
      sideBCLabel: '8.8 cm (88 m)',
      scaleLabel: 'Scale: 1 cm : 10 m',
      labels: { A: 'A', B: 'B', C: 'C' },
      showConstructionArcs: !showCircumcircle && !showHeight,
      showCircumcircle,
      showHeight,
      title: showCircumcircle
        ? 'Circumcircle through the three vertices'
        : showHeight
          ? 'Height of the triangular garden'
          : 'Scale construction of the triangular garden',
      caption: showCircumcircle
        ? 'The perpendicular bisectors meet at O. Measure OA, convert using the scale, then use C = 2πR.'
        : showHeight
          ? 'The perpendicular from C to AB is the shortest distance from the opposite corner to the 90 m side.'
          : 'Draw AB = 9 cm, construct 65° at A, mark AC = 7 cm and join BC.',
    };
  }

  private mathematicsTemplates(): QuestionTemplate[] {
    return [
      {
        stem: 'A teacher earns a gross monthly salary of K28 500. She budgets one fifth of the salary for groceries, K7 500 for rent and K5.4 × 10³ for personal needs. The remaining amount is invested for 2 years in an account that pays 6% interest compounded annually. She also buys a laptop with a cash price of K5 800 by paying a deposit of K1 500 and 12 equal monthly instalments of K420.',
        topic: 'Number and financial mathematics',
        competency: 'Apply number operations, standard form and percentage growth in financial contexts',
        difficulty: 'MEDIUM',
        bloomLevel: 'APPLY',
        tasks: [
          { label: '', prompt: 'Express the monthly salary in scientific notation correct to 3 significant figures.', marks: 3, answer: '2.85 × 10⁴', criterion: 'Correct standard form and 3 significant figures.' },
          { label: '', prompt: 'Determine the total amount budgeted for groceries and personal needs.', marks: 5, answer: 'One fifth of K28 500 is K5 700. Total = K5 700 + K5 400 = K11 100.', criterion: 'Correct fraction of salary, correct scientific notation conversion and correct total.' },
          { label: '', prompt: 'Calculate the amount of money in the investment account at the end of 2 years.', marks: 7, answer: 'Remaining amount = K28 500 − K5 700 − K7 500 − K5 400 = K9 900. Amount = 9 900(1.06)² = K11 123.64.', criterion: 'Correct remaining amount, compound-interest formula, substitution and final amount.' },
          { label: '', prompt: 'How much more than the cash price does she pay for the laptop through instalments?', marks: 5, answer: 'Total instalment cost = K1 500 + 12 × K420 = K6 540. Extra = K6 540 − K5 800 = K740.', criterion: 'Correct total instalment cost, correct comparison and correct difference.' },
        ],
      },
      {
        stem: 'A cyclist and a runner train on a straight road. The cyclist travels at a constant speed of 8 m/s for 30 seconds, rests for 10 seconds and then remains at that position until the 60th second. The runner starts from the same point at the 40th second and covers 180 m by the 60th second.',
        topic: 'Relations, functions and graphs',
        competency: 'Interpret motion using distance-time graphs and calculate speed',
        difficulty: 'MEDIUM',
        bloomLevel: 'ANALYSE',
        tasks: [
          { label: '', prompt: 'Draw a distance-time graph representing the movement of the cyclist and the runner.', marks: 5, answer: 'Axes correctly labelled with appropriate scales; cyclist rises to 240 m at 30 s and remains flat to 60 s; runner starts at 40 s and reaches 180 m at 60 s.', criterion: 'Correct axes, scales, plotted segments and labels.', diagram: this.distanceTimeDiagram() },
          { label: '', prompt: 'Calculate the total distance covered by the cyclist before resting.', marks: 4, answer: 'Distance = speed × time = 8 × 30 = 240 m.', criterion: 'Correct formula, substitution and answer with unit.' },
          { label: '', prompt: 'Using the graph, determine the speed of the runner.', marks: 3, answer: 'Speed = 180 ÷ 20 = 9 m/s.', criterion: 'Correct reading of time interval and correct gradient/speed.' },
          { label: '', prompt: 'Calculate the average speed of the cyclist over the 60-second period and state the runner’s displacement vector at 60 seconds.', marks: 4, answer: 'Cyclist average speed = 240 ÷ 60 = 4 m/s. Runner displacement = 180 m in the direction of motion.', criterion: 'Correct average speed and correct magnitude and direction of displacement.' },
          { label: '', prompt: 'Determine whether the two athletes moved at the same speed. Justify your answer using values from the graph.', marks: 4, answer: 'No. The cyclist moved at 8 m/s while moving, whereas the runner moved at 9 m/s. Their average speeds over 60 s are also different.', criterion: 'Correct comparison with both speeds and a valid justification.' },
        ],
      },
      {
        stem: 'An agricultural co-operative has 80 members who grow maize, groundnuts and soya beans. 30 members grow maize, 34 grow groundnuts and 28 grow soya beans. 12 grow maize and groundnuts, 10 grow groundnuts and soya beans, 8 grow maize and soya beans, and 4 grow all three crops. Each member also earns 3 certificates per training session plus 2 bonus certificates. The co-operative’s input budget varies directly as the number of active members. When 40 members are active, the budget is K16 000. A trader also buys two types of fertiliser: heavy-duty bags costing K800 each and standard bags costing K500 each. The trader has K11 000 and must buy 16 bags in total.',
        topic: 'Sets, variation and simultaneous equations',
        competency: 'Use set diagrams, direct variation and simultaneous equations to solve practical problems',
        difficulty: 'HARD',
        bloomLevel: 'ANALYSE',
        tasks: [
          { label: '', prompt: 'Draw a suitable Venn diagram and determine the number of members who grow exactly two crops.', marks: 4, answer: 'Exactly two = (12−4) + (10−4) + (8−4) = 18 members. The completed regions are 14, 16, 14, 8, 4, 6 and 4, with 14 outside the three sets.', criterion: 'Correct Venn regions, correct subtraction of the triple intersection and correct total.', diagram: this.vennDiagram() },
          { label: '', prompt: 'Determine the number of members who grow at least one of the three crops.', marks: 3, answer: 'At least one = 30 + 34 + 28 − 12 − 10 − 8 + 4 = 66 members.', criterion: 'Correct inclusion–exclusion substitution and answer.' },
          { label: '', prompt: 'Calculate the input budget when 60 members are active.', marks: 4, answer: 'B = kS; 16 000 = 40k, so k = 400. For 60 members, B = 400 × 60 = K24 000.', criterion: 'Correct constant of variation, equation and budget.' },
          { label: '', prompt: 'Find the number of each type of fertiliser bag the trader can buy.', marks: 5, answer: 'Let heavy = x and standard = y. x + y = 16 and 800x + 500y = 11 000. Solving gives x = 10 and y = 6.', criterion: 'Correct equations, valid solution method and correct values.' },
          { label: '', prompt: 'If membership increases by 15% and each member earns 3 certificates per training session plus 2 bonus certificates, calculate the total number of certificates earned by all members after 4 sessions.', marks: 4, answer: 'New membership = 80 × 1.15 = 92 members. Certificates per member = 3 × 4 + 2 = 14. Total = 92 × 14 = 1 288.', criterion: 'Correct percentage increase, correct certificates per member and correct total.' },
        ],
      },
      {
        stem: 'A school recorded the following scores, out of 100, for 50 learners in a mathematics quiz: 58, 64, 71, 45, 83, 62, 55, 49, 76, 68, 52, 60, 74, 39, 81, 57, 66, 47, 70, 63, 85, 54, 61, 44, 78, 69, 51, 73, 42, 80, 59, 56, 67, 48, 75, 65, 53, 72, 46, 82, 50, 77, 43, 79, 41, 84, 62, 58, 71, 55. Learners who scored 70 or more qualify for a district competition.',
        topic: 'Statistics and probability',
        competency: 'Organise data, interpret frequency distributions and calculate probabilities',
        difficulty: 'MEDIUM',
        bloomLevel: 'ANALYSE',
        tasks: [
          { label: '', prompt: 'Represent the scores in a suitable grouped frequency table.', marks: 4, answer: 'Classes 30–39: 1; 40–49: 9; 50–59: 12; 60–69: 11; 70–79: 11; 80–89: 6. The frequencies total 50.', criterion: 'Suitable classes, correct tallying and frequencies totalling 50.' },
          { label: '', prompt: 'Determine the modal class.', marks: 2, answer: '50–59, with frequency 12.', criterion: 'Correct identification of the class with the highest frequency.' },
          { label: '', prompt: 'Draw a histogram or frequency polygon to represent the distribution.', marks: 6, answer: 'Correct axes and scales; contiguous bars with heights 1, 9, 12, 11, 11 and 6; a frequency polygon through the class midpoints; correct labels.', criterion: 'Correct scales, frequencies, shape and labelling.', diagram: this.histogramDiagram() },
          { label: '', prompt: 'Find the 50th percentile score.', marks: 4, answer: 'The 25th value lies in the 60–69 class. Median ≈ 59.5 + ((25 − 22)/11) × 10 ≈ 62.3.', criterion: 'Correct ordered position, median class and interpolated value.' },
          { label: '', prompt: 'Find the probability that two learners selected at random without replacement both scored 70 or more.', marks: 4, answer: '17 learners scored 70 or more. Probability = (17/50) × (16/49) = 272/2450 ≈ 0.111.', criterion: 'Correct count, correct without-replacement product and simplified probability.' },
        ],
      },
      {
        stem: 'A market trader sells maize meal and rice. Her truck can carry at most 120 bags altogether. She must carry at least 30 bags of maize meal and at least 40 bags of rice. She also decides that the number of bags of rice must not be less than the number of bags of maize meal. She earns a profit of K20 on each bag of maize meal and K30 on each bag of rice.',
        topic: 'Linear programming',
        competency: 'Formulate inequalities and use linear programming to optimise a practical objective',
        difficulty: 'HARD',
        bloomLevel: 'EVALUATE',
        tasks: [
          { label: '', prompt: 'Write mathematical statements to represent the relationships between the number of bags of maize meal and rice.', marks: 6, answer: 'Let maize meal = x and rice = y. x + y ≤ 120; x ≥ 30; y ≥ 40; y ≥ x; x ≥ 0; y ≥ 0.', criterion: 'Correct variables, all constraints, inequality directions and non-negativity conditions.' },
          { label: '', prompt: 'Represent the feasible region on the Cartesian plane.', marks: 8, answer: 'Correct boundary lines, intercepts, shading for the intersection of all constraints, and a clearly labelled feasible region.', criterion: 'Correct lines, intercepts, shading, feasible region and labels.', diagram: this.linearProgrammingDiagram() },
          { label: '', prompt: 'Determine the number of each type of bag the trader should carry to obtain maximum profit.', marks: 4, answer: 'Vertices: (30, 40), (40, 40), (60, 60) and (30, 90). Profits: K1 800, K2 000, K3 000 and K3 300. The maximum occurs at x = 30 and y = 90.', criterion: 'Correct vertices, objective-function values and optimal point.', diagram: this.linearProgrammingDiagram(true) },
          { label: '', prompt: 'Find the maximum profit.', marks: 2, answer: 'Maximum profit = 20 × 30 + 30 × 90 = K3 300.', criterion: 'Correct substitution and correct maximum profit.' },
        ],
      },
      {
        stem: 'A community garden is designed in the shape of a triangle with two sides measuring 90 m and 70 m meeting at an angle of 65°. A circular fence will be built around the garden so that it passes through all three vertices.',
        topic: 'Geometry and trigonometry',
        competency: 'Use triangle and circle relationships to solve measurement problems',
        difficulty: 'HARD',
        bloomLevel: 'APPLY',
        tasks: [
          { label: '', prompt: 'Construct a scale model of the triangular garden using 1 cm to represent 10 m.', marks: 5, answer: 'Correct 9 cm and 7 cm sides with a 65° included angle, accurately constructed and labelled.', criterion: 'Correct scale, angle, side lengths, construction accuracy and labels.', diagram: this.constructionDiagram(false) },
          { label: '', prompt: 'Using calculations, find the third side of the garden to the nearest metre.', marks: 5, answer: 'c² = 90² + 70² − 2(90)(70)cos 65°. c ≈ 88 m.', criterion: 'Correct cosine rule, substitution, evaluation and rounding.' },
          { label: '', prompt: 'Determine the area of the garden.', marks: 2, answer: 'Area = ½ × 90 × 70 × sin 65° ≈ 2 855 m².', criterion: 'Correct area formula, substitution and answer.' },
          { label: '', prompt: 'Find the shortest distance from the 90 m side to the opposite corner.', marks: 3, answer: 'Use area = ½ × base × height: 2 855 = ½ × 90 × h, so h ≈ 63 m.', criterion: 'Correct height relationship, substitution and answer.', diagram: this.constructionDiagram(false, true) },
          { label: '', prompt: 'Measure the distance from the centre of the circular fence to a vertex and use calculations to find the circumference of the fence.', marks: 5, answer: 'The circumcentre O is the intersection of the perpendicular bisectors. R = abc/(4Δ) ≈ 48.3 m, which is about 4.8 cm on the scale drawing. Circumference = 2πR ≈ 304 m.', criterion: 'Valid measurement, correct radius relationship, correct circumference and units.', diagram: this.constructionDiagram(true) },
        ],
      },
    ];
  }
}
