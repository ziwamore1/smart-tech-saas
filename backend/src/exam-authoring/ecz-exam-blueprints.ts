import { BlueprintSectionInput, BlueprintStructure, normalizeBlueprintStructure } from './blueprint.types';

export interface EczBlueprintSection extends BlueprintSectionInput {
  requiredCount?: number;
  questionMarks?: number[];
  taskCounts?: number[];
}

export interface EczBlueprintPreset {
  id: string;
  name: string;
  aliases: string[];
  subjectCodes: string[];
  paperCode: string;
  chapter: number;
  sbaWeighting: { sba: number; final: number };
  durationMinutes: number;
  totalMarks: number;
  sections: EczBlueprintSection[];
  guidance: string[];
  sourceNotes?: string[];
  structure: BlueprintStructure;
}

const section = (value: Omit<EczBlueprintSection, 'id'>): EczBlueprintSection => ({
  ...value,
  id: `${value.code.toLowerCase()}-${value.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
});

const all = (code: string, title: string, totalMarks: number, itemCount: number, extra: Partial<EczBlueprintSection> = {}) => section({
  code, title, totalMarks, itemCount, answerRule: 'ALL', responseType: 'STRUCTURED', taskPattern: 'MULTI_TASK', markingMethod: 'ANALYTIC', candidateAnswerSpace: 'LINED', ...extra,
});

const one = (code: string, title: string, totalMarks: number, itemCount: number, extra: Partial<EczBlueprintSection> = {}) => section({
  code, title, totalMarks, itemCount, answerRule: 'ONE', requiredCount: 1, responseType: 'STRUCTURED', taskPattern: 'MULTI_TASK', markingMethod: 'ANALYTIC', candidateAnswerSpace: 'LINED', ...extra,
});

const any = (code: string, title: string, totalMarks: number, itemCount: number, requiredCount: number, extra: Partial<EczBlueprintSection> = {}) => section({
  code, title, totalMarks, itemCount, answerRule: 'ANY', requiredCount, responseType: 'STRUCTURED', taskPattern: 'MULTI_TASK', markingMethod: 'ANALYTIC', candidateAnswerSpace: 'LINED', ...extra,
});

const makePreset = (value: Omit<EczBlueprintPreset, 'structure'>): EczBlueprintPreset => ({
  ...value,
  structure: normalizeBlueprintStructure({
    totalMarks: value.totalMarks,
    durationMinutes: value.durationMinutes,
    sections: value.sections,
  }),
});

const presets: EczBlueprintPreset[] = [
  makePreset({
    id: 'english-language-1021', name: 'English Language', aliases: ['english language'], subjectCodes: ['1021', '1012'], paperCode: '1021/2', chapter: 1, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [
      all('A', 'Structure', 20, 1, { instructions: 'Answer all tasks in this section.', taskCounts: [4] }),
      all('B', 'Comprehension and Summary', 50, 2, { questionMarks: [30, 20], instructions: 'Answer both items.', taskCounts: [4, 3] }),
      one('C', 'Composition', 30, 2, { questionMarks: [30, 30], responseType: 'ESSAY', taskPattern: 'SINGLE_TASK', markingMethod: 'HOLISTIC', instructions: 'Answer one composition topic.' }),
    ],
    guidance: ['Use continuous and non-continuous comprehension stimuli.', 'Keep composition choices comparable in difficulty and mark tariff.'],
    sourceNotes: ['The chapter table prints paper code 1012/2 in one place while the TOC identifies English Language as 1021; both identifiers are retained for matching.'],
  }),
  makePreset({
    id: 'literature-english-1025', name: 'Literature in English', aliases: ['literature in english'], subjectCodes: ['1025'], paperCode: '1025/2', chapter: 2, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 165, totalMarks: 100,
    sections: [
      all('A', 'Literary Terminologies and Devices', 20, 1, { instructions: 'Answer the compulsory item.', taskCounts: [5] }),
      any('B', 'Poetry and Drama Extracts', 40, 4, 2, { questionMarks: [20, 20, 20, 20], instructions: 'Answer two items: one poetry item and one drama item.', taskCounts: [4, 4, 4, 4] }),
      any('C', 'Prose Essays', 40, 10, 2, { questionMarks: Array(10).fill(20), instructions: 'Answer two essays on two different prescribed texts; one text must be by a Zambian author.', taskCounts: Array(10).fill(4), responseType: 'ESSAY', markingMethod: 'HOLISTIC' }),
    ],
    guidance: ['Use the four prescribed poetry/drama extracts in Section B.', 'Do not allow both Section B responses to come from the same genre.'],
  }),
  makePreset({
    id: 'civic-education-3011', name: 'Civic Education', aliases: ['civic education'], subjectCodes: ['3011'], paperCode: '3011/2', chapter: 3, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [
      any('A', 'Civic Knowledge and Skills', 50, 4, 2, { questionMarks: [30, 30, 20, 20], instructions: 'Answer one item based on EoC 1 and one item based on EoC 2.', taskCounts: [2, 2, 2, 2] }),
      all('B', 'Civic Application', 50, 2, { questionMarks: [25, 25], instructions: 'Answer both items.', taskCounts: [4, 4] }),
    ],
    guidance: ['Preserve the EoC 1/EoC 2 choice groups in Section A; a flat answer-two rule is only a rendering approximation.'],
  }),
  makePreset({
    id: 'religious-education-3012', name: 'Religious Education', aliases: ['religious education', 'religious studies'], subjectCodes: ['3012'], paperCode: '3012/2', chapter: 4, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [
      one('A', 'Section A', 20, 2, { questionMarks: [20, 20] }), one('B', 'Section B', 20, 2, { questionMarks: [20, 20] }), one('C', 'Section C', 20, 2, { questionMarks: [20, 20] }), one('D', 'Section D', 20, 2, { questionMarks: [20, 20] }), one('E', 'Section E', 20, 2, { questionMarks: [20, 20] }),
    ],
    guidance: ['Each section assesses a separate element of construct and requires one of two scenario-based items.'],
  }),
  makePreset({
    id: 'history-3013', name: 'History', aliases: ['history'], subjectCodes: ['3013'], paperCode: '3013/2', chapter: 5, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [
      all('A', 'Source and Structured Items', 60, 3, { questionMarks: [20, 20, 20], instructions: 'Answer all items.', taskCounts: [4, 4, 4] }),
      any('B', 'Essay Items', 40, 4, 2, { questionMarks: [20, 20, 20, 20], instructions: 'Answer any two essays.', responseType: 'ESSAY', markingMethod: 'HOLISTIC', taskCounts: [3, 3, 3, 3] }),
    ],
    guidance: ['Source items must identify the evidence credited by each marking point.'],
  }),
  makePreset({
    id: 'geography-3014', name: 'Geography', aliases: ['geography'], subjectCodes: ['3014'], paperCode: '3014/2', chapter: 6, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 120, totalMarks: 100,
    sections: [one('A', 'Section A', 25, 2, { questionMarks: [25, 25] }), one('B', 'Section B', 25, 2, { questionMarks: [25, 25] }), one('C', 'Section C', 25, 2, { questionMarks: [25, 25] }), one('D', 'Section D', 25, 2, { questionMarks: [25, 25] })],
    guidance: ['Use local maps, fieldwork, data interpretation and named Zambian examples where the syllabus permits.'],
  }),
  makePreset({
    id: 'french-1120', name: 'French Language', aliases: ['french', 'french language'], subjectCodes: ['1120'], paperCode: '1120/2', chapter: 7, sbaWeighting: { sba: 40, final: 60 }, durationMinutes: 120, totalMarks: 60,
    sections: [
      all('A', 'Reading Comprehension', 30, 2, { questionMarks: [15, 15], instructions: 'Answer both comprehension items.', taskCounts: [4, 4] }),
      all('B', 'Language Structure and Translation', 10, 2, { questionMarks: [5, 5], instructions: 'Answer the language-structure and translation parts.', taskCounts: [5, 1] }),
      any('C', 'Writing', 20, 3, 2, { questionMarks: [10, 10, 10], instructions: 'Answer the compulsory unguided composition and one guided composition.', taskCounts: [1, 1, 1], responseType: 'ESSAY', taskPattern: 'SINGLE_TASK', markingMethod: 'HOLISTIC' }),
    ],
    guidance: ['Reading passages should include one continuous and one non-continuous text.', 'The first writing item is compulsory; the two guided options are alternatives.'],
  }),
  makePreset({
    id: 'chinese-1125', name: 'Chinese Language', aliases: ['chinese', 'chinese language'], subjectCodes: ['1125'], paperCode: '1125/2', chapter: 8, sbaWeighting: { sba: 40, final: 60 }, durationMinutes: 120, totalMarks: 60,
    sections: [
      all('A', 'Reading Comprehension', 40, 2, { questionMarks: [20, 20], instructions: 'Answer both comprehension items.', taskCounts: [4, 4] }),
      any('B', 'Writing', 20, 3, 2, { questionMarks: [10, 10, 10], instructions: 'Answer the compulsory guided composition and one unguided composition.', taskCounts: [1, 1, 1], responseType: 'ESSAY', taskPattern: 'SINGLE_TASK', markingMethod: 'HOLISTIC' }),
    ],
    guidance: ['Reading should use continuous and non-continuous Chinese texts.', 'The chapter gives no final-paper duration; 120 minutes is a planning default and must be confirmed before approval.'],
  }),
  makePreset({
    id: 'zambian-languages-1211', name: 'Zambian Languages', aliases: ['zambian languages', 'zambian language'], subjectCodes: ['1211', '1212', '1213', '1214', '1215', '1216', '1217'], paperCode: '1211-1217/2', chapter: 9, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [
      all('A', 'Language Structures', 30, 2, { questionMarks: [15, 15], taskCounts: [5, 5] }),
      all('B', 'Comprehension and Summary', 30, 1, { taskCounts: [2] }),
      all('C', 'Translation', 10, 1, { taskPattern: 'SINGLE_TASK' }),
      one('D', 'Composition', 30, 4, { questionMarks: [30, 30, 30, 30], responseType: 'ESSAY', taskPattern: 'SINGLE_TASK', markingMethod: 'HOLISTIC', instructions: 'Answer one composition task.' }),
    ],
    guidance: ['Use the appropriate language-specific paper code from 1211 through 1217.', 'Keep language, comprehension, summary, translation and composition as distinct assessment demands.'],
    sourceNotes: ['The detailed chapter text says four composition tasks carry 25 marks, while the final test design allocates 30 marks to Section D; this preset follows the 30-mark section total.'],
  }),
  makePreset({
    id: 'literature-zambian-1321', name: 'Literature in Zambian Languages', aliases: ['literature in zambian languages', 'zambian literature'], subjectCodes: ['1321', '1322', '1323', '1324', '1325', '1326', '1327'], paperCode: '1321-1327/2', chapter: 10, sbaWeighting: { sba: 40, final: 60 }, durationMinutes: 150, totalMarks: 100,
    sections: [
      all('A', 'Functional Literacy', 20, 1, { taskCounts: [5] }),
      all('B', 'Contextual Poetry', 20, 1, { taskCounts: [5] }),
      any('C', 'Contextual Novel', 40, 5, 2, { questionMarks: [20, 20, 20, 20, 20], instructions: 'Answer two items based on two different prescribed texts.', taskCounts: [5, 5, 5, 5, 5], responseType: 'ESSAY', markingMethod: 'HOLISTIC' }),
      all('D', 'Drama', 20, 1, { taskCounts: [5] }),
    ],
    guidance: ['Preserve the five prescribed-text choices in the novel section and require two different texts.'],
  }),
  makePreset({
    id: 'mathematics-i-2021', name: 'Mathematics I', aliases: ['mathematics i', 'maths i', 'mathematics 1'], subjectCodes: ['2021'], paperCode: '2021/2', chapter: 11, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [all('A', 'Compulsory Items', 40, 2, { questionMarks: [20, 20], taskCounts: [4, 4] }), any('B', 'Optional Items', 60, 4, 3, { questionMarks: [20, 20, 20, 20], taskCounts: [4, 4, 4, 4], instructions: 'Answer three items.' })],
    guidance: ['Distribute the six scenarios across all five elements of construct.', 'Show method, accuracy, reasoning and communication marks separately.'],
  }),
  makePreset({
    id: 'mathematics-ii-2025', name: 'Mathematics II', aliases: ['mathematics ii', 'maths ii', 'mathematics 2'], subjectCodes: ['2025'], paperCode: '2025/2', chapter: 12, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [all('A', 'Compulsory Items', 40, 2, { questionMarks: [20, 20], taskCounts: [4, 4] }), any('B', 'Optional Items', 60, 4, 3, { questionMarks: [20, 20, 20, 20], taskCounts: [4, 4, 4, 4], instructions: 'Answer three items.' })],
    guidance: ['Distribute the six scenarios across all five elements of construct.', 'Show method, accuracy, reasoning and communication marks separately.'],
  }),
  makePreset({
    id: 'agriculture-4018', name: 'Agricultural Science', aliases: ['agricultural science', 'agriculture'], subjectCodes: ['4018'], paperCode: '4018/2', chapter: 13, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 120, totalMarks: 60,
    sections: [all('A', 'Compulsory Scenario Items', 60, 5, { questionMarks: [15, 10, 10, 15, 10], taskCounts: [2, 2, 2, 2, 2] })],
    guidance: ['Include crop or animal production choice where the scenario requires it.', 'Use specific local farming practices, safety points and sustainability reasoning.'],
  }),
  makePreset({
    id: 'physics-4016', name: 'Physics', aliases: ['physics'], subjectCodes: ['4016'], paperCode: '4016/2', chapter: 14, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 80,
    sections: [all('A', 'Compulsory Theory Items', 80, 6, { questionMarks: [10, 14, 14, 14, 14, 14], taskCounts: [2, 3, 3, 3, 3, 3] })],
    guidance: ['Show formula, substitution, unit and accuracy marks in calculations.', 'Include complete labelled diagrams for rays, circuits and apparatus.'],
  }),
  makePreset({
    id: 'chemistry-4014', name: 'Chemistry', aliases: ['chemistry'], subjectCodes: ['4014'], paperCode: '4014/2', chapter: 15, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 80,
    sections: [all('A', 'Compulsory Theory Items', 80, 6, { questionMarks: [13, 13, 13, 14, 13, 14], taskCounts: [2, 2, 2, 2, 2, 2] })],
    guidance: ['Require balanced equations, observations, chemical terms and calculations where relevant.'],
  }),
  makePreset({
    id: 'biology-4012', name: 'Biology', aliases: ['biology'], subjectCodes: ['4012'], paperCode: '4012/2', chapter: 16, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 90, totalMarks: 70,
    sections: [all('A', 'Compulsory Scenario Items', 70, 4, { questionMarks: [10, 20, 20, 20], taskCounts: [2, 4, 4, 2] })],
    guidance: ['Use four compulsory scenarios across the first four elements of construct.', 'Biological drawings must be complete, labelled and markable; practical items must include observations and conclusions.'],
  }),
  makePreset({
    id: 'art-and-design-5012', name: 'Art and Design', aliases: ['art and design', 'art design'], subjectCodes: ['5012'], paperCode: '5012/2', chapter: 17, sbaWeighting: { sba: 50, final: 50 }, durationMinutes: 165, totalMarks: 100,
    sections: [
      all('A', 'Short Answer and Competence Practice', 40, 2, { questionMarks: [20, 20], responseType: 'DRAWING', taskCounts: [4, 1], instructions: 'Answer Part I and complete the competence-practice drawing in Part II.', candidateAnswerSpace: 'DIAGRAM' }),
      all('B', 'Picture Study', 20, 1, { taskCounts: [4] }),
      any('C', 'Essay Tasks', 40, 3, 2, { questionMarks: [20, 20, 20], instructions: 'Answer the compulsory first essay task and one additional task.', responseType: 'ESSAY', markingMethod: 'HOLISTIC', taskPattern: 'SINGLE_TASK' }),
    ],
    guidance: ['Provide appropriate drawing or painting media instructions and diagram space.', 'The source describes ten-mark essay tasks but the final structure allocates 100 marks; this preset follows the 100-mark total with 20 marks per answered essay task.'],
  }),
  makePreset({
    id: 'musical-arts-5014', name: 'Musical Arts', aliases: ['musical arts', 'music'], subjectCodes: ['5014'], paperCode: '5014/2', chapter: 18, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 90, totalMarks: 100,
    sections: [
      all('A', 'Composing, Analysing and Arranging', 80, 4, { questionMarks: [20, 20, 20, 20], taskCounts: [4, 4, 4, 4] }),
      any('B', 'Entrepreneurship and World Music', 20, 4, 2, { questionMarks: [10, 10, 10, 10], instructions: 'Answer the compulsory entrepreneurship item and one of the three alternate world-music items.', responseType: 'ESSAY', markingMethod: 'HOLISTIC', taskPattern: 'SINGLE_TASK' }),
    ],
    guidance: ['Cover pitch analysis, melody creation, arranging and musical application.', 'Section B contains one compulsory item plus three alternatives; the section-level ANY rule is accompanied by explicit instructions.'],
    sourceNotes: ['The chapter summary gives 1 hour 30 minutes while a detailed table shows 2 hours 30 minutes; this preset uses the summary duration and flags the conflict for examiner confirmation.'],
  }),
  makePreset({
    id: 'design-technology-8015', name: 'Design and Technology', aliases: ['design and technology', 'design technology'], subjectCodes: ['8015'], paperCode: '8015/2', chapter: 19, sbaWeighting: { sba: 50, final: 50 }, durationMinutes: 165, totalMarks: 100,
    sections: [
      all('A', 'Compulsory Structured Items', 35, 2, { questionMarks: [25, 10], taskCounts: [4, 2] }),
      all('B', 'System Technology and Design', 45, 2, { questionMarks: [25, 20], instructions: 'Answer the system-technology and design-process items.', taskCounts: [4, 4] }),
      one('C', 'Graphic Communication Option', 20, 2, { questionMarks: [20, 20], responseType: 'DRAWING', candidateAnswerSpace: 'DIAGRAM', taskPattern: 'SINGLE_TASK', instructions: 'Answer one graphic-communication option.' }),
    ],
    guidance: ['Include system technology, design process and graphic communication drawings with suitable instruments and answer space.'],
  }),
  makePreset({
    id: 'fashion-fabrics-6012', name: 'Fashion and Fabrics', aliases: ['fashion and fabrics', 'fashion fabrics'], subjectCodes: ['6012'], paperCode: '6012/2', chapter: 20, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 90,
    sections: [one('A', 'Sketch Items', 15, 2, { questionMarks: [15, 15], responseType: 'DRAWING', candidateAnswerSpace: 'DIAGRAM', taskPattern: 'SINGLE_TASK' }), all('B', 'Compulsory EoC Items', 75, 5, { questionMarks: [15, 15, 15, 15, 15], taskCounts: [3, 3, 3, 3, 3] })],
    guidance: ['Section A assesses pattern-piece sketching; Section B covers the remaining elements of construct.'],
  }),
  makePreset({
    id: 'food-nutrition-6014', name: 'Food and Nutrition', aliases: ['food and nutrition', 'food nutrition'], subjectCodes: ['6014'], paperCode: '6014/2', chapter: 21, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 90,
    sections: [one('A', 'Planning and Design Options', 15, 2, { questionMarks: [15, 15], responseType: 'PRACTICAL', candidateAnswerSpace: 'DIAGRAM' }), all('B', 'Compulsory EoC Items', 75, 5, { questionMarks: [15, 15, 15, 15, 15], taskCounts: [3, 3, 3, 3, 3] })],
    guidance: ['Section A may require a menu, budget, diet, kitchen plan, business plan or food-label design.'],
  }),
  makePreset({
    id: 'hospitality-6015', name: 'Hospitality Management', aliases: ['hospitality management', 'hospitality'], subjectCodes: ['6015'], paperCode: '6015/2', chapter: 22, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 120, totalMarks: 80,
    sections: [one('A', 'Scenario Creation Options', 20, 2, { questionMarks: [20, 20], responseType: 'PRACTICAL', candidateAnswerSpace: 'DIAGRAM' }), all('B', 'Compulsory EoC Items', 60, 3, { questionMarks: [20, 20, 20], taskCounts: [3, 3, 3] })],
    guidance: ['Section A may require a business plan, market analysis, events menu, budget or advertisement poster.'],
  }),
  makePreset({
    id: 'travel-tourism-6016', name: 'Travel and Tourism', aliases: ['travel and tourism', 'travel tourism'], subjectCodes: ['6016'], paperCode: '6016/2', chapter: 23, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 135, totalMarks: 80,
    sections: [one('A', 'Planning and Design Options', 20, 2, { questionMarks: [20, 20], responseType: 'PRACTICAL', candidateAnswerSpace: 'DIAGRAM' }), all('B', 'Compulsory EoC Items', 60, 4, { questionMarks: [15, 15, 15, 15], taskCounts: [3, 3, 3, 3] })],
    guidance: ['Section A may require an itinerary, adventure activity, excursion plan, marketing plan or advertisement poster.'],
  }),
  makePreset({
    id: 'physical-education-9010', name: 'Physical Education and Sport', aliases: ['physical education and sport', 'physical education', 'pe and sport'], subjectCodes: ['9010'], paperCode: '9010/2', chapter: 24, sbaWeighting: { sba: 40, final: 60 }, durationMinutes: 150, totalMarks: 100,
    sections: [all('A', 'Compulsory Items', 80, 4, { questionMarks: [20, 20, 20, 20], taskCounts: [3, 3, 3, 3] }), one('B', 'Optional Item', 20, 3, { questionMarks: [20, 20, 20], instructions: 'Answer one of the three items.', taskCounts: [3, 3, 3] })],
    guidance: ['Use situation analysis, problem solving, diagrams, matching and grouping alongside subjective responses.'],
    sourceNotes: ['The chapter says Section B has one item and separately says three options; this preset represents three generated options with one candidate response.'],
  }),
  makePreset({
    id: 'computer-science-8010', name: 'Computer Science', aliases: ['computer science'], subjectCodes: ['8010'], paperCode: '8010/2', chapter: 25, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [all('A', 'Compulsory Scenario Items', 80, 3, { questionMarks: [30, 25, 25], taskCounts: [3, 3, 3] }), any('B', 'Optional Items', 20, 3, 2, { questionMarks: [10, 10, 10], instructions: 'Answer any two items.', taskCounts: [2, 2, 2] })],
    guidance: ['Cover EoC 1 through EoC 5 with scenario-based computational thinking and practical application.'],
  }),
  makePreset({
    id: 'ict-8011', name: 'Information and Communication Technology', aliases: ['information and communication technology', 'information communication technology', 'ict'], subjectCodes: ['8011'], paperCode: '8011/2', chapter: 26, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [all('A', 'Compulsory Scenario Items', 80, 4, { questionMarks: [20, 15, 15, 30], taskCounts: [3, 3, 3, 3], instructions: 'Answer all items in Part A and Part B.' }), any('B', 'Optional EoC 5 Items', 20, 3, 2, { questionMarks: [10, 10, 10], instructions: 'Answer any two items.', taskCounts: [2, 2, 2] })],
    guidance: ['Use structured open-ended, essay and scenario-based ICT items.', 'Preserve the distinction between Section A Part A (three items) and Part B (one item).'],
    sourceNotes: ['The detailed text says Section B options carry 20 marks each, which would make 120 total marks; the summary table says 100, so this preset follows the 100-mark summary and uses 10 marks per selected Section B item.'],
  }),
  makePreset({
    id: 'commerce-7015', name: 'Commerce', aliases: ['commerce'], subjectCodes: ['7015'], paperCode: '7015/2', chapter: 27, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [all('A', 'Compulsory Items', 65, 3, { questionMarks: [25, 25, 15], taskCounts: [5, 5, 5] }), one('B', 'Optional Items', 35, 2, { questionMarks: [35, 35], taskCounts: [5, 5], instructions: 'Answer one item.' })],
    guidance: ['Use business scenarios, accurate Kwacha calculations and reasoned decisions.'],
  }),
  makePreset({
    id: 'principles-accounts-7020', name: 'Principles of Accounts', aliases: ['principles of accounts', 'accounts'], subjectCodes: ['7020'], paperCode: '7020/2', chapter: 28, sbaWeighting: { sba: 30, final: 70 }, durationMinutes: 150, totalMarks: 100,
    sections: [all('A', 'Compulsory Accounting Items', 60, 3, { questionMarks: [20, 20, 20], taskCounts: [5, 5, 5] }), one('B', 'Financial Statements Options', 40, 2, { questionMarks: [40, 40], taskCounts: [5, 5], instructions: 'Answer one item.' })],
    guidance: ['Require complete accounting formats, workings, accurate Kwacha figures and balanced final results.', 'Allow a silent non-programmable calculator.'],
  }),
];

const normalize = (value: unknown) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function listEczBlueprintPresets() {
  return presets.map(({ structure, ...preset }) => ({ ...preset, sectionCount: structure.sections.length }));
}

export function getEczBlueprintPreset(subjectName?: string, subjectCode?: string) {
  const name = normalize(subjectName);
  const code = normalize(subjectCode);
  const candidates = presets.flatMap(preset => {
    const nameScore = preset.aliases.map(normalize).filter(alias => alias && (name === alias || name.includes(alias) || alias.includes(name))).sort((a, b) => b.length - a.length)[0];
    const codeScore = preset.subjectCodes.map(normalize).find(value => value === code);
    return nameScore || codeScore ? [{ preset, score: (nameScore?.length || 0) + (codeScore ? 1000 : 0) }] : [];
  }).sort((a, b) => b.score - a.score)[0];
  if (!candidates) return null;
  return { ...candidates.preset, structure: normalizeBlueprintStructure(candidates.preset.structure) };
}
