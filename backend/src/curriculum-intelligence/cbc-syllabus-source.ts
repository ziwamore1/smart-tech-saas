import { existsSync } from 'fs';
import * as path from 'path';
import { extractStructuredSyllabusRows, type ExtractedSyllabusRow } from '../scripts/cbc-syllabus-extractor';
import { BIOLOGY_TOPIC_LABELS, canonicalSubjectTopicLabel } from '../exam-authoring/exam-subject-profiles';

export interface CbcSubjectReference {
  name?: string | null;
  code?: string | null;
}

interface CbcSyllabusFile {
  file: string;
  code: string;
  name: string;
  aliases: string[];
}

const CBC_SYLLABUS_FILES: CbcSyllabusFile[] = [
  { file: 'AGRICULTURAL-SCIENCE-O-LEVEL-SYLLABUS-FORM-1-4.pdf', code: '4018', name: 'Agricultural Science', aliases: ['agriculture', 'agricultural science'] },
  { file: 'CAMERA-READY-O-LEVEL-BIOLOGY-SYLABUS-5-02-2024-FINAL-CORRECTED-FOR-PRINTING.pdf', code: '4012', name: 'Biology', aliases: ['biology', 'biological sciences'] },
  { file: 'CAMERA-READY-O-LEVEL-LITERATURE-IN-ENGLISH-SYLABUS-5-02-2024-FINAL-CORRECTED-FOR-PRINTING.pdf', code: '1025', name: 'Literature in English', aliases: ['literature', 'literature in english', 'english literature'] },
  { file: 'CHEMISTRY-SYLLABUS.pdf', code: '4014', name: 'Chemistry', aliases: ['chemistry'] },
  { file: 'CIVIC-EDUCATION-SYLLABUS-SCIENCE-O-LEVEL-SYLLABUS-FORM-1-4.pdf', code: '3011', name: 'Civic Education', aliases: ['civic education', 'civics', 'civic'] },
  { file: 'COMMERCE-AND-PRINCIPLES-OF-ACCOUNTS-SYLABUS-CAMERA-READY-O-LEVEL-FORM-1-4.pdf', code: '7015', name: 'Commerce', aliases: ['commerce', 'principles of accounts', 'accounts', 'commerce and principles of accounts'] },
  { file: 'DESIGN-AND-TECHNOLOGY-STUDIES-5-02-2024-FINAL-CORRECTED-FOR-PRINTING.pdf', code: '8015', name: 'Design and Technology', aliases: ['design and technology', 'design and technology studies'] },
  { file: 'FASHION-AND-FABRICS-SYLABUS-CAMERA-READY-O-LEVEL-FORM-1-4.pdf', code: '6012', name: 'Fashion and Fabrics', aliases: ['fashion and fabrics', 'fashion', 'fabrics'] },
  { file: 'Final-O-LEVEL-MATH-1-4-final.pdf', code: '2021', name: 'Mathematics I', aliases: ['mathematics', 'mathematics i', 'maths', 'maths i', 'math'] },
  { file: 'FOOD-AND-NUTRITION-SYLLABUS-FINAL-07-02-2024.pdf', code: '6014', name: 'Food and Nutrition', aliases: ['food and nutrition', 'food nutrition', 'nutrition'] },
  { file: 'GEOGRAPHY-SYLLABUS-5-02-2024-FINAL-CORRECTED-FOR-PRINTING.pdf', code: '3014', name: 'Geography', aliases: ['geography'] },
  { file: 'HISTORY-SYLLABUS-FORMS-1-4.pdf', code: '3013', name: 'History', aliases: ['history'] },
  { file: 'PHYSICS-SYLLABUS-O-LEVEL-FORM-1-4-CAMERA-READY.pdf', code: '4016', name: 'Physics', aliases: ['physics'] },
  { file: 'MATHEMATICS-II-SYLLABUS.pdf', code: '2025', name: 'Mathematics II', aliases: ['mathematics ii', 'maths ii'] },
  { file: 'RELIGIOUS-EDUCATION-SYLLABUS.pdf', code: '3012', name: 'Religious Education', aliases: ['religious education', 're'] },
  { file: 'ICT_ORDINARY-LEVEL-SYLLABUS-FORMS-1-4.pdf', code: '8011', name: 'Information and Communications Technology', aliases: ['ict', 'information and communication technology', 'information and communications technology', 'computer studies'] },
];

const DECODE_DELTAS = [3, -3, 29];

const COMMON_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'is', 'it', 'of', 'on', 'or', 'the', 'to', 'with',
  'human', 'humans', 'beings', 'amphibians', 'plants', 'animals', 'reproduction', 'development', 'fertilisation', 'fertilization',
  'growth', 'germination', 'organisms', 'organism', 'biology', 'system', 'systems', 'structure', 'function', 'nutrition',
  'transport', 'excretion', 'homeostasis', 'inheritance', 'heredity', 'variation', 'evolution', 'biodiversity', 'conservation',
  'classification', 'ecosystem', 'cell', 'cells', 'division', 'tissue', 'tissues', 'organ', 'organs', 'living', 'things',
  'environment', 'response', 'coordination', 'nervous', 'endocrine', 'sense', 'skeletal', 'support', 'movement', 'disease',
  'health', 'immunity', 'waste', 'management', 'soil', 'composition', 'fertility', 'pollution', 'natural', 'selection',
  'research', 'project', 'scientific', 'inquiry', 'nature', 'science', 'chemicals', 'life', 'food', 'tests', 'microscopes',
  'micrographs', 'staining', 'specimen', 'preparation', 'permanent', 'slides', 'detailed', 'properties', 'water', 'types',
  'specialisation', 'specialization', 'basic', 'dietary', 'needs', 'nutrients', 'deficiency', 'diseases', 'disorders',
  'autotrophic', 'heterotrophic', 'dentition', 'mammals', 'holozoic', 'fertility', 'birth', 'control', 'gametes', 'flowers',
  'flowering', 'pollination', 'seeds', 'frogs', 'viruses', 'protozoa', 'bacteria', 'fungi', 'gaseous', 'exchange', 'disposal',
  'reproduction', 'types', 'relationships', 'relationship', 'feasibility', 'energy', 'flow', 'cycles', 'carbon', 'nitrogen',
  'phosphorus', 'oxygen', 'photosynthesis', 'respiration', 'transpiration', 'digestion', 'absorption', 'assimilation',
]);

const extractionCache = new Map<string, Promise<ExtractedSyllabusRow[]>>();

function slug(value: string | null | undefined) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function shiftText(value: string, delta: number) {
  return [...value].map(char => {
    const code = char.charCodeAt(0);
    const shifted = code + delta;
    return code >= 32 && code <= 126 && shifted >= 32 && shifted <= 126 ? String.fromCharCode(shifted) : char;
  }).join('');
}

function wordScore(value: string) {
  const token = value.toLowerCase().replace(/[^a-z]/g, '');
  if (!token) return 0;
  if (COMMON_WORDS.has(token)) return token.length >= 3 ? 3 : 1;
  return 0;
}

function formatDecoded(original: string, decoded: string) {
  const lower = decoded.toLowerCase();
  const startsUpper = /^[A-Z]/.test(original);
  const allUpper = /[A-Z]/.test(original) && original === original.toUpperCase();
  if (startsUpper || allUpper) return lower.charAt(0).toUpperCase() + lower.slice(1);
  return lower;
}

function decodeEncodedWords(value: string) {
  return value.split(/(\s+)/).map(part => {
    if (!/[A-Za-z]/.test(part)) return part;
    const originalScore = wordScore(part);
    let best = { text: part, score: originalScore };
    for (const delta of DECODE_DELTAS) {
      const candidate = shiftText(part, delta);
      const score = wordScore(candidate);
      if (score > best.score) best = { text: formatDecoded(part, candidate), score };
    }
    return best.score > originalScore ? best.text : part;
  }).join('');
}

function cleanSourceText(value: string | null | undefined) {
  let text = String(value || '')
    .replace(/[]/g, ' ')
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/\s*(?:(?:[.·…]\s*){3,})\d+\s*$/g, '')
    .replace(/^[•x](?:=)?\s*/i, '')
    .replace(/\s+[•x](?:=)?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  text = decodeEncodedWords(text);
  text = text
    .replace(/^\d+(?:\s*\.\s*\d+)+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

function cleanSubtopic(value: string | null | undefined) {
  const text = cleanSourceText(value);
  if (!text || /^(?:concepts?|sub-?topics?|topic)$/i.test(text)) return '';
  return text;
}

function normalizeTopicForSubject(subjectName: string, row: ExtractedSyllabusRow) {
  if (/biology/i.test(subjectName)) {
    const topicIndex = Number(String(row.conceptCode || '').split('.')[1]);
    if (topicIndex >= 1 && topicIndex <= BIOLOGY_TOPIC_LABELS.length) return BIOLOGY_TOPIC_LABELS[topicIndex - 1];
    const raw = cleanSourceText(row.concept);
    if (/concepts|methods/i.test(raw)) return BIOLOGY_TOPIC_LABELS[0];
    if (/cellular|microscope|cell/i.test(raw)) return BIOLOGY_TOPIC_LABELS[1];
    if (/maintenance|organism|nutrition/i.test(raw)) return BIOLOGY_TOPIC_LABELS[2];
    if (/continuity|reproduction|heredity/i.test(raw)) return BIOLOGY_TOPIC_LABELS[3];
    if (/coordination|response/i.test(raw)) return BIOLOGY_TOPIC_LABELS[4];
    if (/ecolog|evolution/i.test(raw)) return BIOLOGY_TOPIC_LABELS[5];
  }
  return canonicalSubjectTopicLabel(subjectName, cleanSourceText(row.concept) || cleanSourceText(row.conceptCode));
}

export function normalizeCbcSyllabusRows(rows: ExtractedSyllabusRow[], subjectName: string): ExtractedSyllabusRow[] {
  const normalized: ExtractedSyllabusRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const concept = normalizeTopicForSubject(subjectName, row);
    const subtopic = cleanSubtopic(row.subtopic);
    const competency = cleanSourceText(row.competency);
    if (!concept || !subtopic || !competency) continue;
    if (/^sub-?topics?$/i.test(subtopic) || /^concepts?$/i.test(concept)) continue;
    const formNumber = row.formNumber || Number(String(row.competencyCode || '').split('.')[0]) || undefined;
    const key = [formNumber ?? '', row.conceptCode || concept, row.subtopicCode || subtopic, row.competencyCode || competency].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({
      ...row,
      concept,
      subtopic,
      competency,
      learningActivities: (Array.isArray(row.learningActivities) ? row.learningActivities : []).map(cleanSourceText).filter(Boolean),
      expectedStandard: row.expectedStandard ? cleanSourceText(row.expectedStandard) : undefined,
      formNumber: formNumber && formNumber >= 1 && formNumber <= 4 ? formNumber : undefined,
    });
  }
  return normalized.sort((left, right) => {
    const leftForm = left.formNumber || 0;
    const rightForm = right.formNumber || 0;
    if (leftForm !== rightForm) return leftForm - rightForm;
    const compareCode = (left.competencyCode || '').localeCompare(right.competencyCode || '', undefined, { numeric: true });
    if (compareCode !== 0) return compareCode;
    return (left.sourcePage || 0) - (right.sourcePage || 0);
  });
}

function cbcSyllabusDirectory() {
  const candidates = [
    process.env.CBC_SYLLABI_DIR,
    path.join(process.cwd(), 'CBC_SYLLABI'),
    path.join(process.cwd(), 'backend', 'CBC_SYLLABI'),
    path.resolve(__dirname, '../../CBC_SYLLABI'),
    path.resolve(__dirname, '../../../CBC_SYLLABI'),
  ].filter((candidate): candidate is string => Boolean(candidate));
  return candidates.find(candidate => existsSync(candidate)) || null;
}

function findSyllabusFile(subject: CbcSubjectReference) {
  const directory = cbcSyllabusDirectory();
  if (!directory) return null;
  const code = String(subject.code || '').trim();
  const name = slug(subject.name);
  const match = code
    ? CBC_SYLLABUS_FILES.find(item => item.code === code)
    : CBC_SYLLABUS_FILES.find(item => name && (slug(item.name) === name || item.aliases.includes(name)));
  if (!match) return null;
  const filePath = path.join(directory, match.file);
  return existsSync(filePath) ? { ...match, filePath } : null;
}

export function resolveCbcSyllabusFile(subject: CbcSubjectReference) {
  return findSyllabusFile(subject)?.filePath || null;
}

export function clearCbcSyllabusCache() {
  extractionCache.clear();
}

async function extractCached(filePath: string) {
  if (!extractionCache.has(filePath)) {
    extractionCache.set(filePath, extractStructuredSyllabusRows(filePath).catch(error => {
      extractionCache.delete(filePath);
      throw error;
    }));
  }
  return extractionCache.get(filePath)!;
}

export async function extractCbcSyllabusRowsFromFile(filePath: string, subjectName: string): Promise<ExtractedSyllabusRow[]> {
  const rows = await extractCached(filePath);
  return normalizeCbcSyllabusRows(rows, subjectName);
}

export async function loadCbcSyllabusRows(
  subject: CbcSubjectReference,
  formNumber?: number,
  options: { filePath?: string | null } = {},
): Promise<ExtractedSyllabusRow[]> {
  const match = findSyllabusFile(subject);
  const override = options.filePath && existsSync(options.filePath) ? options.filePath : null;
  const filePath = override || match?.filePath;
  const subjectName = subject.name || match?.name;
  if (!filePath || !subjectName) return [];
  try {
    const normalized = await extractCbcSyllabusRowsFromFile(filePath, subjectName);
    if (!formNumber) return normalized;
    const formRows = normalized.filter(row => row.formNumber === formNumber);
    return formRows.length ? formRows : normalized;
  } catch {
    return [];
  }
}
