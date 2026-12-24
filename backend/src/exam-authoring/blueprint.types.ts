export type BlueprintAnswerRule = 'ALL' | 'ONE' | 'ANY';
export type BlueprintResponseType = 'STRUCTURED' | 'ESSAY' | 'OBJECTIVE' | 'MULTIPLE_CHOICE' | 'PRACTICAL' | 'DRAWING';
export type BlueprintTaskPattern = 'SINGLE_TASK' | 'MULTI_TASK';
export type BlueprintMarkingMethod = 'ANALYTIC' | 'HOLISTIC' | 'OBJECTIVE_KEY';

export interface BlueprintSectionInput {
  id?: string;
  code: string;
  title: string;
  instructions?: string;
  totalMarks: number;
  itemCount: number;
  answerRule: BlueprintAnswerRule;
  responseType?: BlueprintResponseType;
  taskPattern?: BlueprintTaskPattern;
  markingMethod?: BlueprintMarkingMethod;
  candidateAnswerSpace?: 'NONE' | 'LINED' | 'GRID' | 'DIAGRAM';
  questionTypes?: string[];
  requiredCount?: number;
  questionMarks?: number[];
  taskCounts?: number[];
}

export interface BlueprintSection extends Omit<BlueprintSectionInput, 'id' | 'responseType' | 'taskPattern' | 'markingMethod' | 'candidateAnswerSpace'> {
  id: string;
  responseType: BlueprintResponseType;
  taskPattern: BlueprintTaskPattern;
  markingMethod: BlueprintMarkingMethod;
  candidateAnswerSpace: 'NONE' | 'LINED' | 'GRID' | 'DIAGRAM';
}

export interface BlueprintStructure {
  totalMarks: number;
  durationMinutes: number;
  sections: BlueprintSection[];
  topicPlan?: Array<{ topic: string; marks: number; questionCount?: number }>;
  cognitiveDistribution?: Record<string, number>;
  difficultyDistribution?: Record<string, number>;
}

export type BlueprintStructureInput = Omit<BlueprintStructure, 'sections'> & { sections: BlueprintSectionInput[] };

export function normalizeBlueprintStructure(input: any): BlueprintStructure {
  const sections = Array.isArray(input?.sections) ? input.sections : [];
  const normalizedSections = sections.map((section: any, index: number): BlueprintSection => {
    const responseType: BlueprintResponseType = section.responseType || (section.questionTypes?.includes('ESSAY') ? 'ESSAY' : section.questionTypes?.includes('MULTIPLE_CHOICE') || section.questionTypes?.includes('OBJECTIVE') ? 'MULTIPLE_CHOICE' : section.questionTypes?.includes('PRACTICAL') ? 'PRACTICAL' : 'STRUCTURED');
    const objective = responseType === 'MULTIPLE_CHOICE' || responseType === 'OBJECTIVE';
    const practical = responseType === 'PRACTICAL' || responseType === 'DRAWING';
    const questionTypes = Array.isArray(section.questionTypes)
      ? section.questionTypes
      : [objective ? 'MULTIPLE_CHOICE' : responseType];
    const itemCount = Number(section.itemCount || 0);
    const answerRule: BlueprintAnswerRule = section.answerRule || 'ALL';
    const questionMarks = Array.isArray(section.questionMarks) && section.questionMarks.length === itemCount
      ? section.questionMarks.map((mark: any) => Math.max(1, Math.round(Number(mark || 0))))
      : undefined;
    const taskCounts = Array.isArray(section.taskCounts) && section.taskCounts.length === itemCount
      ? section.taskCounts.map((count: any) => Math.max(1, Math.round(Number(count || 0))))
      : undefined;
    const requiredCount = answerRule === 'ALL'
      ? itemCount
      : Math.max(1, Math.min(itemCount || 1, Math.round(Number(section.requiredCount || 1))));
    return {
      id: String(section.id || `${section.code || 'section'}-${index + 1}`).trim(),
      code: String(section.code || String.fromCharCode(65 + index)).trim(),
      title: String(section.title || `Section ${String.fromCharCode(65 + index)}`).trim(),
      instructions: section.instructions ? String(section.instructions) : undefined,
      totalMarks: Number(section.totalMarks || 0),
      itemCount,
      answerRule,
      responseType,
      taskPattern: section.taskPattern || (objective ? 'SINGLE_TASK' : 'MULTI_TASK'),
      markingMethod: section.markingMethod || (objective ? 'OBJECTIVE_KEY' : 'ANALYTIC'),
      candidateAnswerSpace: section.candidateAnswerSpace || (objective ? 'NONE' : practical ? 'DIAGRAM' : 'LINED'),
      questionTypes,
      requiredCount,
      questionMarks,
      taskCounts,
    };
  });

  return {
    totalMarks: Number(input?.totalMarks || 0),
    durationMinutes: Number(input?.durationMinutes || 0),
    sections: normalizedSections,
    topicPlan: input?.topicPlan,
    cognitiveDistribution: input?.cognitiveDistribution,
    difficultyDistribution: input?.difficultyDistribution,
  };
}

export function requiredQuestionCount(section: { answerRule?: BlueprintAnswerRule; itemCount?: number; requiredCount?: number }) {
  if (section.answerRule === 'ALL') return Math.max(0, Number(section.itemCount || 0));
  return Math.max(1, Math.min(Number(section.itemCount || 1), Math.round(Number(section.requiredCount || 1))));
}

export function candidateSectionMarks(section: { answerRule?: BlueprintAnswerRule; itemCount?: number; requiredCount?: number; totalMarks?: number; questionMarks?: number[] }, questions?: Array<{ marks?: number }>) {
  const marks = section.questionMarks?.length
    ? section.questionMarks.map(Number)
    : (questions || []).map(question => Number(question.marks || 0));
  if (!marks.length) return Number(section.totalMarks || 0);
  if (section.answerRule !== 'ALL' && section.questionMarks?.length && section.totalMarks) return Number(section.totalMarks);
  if (section.answerRule === 'ALL') return marks.reduce((sum, mark) => sum + mark, 0);
  return marks.sort((left, right) => right - left).slice(0, requiredQuestionCount(section)).reduce((sum, mark) => sum + mark, 0);
}
