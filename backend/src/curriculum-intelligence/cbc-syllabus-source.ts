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
  'not', 'you', 'can', 'will', 'may', 'use', 'used', 'using', 'into', 'that', 'this', 'these', 'those', 'their', 'they', 'them',
  'then', 'than', 'when', 'where', 'which', 'while', 'what', 'who', 'how', 'why', 'each', 'both', 'more', 'most', 'some', 'such',
  'only', 'also', 'other', 'between', 'through', 'during', 'under', 'over', 'after', 'before', 'about', 'within', 'without',
  'chemistry', 'chemical', 'reaction', 'reactions', 'substance', 'substances', 'element', 'elements', 'compound', 'compounds',
  'mixture', 'mixtures', 'atom', 'atoms', 'molecule', 'molecules', 'ion', 'ions', 'bonding', 'bond', 'bonds', 'acids', 'bases',
  'salts', 'heat', 'temperature', 'pressure', 'volume', 'mass', 'density', 'concentration', 'solution', 'solutions', 'gas', 'gases',
  'liquid', 'liquids', 'solid', 'solids', 'matter', 'particle', 'particles', 'electron', 'electrons', 'proton', 'protons',
  'neutron', 'neutrons', 'nucleus', 'atomic', 'periodic', 'carbon', 'nitrogen', 'chlorine', 'metal', 'metals', 'nonmetal',
  'nonmetals', 'metalloid', 'oxide', 'oxides', 'rate', 'rates', 'equilibrium', 'electrolysis', 'electrochemistry', 'organic',
  'inorganic', 'explain', 'explaining', 'describing', 'exploring', 'investigating', 'analysing', 'analyzing', 'determining',
  'preparing', 'demonstrating', 'understanding', 'identify', 'identifying', 'classify', 'classifying', 'calculate', 'calculating',
  'apply', 'applying', 'evaluate', 'evaluating', 'construct', 'constructing', 'measure', 'measuring', 'relate', 'relating', 'discuss',
  'discussing', 'design', 'designing', 'predict', 'predicting', 'distinguish', 'examining', 'compare', 'comparing', 'properties',
  'property', 'structure', 'structures', 'process', 'processes', 'changes', 'change', 'methods', 'method', 'uses', 'application',
  'applications', 'environment', 'environmental', 'sustainability', 'sustainable',
  'sulphur', 'sulfur', 'dioxide', 'monoxide', 'stoichiometry', 'thermochemistry', 'thermochemical',
  'product', 'products', 'reactant', 'reactants', 'formula', 'formulae', 'molecular',
  'polymer', 'polymers', 'macromolecules', 'monomers', 'plastics', 'alcohol', 'alcohols', 'carboxylic',
  'hydrocarbon', 'hydrocarbons', 'allotropes', 'allotrope', 'isotopes', 'isotope', 'limestone',
  'quicklime', 'electrochemistry', 'electrolysis', 'electrodes', 'electrode',
  'algebra', 'angles', 'anticlockwise', 'applied', 'appropriately', 'approximation', 'approximations',
  'area', 'arrangement', 'circle', 'cones', 'cone', 'contexts', 'correctly', 'data', 'depression',
  'dimensional', 'dimensions', 'environment', 'equation', 'equations', 'estimations', 'exceeded',
  'expressions', 'fractions', 'frustum', 'function', 'functions', 'games', 'gradients', 'graphs', 'graph',
  'irregular', 'life', 'matrices', 'matrix', 'measures', 'multiplication', 'polygons', 'polygon',
  'possibilities', 'practically', 'problems', 'relations', 'relative', 'rotation', 'rule', 'simulations',
  'situations', 'tax', 'technology', 'tendency', 'theorem', 'transformations', 'triangles', 'variable',
  'variation', 'variations', 'solve', 'solving', 'estimate', 'estimates', 'estimation', 'radius', 'diameter',
  'chord', 'sector', 'segment', 'circumference', 'symmetry', 'rotational', 'reflectional', 'reflection',
  'travel', 'distance', 'velocity', 'acceleration', 'retardation', 'deceleration', 'speed', 'volume',
  'surface', 'perimeter', 'statistics', 'cumulative', 'frequency', 'dispersion', 'interquartile', 'quartile',
  'median', 'mode', 'mean', 'variance', 'deviation', 'standard', 'bearings', 'bearing', 'compass', 'scale',
  'drawing', 'activities', 'constructions', 'construction', 'loci', 'locus', 'similarity', 'congruence', 'congruent',
  'similar', 'arc', 'arcs', 'prism', 'cylinder', 'pyramid', 'vertex', 'vertices', 'edge', 'edges', 'face',
  'faces', 'nets', 'net', 'indices', 'index', 'notation', 'quadratic', 'inequations', 'inequalities',
  'programming', 'linear', 'vectors', 'vector', 'probability', 'trigonometry', 'cumulative', 'logarithmic',
  'exponential', 'interpreting', 'representing', 'constructing', 'plotting', 'sketching', 'simplifying',
  'grouping', 'presenting', 'formulating', 'modelling', 'expressing', 'investigating', 'exploring',
  'identifying', 'determining', 'distinguishing', 'describing', 'finding', 'calculating', 'computing',
  'converting', 'reading', 'drawing', 'using', 'utilizing', 'applying', 'creating', 'solving', 'making',
  'history', 'historical', 'origins', 'stone', 'age', 'zambia', 'rhodesia', 'southern', 'africa', 'being',
  'administration', 'federation', 'chronology', 'chronologically', 'theory', 'way', 'speaking', 'struggle',
  'mozambique', 'balkans', 'versailles', 'respect', 'humanitarian', 'scotland', 'radio', 'stations', 'lumpa',
  'church', 'problem', 'destruction', 'national', 'leaders', 'policy', 'policies', 'democratically', 'democracy',
  'economic', 'economics', 'challenges', 'resolution', 'epidemics', 'epidemic', 'communicable', 'principles', 'genocide',
  'classes', 'presentation', 'skillfully', 'holiday', 'biscuits',
  'cooperating', 'issues', 'contemporary', 'peace', 'war', 'wars', 'further', 'missionary',
]);

const extractionCache = new Map<string, Promise<ExtractedSyllabusRow[]>>();

function slug(value: string | null | undefined) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function shiftText(value: string, delta: number) {
  let valid = true;
  const shifted = [...value].map(char => {
    const code = char.charCodeAt(0);
    const shiftedCode = code + delta;
    if (code < 32 || code > 126 || shiftedCode < 32 || shiftedCode > 126) {
      valid = false;
      return char;
    }
    return String.fromCharCode(shiftedCode);
  }).join('');
  return valid ? shifted : null;
}

function shiftMixedLegacyToken(value: string) {
  if (value.length < 3) return null;
  const first = value.charCodeAt(0) + 29;
  if (first < 65 || first > 90) return null;
  const rest = shiftText(value.slice(1), -3);
  if (!rest || !/^[A-Za-z]+$/.test(rest)) return null;
  return String.fromCharCode(first) + rest;
}

function formatDecoded(original: string, decoded: string) {
  const lower = decoded.toLowerCase();
  const startsUpper = /^[A-Z]/.test(original);
  const allUpper = /[A-Z]/.test(original) && original === original.toUpperCase();
  if (startsUpper || allUpper) return lower.charAt(0).toUpperCase() + lower.slice(1);
  return lower;
}

function legacyWordScore(value: string) {
  const trimmed = value.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
  if (!trimmed) return -100;
  const letters = trimmed.replace(/[^A-Za-z]/g, '');
  if (letters.length < 2) return -50;
  let score = -(trimmed.length - letters.length) * 10;
  score += letters.length >= 3 ? 8 : 2;
  if (/[a-z]/.test(trimmed)) score += 8;
  const words = trimmed.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  for (const word of words) {
    if (COMMON_WORDS.has(word)) score += 12 + Math.min(word.length, 10);
    if (word.length >= 3 && /[aeiouy]/.test(word)) score += 4;
    if (/q(?!u)/.test(word)) score -= 5;
    if (/[bcdfghjklmnpqrstvwxz]{4,}/.test(word)) score -= 6;
    if (/([a-z])\1{2,}/.test(word)) score -= 4;
  }
  return score;
}

function decodeLegacyToken(part: string) {
  const originalScore = legacyWordScore(part);
  const hasSymbol = /[^A-Za-z]/.test(part);
  const originalIsSlashAcronym = /^[A-Z]{1,6}(?:\/[A-Z]{1,6})+$/.test(part);
  if (originalIsSlashAcronym) return part;
  let best = { text: part, score: originalScore };
  const mixedCandidate = shiftMixedLegacyToken(part);
  if (mixedCandidate) {
    const mixedWords = mixedCandidate.toLowerCase().split(/[^a-z]+/).filter(Boolean);
    if (mixedWords.every(word => COMMON_WORDS.has(word)) || (/^[^A-Za-z]/.test(part) && /^[A-Z][A-Za-z]{3,}$/.test(mixedCandidate))) {
      best = { text: mixedCandidate, score: legacyWordScore(mixedCandidate) + 20 };
    }
  }
  for (const delta of DECODE_DELTAS) {
    const candidate = shiftText(part, delta);
    if (!candidate) continue;
    const words = candidate.toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const encodedUppercase = delta === 29
      && /^[A-Z]+$/.test(candidate)
      && /[^A-Za-z]/.test(part)
      && !/^=+\d+$/.test(part);
    if (words.some(word => !COMMON_WORDS.has(word)) && !encodedUppercase) continue;
    const score = legacyWordScore(candidate);
    if (score > best.score + 2) {
      best = { text: delta === 29 ? candidate : formatDecoded(part, candidate), score };
    }
  }
  return best.text;
}

function decodeEncodedWords(value: string) {
  return value.split(/(\s+)/).map(part => {
    if (!/[A-Za-z0-9]/.test(part) || /^\d+(?:[.,]\d+)*\.?$/.test(part)) return part;
    let current = part;
    for (let pass = 0; pass < 3; pass += 1) {
      const next = decodeLegacyToken(current);
      if (next === current) break;
      current = next;
    }
    return current;
  }).join('');
}

function cleanSourceText(value: string | null | undefined) {
  let text = String(value || '')
    .replace(/[]/g, ' ')
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/[൵ৼ]/g, 'ff')
    .replace(/[൶৽]/g, 'ffi')
    .replace(/¿/g, 'fi')
    .replace(/À/g, 'fl')
    .replace(/¶/g, "'")
    .replace(/ĺ/g, ' -> ')
    .replace(/[«⿡ሻ׫ሺ]/g, '')
    .replace(/=+\s*[ʌ]/g, '')
    .replace(/\s*(?:(?:[.·…]\s*){3,})\d+\s*$/g, '')
    .replace(/^[•x](?:=)?\s*/i, '')
    .replace(/\s+[•x](?:=)?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  text = decodeEncodedWords(text);
  text = text
    .replace(/\bJ>K\b/g, 'THE')
    .replace(/\bDPELD\b/gi, 'ZAMBIA')
    .replace(/\b0XV\s+KDOD\b/gi, 'MUSHALA')
    .replace(/\b0RINCIPLES\b/gi, 'PRINCIPLES')
    .replace(/%NTERTAINING/gi, 'ENTERTAINING')
    .replace(/%NTERTAINMENT/gi, 'ENTERTAINMENT')
    .replace(/AD\\CE/gi, 'AD/CE')
    .replace(/HIV=\\AIDS/gi, 'HIV/AIDS')
    .replace(/COOPORATING/gi, 'COOPERATING')
    .replace(/ADMINISTRATIO\s+N\b/gi, 'ADMINISTRATION')
    .replace(/,668\(6/gi, ' ISSUES')
    .replace(/=+(?=\d)/g, '')
    .replace(/=+(?=-)/g, '')
    .replace(/±/g, '-')
    .replace(/(^|\s)\$([A-Z]{2,})/g, (_match, lead, rest) => `${lead}D${rest.toLowerCase()}`)
    .replace(/(^|\s)%XPLORING\b/gi, '$1Exploring')
    .replace(/CONTEMPORARY,?\s*ISSUES/gi, 'CONTEMPORARY ISSUES')
    .replace(/\bTRA=VEL\b/gi, 'TRAVEL')
    .replace(/\bSTOICHIOMET RY\b/gi, 'STOICHIOMETRY')
    .replace(/\b3TOICHIOMETRY\b/gi, 'STOICHIOMETRY')
    .replace(/\bThermochemi cal\b/gi, 'Thermochemical')
    .replace(/(^|\s)=+(?=\s|[A-Za-z])/g, '$1')
    .replace(/(^|\s)\[(?=\s)/g, '$1')
    .replace(/([A-Za-z])=+(?=[A-Za-z])/g, '$1 ')
    .replace(/=+(?=\s|$|[,.;:!?])/g, '')
    .replace(/^\d+(?:\s*\.\s*\d+)+\s*/, '')
    .replace(/\s+([,.;:!?])/g, '$1')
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
  if (/history/i.test(subjectName)) {
    return cleanSourceText(row.concept).toUpperCase();
  }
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
  let lastConcept = '';
  let lastSubtopic = '';
  const unitKey = (row: ExtractedSyllabusRow) => String(row.competencyCode || '').split('.').slice(0, 2).join('.');
  const conceptCounts = new Map<string, Map<string, number>>();
  if (!/biology/i.test(subjectName)) {
    for (const row of rows) {
      const rawConcept = cleanSourceText(row.concept);
      if (!rawConcept || rawConcept === '=' || /syllabus\s+\d{4}/i.test(rawConcept)) continue;
      const key = unitKey(row);
      if (!key) continue;
      const counts = conceptCounts.get(key) || new Map<string, number>();
      counts.set(rawConcept, (counts.get(rawConcept) || 0) + 1);
      conceptCounts.set(key, counts);
    }
  }
  const canonicalConcept = new Map<string, string>();
  const chemistryTopicLabels: Record<string, string> = {
    '3.2': 'THERMOCHEMISTRY',
    '4.4': 'ENVIRONMENTAL CHEMISTRY',
  };
  for (const [key, counts] of conceptCounts) {
    let label = [...counts.entries()]
      .sort((left, right) => right[1] - left[1] || right[0].length - left[0].length)[0]?.[0];
    if (label && /chemistry/i.test(subjectName)) label = chemistryTopicLabels[key] || label;
    if (label) {
      if (/history/i.test(subjectName)) label = label.toUpperCase();
      canonicalConcept.set(key, label === label.toLowerCase() ? label.toUpperCase() : label);
    }
  }
  for (const row of rows) {
    const rawConcept = cleanSourceText(row.concept);
    let concept = canonicalConcept.get(unitKey(row)) || normalizeTopicForSubject(subjectName, row);
    if (!concept || concept === '=' || /syllabus\s+\d{4}/i.test(rawConcept)) concept = lastConcept;
    let subtopic = cleanSubtopic(row.subtopic);
    if (!subtopic || subtopic === '=') subtopic = lastSubtopic;
    const competency = cleanSourceText(row.competency);
    if (!concept || !subtopic || !competency) continue;
    if (/^sub-?topics?$/i.test(subtopic) || /^concepts?$/i.test(concept)) continue;
    lastConcept = concept;
    lastSubtopic = subtopic;
    const formNumber = row.formNumber || Number(String(row.competencyCode || '').split('.')[0]) || undefined;
    const key = [formNumber ?? '', row.conceptCode || concept, row.subtopicCode || subtopic, row.competencyCode || competency].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({
      ...row,
      concept,
      subtopic,
      competency,
      learningActivities: (Array.isArray(row.learningActivities) ? row.learningActivities : [])
        .map(cleanSourceText)
        .filter(text => text && !/^(?:learning|suggested)?\s*activities$/i.test(text)),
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

async function loadCbcSyllabusRowsFromFile(
  filePath: string,
  subjectName: string,
  formNumber?: number,
) {
  try {
    const normalized = await extractCbcSyllabusRowsFromFile(filePath, subjectName);
    if (!formNumber) return normalized;
    return normalized.filter(row => row.formNumber === formNumber);
  } catch {
    return [];
  }
}

export async function loadCbcSyllabusRows(
  subject: CbcSubjectReference,
  formNumber?: number,
  options: { filePath?: string | null } = {},
): Promise<ExtractedSyllabusRow[]> {
  const match = findSyllabusFile(subject);
  const override = options.filePath && existsSync(options.filePath) ? options.filePath : null;
  const subjectName = subject.name || match?.name;
  if (!subjectName) return [];
  if (override) {
    const overrideRows = await loadCbcSyllabusRowsFromFile(override, subjectName, formNumber);
    if (overrideRows.length || !match?.filePath || override === match.filePath) return overrideRows;
  }
  const filePath = match?.filePath;
  if (!filePath) return [];
  return loadCbcSyllabusRowsFromFile(filePath, subjectName, formNumber);
}
