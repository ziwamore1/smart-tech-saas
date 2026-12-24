export type SubjectFamily =
  | 'mathematics'
  | 'biology'
  | 'chemistry'
  | 'physics'
  | 'agriculture'
  | 'geography'
  | 'history'
  | 'civic'
  | 'commerce'
  | 'accounts'
  | 'food-nutrition'
  | 'fashion-fabrics'
  | 'design-technology'
  | 'ict'
  | 'computer-science'
  | 'english-language'
  | 'french'
  | 'chinese'
  | 'zambian-languages'
  | 'literature-zambian'
  | 'musical-arts'
  | 'art-design'
  | 'hospitality'
  | 'travel-tourism'
  | 'physical-education'
  | 'literature'
  | 'religious-education'
  | 'generic';

export type InstitutionCode = 'PRIMARY_SCHOOL' | 'SECONDARY_SCHOOL' | 'ADVANCED_SECONDARY' | 'COLLEGE' | 'UNIVERSITY';

export interface SubjectProfile {
  family: SubjectFamily;
  name: string;
  isScience: boolean;
  requiresDiagrams: boolean;
  isLanguagesOrArts: boolean;
  additionalMaterials: string[];
  markingSchemeGuidance: string;
  localContexts: string[];
  eocFocus: string[];
}

export interface InstitutionProfile {
  code: InstitutionCode;
  label: string;
  boardLine: string;
  stageLine: string;
  paperWord: 'Item' | 'Question';
  candidateLabel: string;
  editionLabel: string;
  defaultMaterials: string[];
  informationPoints: string[];
  identityLine: string;
}

export const BIOLOGY_TOPIC_LABELS = [
  'Concepts and Methods in Biology',
  'Principles of Cellular Life',
  'Maintenance of the Organism',
  'Continuity of Life',
  'Coordination and Response',
  'Ecological Relationships and Evolution',
];

function labelTokens(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(token => token.replace(/ies$/, 'y').replace(/s$/, ''));
}

export function canonicalSubjectTopicLabel(subjectName: string | undefined, value: string) {
  const cleaned = String(value || '').replace(/\s+/g, ' ').trim();
  if (!cleaned || !/biology/i.test(subjectName || '')) return cleaned;
  const tokens = labelTokens(cleaned);
  if (!tokens.length) return cleaned;
  const exact = BIOLOGY_TOPIC_LABELS.find(label => labelTokens(label).join(' ') === tokens.join(' '));
  if (exact) return exact;
  const prefixed = BIOLOGY_TOPIC_LABELS
    .filter(label => {
      const target = labelTokens(label);
      return tokens.join(' ').startsWith(target.join(' ')) || target.join(' ').startsWith(tokens.join(' '));
    })
    .sort((a, b) => b.length - a.length)[0];
  return prefixed || cleaned;
}

const LOCAL_CONTEXTS: Partial<Record<SubjectFamily, string[]>> = {
  mathematics: [
    'a market trader in Lusaka buying and selling mealie meal',
    'a farmer in Mkushi budgeting for fertiliser and seed',
    'a school tuck-shop in Ndola recording daily sales',
    'a family in Livingstone planning transport and electricity costs',
    'a youth cooperative in Chipata sharing a maize field',
  ],
  biology: [
    'a Form 3 learner in Chipata investigating seedlings in the school garden',
    'a clinic in Mansa advising families on a balanced diet',
    'a farmer in Mazabuka observing maize plants and soil organisms',
    'a field study along the Kafue River recording water organisms',
    'a community health team in Kitwe investigating malaria cases',
  ],
  chemistry: [
    'a laboratory technician testing water from a borehole in Lusaka',
    'a learner in Kabwe testing soil from a vegetable garden',
    'a soap-making group in Ndola using locally available oils and wood ash',
    'a miner in the Copperbelt testing a copper ore sample',
    'a household in Mongu treating drinking water with lime and filtration',
  ],
  physics: [
    'a learner in Lusaka measuring the speed of a bicycle on a school track',
    'a borehole technician in Chipata lifting water to a storage tank',
    'a family in Ndola using a charcoal brazier and a solar panel',
    'a minibus travelling between Lusaka and Kabwe on the Great North Road',
    'a school in Livingstone investigating light and shadow on a sunny day',
  ],
  agriculture: [
    'a smallholder farmer in Mkushi growing maize and groundnuts',
    'a poultry farmer in Lusaka keeping local chickens',
    'a cooperative in Chipata practising conservation farming',
    'a livestock farmer in Southern Province managing cattle',
    'a school garden in Mansa growing vegetables and soya beans',
  ],
  geography: [
    'a survey of settlement and land use in Lusaka',
    'a map-reading exercise around the Kafue River and Lake Kariba',
    'a study of mining and the Copperbelt towns of Ndola and Kitwe',
    'fieldwork on deforestation and charcoal burning near Mongu',
    'a study of farming and tourism around Livingstone and the Victoria Falls',
  ],
  history: [
    'oral accounts of the Bemba and Lozi kingdoms in Zambia',
    'a museum visit in Livingstone about the Northern Rhodesia Federation',
    'a debate on Zambia’s independence in 1964 and the role of UNIP',
    'a study of the Copperbelt mines and the 1991 multiparty change',
    'a classroom source study on the First and Second World Wars in Africa',
  ],
  civic: [
    'a community meeting in Lusaka about local council services',
    'a school council election demonstrating the democratic process',
    'a village in Chipata resolving a dispute through traditional and local government leaders',
    'a youth group in Ndola campaigning against corruption and for accountability',
    'a class project on children’s rights and responsibilities in Zambia',
  ],
  commerce: [
    'a small shop owner in Lusaka keeping business records',
    'a market trader in Chipata buying goods from a wholesaler',
    'a mobile-money agent in Ndola handling customer payments',
    'a transport operator running minibuses on the Great North Road',
    'a cooperative in Mazabuka selling groundnuts and maize',
  ],
  accounts: [
    'a small business in Lusaka preparing its books at month end',
    'a tuck-shop in Ndola recording cash and bank transactions',
    'a trader in Chipata reconciling a bank statement',
    'a youth cooperative in Mazabuka preparing a trial balance',
    'a school canteen in Kitwe preparing final accounts',
  ],
  'food-nutrition': [
    'a family in Lusaka planning a balanced meal with local foods',
    'a school kitchen in Chipata preparing nshima, beans and vegetables',
    'a clinic in Mansa advising mothers on foods for young children',
    'a market in Ndola comparing fresh and preserved foods',
    'a household in Mongu drying and storing groundnuts and fish',
  ],
  'fashion-fabrics': [
    'a tailoring workshop in Lusaka using local chitenge fabric',
    'a school club in Ndola sewing reusable bags from cotton cloth',
    'a textile trader in Kitwe comparing natural and synthetic fabrics',
    'a family in Chipata washing and storing school uniforms',
    'a small dressmaking business in Livingstone measuring customers',
  ],
  'design-technology': [
    'a school workshop in Lusaka making a wooden storage box',
    'a community group in Ndola designing a simple water stand',
    'a learner in Chipata using local materials to build a model bridge',
    'a workshop in Kitwe cutting and shaping metal for a tool rack',
    'a class in Livingstone designing a simple electrical test board',
  ],
  ict: [
    'a school computer laboratory in Lusaka organising learner files',
    'a cyber café in Ndola producing a document and a budget spreadsheet',
    'a clinic in Chipata using a computer to store patient records',
    'a youth group in Kitwe creating a poster on online safety',
    'a small business in Livingstone using a database to record stock',
  ],
  literature: [
    'a literature class in Lusaka discussing an African short story',
    'a school drama club in Ndola preparing a short play',
    'a poetry club in Chipata studying imagery in an African poem',
    'a reading circle in Kitwe comparing characters in a novel',
    'a class in Livingstone analysing a passage set in a Zambian village',
  ],
  'religious-education': [
    'a family in Lusaka celebrating a religious festival and helping neighbours',
    'a class in Ndola comparing teachings on honesty and community service',
    'a community in Chipata practising tolerance among different religious groups',
    'a youth group in Kitwe discussing marriage, family and moral values',
    'a school in Livingstone studying African traditional beliefs and Christian teaching',
  ],
  generic: [
    'a class in Lusaka using local materials for a school project',
    'a community group in Chipata collecting local examples for a study',
    'a learner in Ndola using familiar objects from home and school',
    'a practical lesson in Livingstone using locally available resources',
    'a study in Mansa observing everyday life in the community',
  ],
};

const MARKING_GUIDANCE: Partial<Record<SubjectFamily, string>> = {
  mathematics: 'Show method marks, accuracy marks and communication marks separately. Provide the exact expected answer, correct working, units and acceptable alternatives. For drawing tasks include a renderable diagram.',
  biology: 'For knowledge tasks give the exact expected biological term or statement, not instructions. For drawing or labelling tasks the marking key must include a complete labelled diagram showing every expected label. For practical tasks state expected observations and conclusions. Avoid vague guidelines only.',
  chemistry: 'Give the exact expected chemical term, equation, observation or calculation. For apparatus, particle or apparatus-diagram tasks include a labelled diagram in the marking key. Show ionic and balanced equations clearly.',
  physics: 'Give the exact expected definition, formula, unit, reading or calculation. State method, substitution, accuracy and unit marks in calculations. For ray, circuit, apparatus or field diagrams include a complete labelled diagram in the marking key.',
  agriculture: 'Give specific expected farming terms, practices, materials and reasons. For soil, plant or animal diagram tasks provide a labelled diagram. Ground practical answers in local Zambian farming conditions.',
  geography: 'Expect specific geographical terms, named local places, maps, data interpretation and reasoned explanation. For map, sketch or cross-section tasks provide the expected labelled diagram. Use Zambian examples.',
  history: 'Expect specific dates, people, places, causes and consequences. Marking keys should give point-by-point expected content and accept valid alternative evidence. For source questions indicate which evidence is credited.',
  civic: 'Expect clear civic terms, rights, responsibilities and Zambian examples. Marking keys should give expected points and valid alternative phrasing, with credit for relevant local examples.',
  commerce: 'Expect specific business terms, correct calculations and reasoned decisions. Marking keys should show calculations, units (Kwacha) and acceptable alternatives.',
  accounts: 'Expect correct ledger/accounting formats, accurate figures in Kwacha, workings and balanced results. Marking keys must show the complete expected solution with marks for workings and final figures.',
  'food-nutrition': 'Expect correct nutrient names, local food examples, reasons and practical safety points. Marking keys should list expected points and accept suitable local foods.',
  'fashion-fabrics': 'Expect correct fabric, tool, stitch and care terms with reasons. For pattern, seam or tool illustration tasks provide a labelled diagram.',
  'design-technology': 'Expect correct material, tool, process and safety terms. For design, orthographic or mechanism drawing tasks provide a complete labelled diagram in the marking key.',
  ict: 'Expect correct ICT terms, steps, file/types or accurate spreadsheet/database operations. Marking keys should list expected steps and correct technical terms.',
  literature: 'Expect specific textual evidence, literary terms, quotation or line reference and clear explanation. Marking keys should give expected points and accept valid alternative interpretation supported by the text.',
  'religious-education': 'Expect accurate religious terms, beliefs, practices and reasoned moral application. Marking keys should give expected points and accept valid examples from the religious tradition named in the question.',
  generic: 'Every marking-key answer must be the exact expected answer to its task. Give expected points, acceptable alternatives and where required a complete labelled diagram.',
};

export function detectSubjectFamily(name: string, code?: string): SubjectFamily {
  const text = `${name || ''} ${code || ''}`.toLowerCase();
  if (/principle.?s? of accounts|book.?keeping|accounting|accounts/.test(text)) return 'accounts';
  if (/computer science|\b8010\b/.test(text)) return 'computer-science';
  if (/information and communication technology|\bict\b|\b8011\b/.test(text)) return 'ict';
  if (/literature in zambian|zambian literature|\b132[1-7]\b/.test(text)) return 'literature-zambian';
  if (/zambian languages?|\b121[1-7]\b/.test(text)) return 'zambian-languages';
  if (/english language|\b1021\b|\b1012\b/.test(text) && !/literature/.test(text)) return 'english-language';
  if (/\bfrench\b|\b1120\b/.test(text)) return 'french';
  if (/\bchinese\b|\b1125\b/.test(text)) return 'chinese';
  if (/musical arts|\bmusic\b|\b5014\b/.test(text)) return 'musical-arts';
  if (/art and design|\b5012\b/.test(text)) return 'art-design';
  if (/hospitality|\b6015\b/.test(text)) return 'hospitality';
  if (/travel and tourism|\b6016\b/.test(text)) return 'travel-tourism';
  if (/physical education|sport|\b9010\b/.test(text)) return 'physical-education';
  if (/math/.test(text)) return 'mathematics';
  if (/biology/.test(text)) return 'biology';
  if (/chemistry/.test(text)) return 'chemistry';
  if (/physics/.test(text)) return 'physics';
  if (/agricultur/.test(text)) return 'agriculture';
  if (/geograph/.test(text)) return 'geography';
  if (/history/.test(text)) return 'history';
  if (/civic/.test(text)) return 'civic';
  if (/commerce/.test(text)) return 'commerce';
  if (/food|nutrition/.test(text)) return 'food-nutrition';
  if (/fashion|fabric|textile/.test(text)) return 'fashion-fabrics';
  if (/design|technology/.test(text)) return 'design-technology';
  if (/literature|english/.test(text)) return 'literature';
  if (/religious|re\b/.test(text)) return 'religious-education';
  return 'generic';
}

export function getSubjectProfile(name: string, code?: string): SubjectProfile {
  const family = detectSubjectFamily(name, code);
  const science = ['biology', 'chemistry', 'physics', 'agriculture'].includes(family);
  return {
    family,
    name: name || 'General Subject',
    isScience: science,
    requiresDiagrams: family !== 'mathematics' ? science || ['geography', 'fashion-fabrics', 'design-technology'].includes(family) : true,
    isLanguagesOrArts: ['literature', 'literature-zambian', 'english-language', 'french', 'chinese', 'zambian-languages', 'religious-education', 'history', 'civic', 'musical-arts', 'art-design'].includes(family),
    additionalMaterials: standardMaterialsFor(family),
    markingSchemeGuidance: MARKING_GUIDANCE[family] || MARKING_GUIDANCE.generic || '',
    localContexts: LOCAL_CONTEXTS[family] || LOCAL_CONTEXTS.generic || [],
    eocFocus: eocFocusFor(family),
  };
}

export function standardMaterialsFor(family: SubjectFamily): string[] {
  if (family === 'mathematics') return ['Silent non-programmable electronic calculator', 'Geometrical instruments (ruler, pair of compasses, protractor)', 'Mathematical tables where required'];
  if (family === 'biology') return ['Ruler, pencil and eraser', 'Simple biological drawing materials (where required)'];
  if (family === 'chemistry') return ['Ruler, pencil and eraser', 'A simple calculator where calculations are required'];
  if (family === 'physics') return ['Ruler, pencil and eraser', 'Silent non-programmable electronic calculator', 'Simple measuring instruments where required'];
  if (family === 'agriculture') return ['Ruler, pencil and eraser', 'Simple writing materials'];
  if (family === 'geography') return ['Ruler, pencil and eraser', 'Simple atlas or map extract where required'];
  if (family === 'accounts' || family === 'commerce') return ['Ruler, pencil and eraser', 'Silent non-programmable electronic calculator'];
  if (family === 'ict') return ['Computer or worksheet where indicated by the blueprint'];
  return ['Ruler, pencil and eraser'];
}

export function eocFocusFor(family: SubjectFamily): string[] {
  const map: Partial<Record<SubjectFamily, string[]>> = {
    mathematics: ['Knowledge', 'Application', 'Reasoning', 'Communication', 'Problem solving'],
    biology: ['Knowledge and understanding', 'Practical and investigative skills', 'Scientific reasoning', 'Application to health and environment'],
    chemistry: ['Knowledge and understanding', 'Practical and investigative skills', 'Chemical reasoning', 'Application to everyday materials'],
    physics: ['Knowledge and understanding', 'Practical and investigative skills', 'Physical reasoning', 'Application to technology and energy'],
    agriculture: ['Knowledge and understanding', 'Practical farming skills', 'Problem solving', 'Conservation and sustainability'],
    geography: ['Knowledge and understanding', 'Map and fieldwork skills', 'Analysis and interpretation', 'Environmental citizenship'],
    history: ['Knowledge and understanding', 'Source interpretation', 'Causal reasoning', 'Historical significance'],
    civic: ['Civic knowledge', 'Civic skills', 'Civic values', 'Active participation'],
    commerce: ['Business knowledge', 'Numeracy and calculation', 'Decision making', 'Communication'],
    accounts: ['Accounting knowledge', 'Accuracy and numeracy', 'Problem solving', 'Recording and reporting'],
    'food-nutrition': ['Nutrition knowledge', 'Practical food skills', 'Health and safety', 'Decision making'],
    'fashion-fabrics': ['Knowledge of fibres and fabrics', 'Practical sewing skills', 'Design and creativity', 'Care and safety'],
    'design-technology': ['Technical knowledge', 'Practical making skills', 'Design process', 'Safety'],
    ict: ['Digital knowledge', 'Practical skills', 'Problem solving', 'Digital citizenship and safety'],
    literature: ['Knowledge of texts', 'Appreciation and analysis', 'Personal response', 'Communication'],
    'religious-education': ['Religious knowledge', 'Understanding of traditions', 'Moral reasoning', 'Application to life'],
    generic: ['Knowledge and understanding', 'Application', 'Analysis and reasoning', 'Communication'],
  };
  return map[family] || map.generic;
}

export function detectInstitutionCode(input: { institutionCode?: string | null; schoolType?: string | null; levelName?: string | null; className?: string | null }): InstitutionCode {
  const explicit = String(input.institutionCode || '').toUpperCase();
  if (['PRIMARY_SCHOOL', 'SECONDARY_SCHOOL', 'ADVANCED_SECONDARY', 'COLLEGE', 'UNIVERSITY'].includes(explicit)) return explicit as InstitutionCode;
  const text = `${input.schoolType || ''} ${input.levelName || ''} ${input.className || ''}`.toLowerCase();
  if (/primary|grade\s*[1-7]\b|lower primary|upper primary/.test(text)) return 'PRIMARY_SCHOOL';
  if (/college|diploma|certificate/.test(text)) return 'COLLEGE';
  if (/university|degree|faculty|undergraduate/.test(text)) return 'UNIVERSITY';
  if (/advanced|a-level|gce/.test(text)) return 'ADVANCED_SECONDARY';
  return 'SECONDARY_SCHOOL';
}

export function getInstitutionProfile(input: {
  institutionCode?: string | null;
  institutionName?: string | null;
  schoolType?: string | null;
  levelName?: string | null;
  className?: string | null;
  schoolName?: string | null;
  year?: string | number | null;
}): InstitutionProfile {
  const code = detectInstitutionCode(input);
  const schoolName = input.schoolName || 'the institution';
  const year = input.year || new Date().getFullYear();
  if (code === 'PRIMARY_SCHOOL') {
    return {
      code,
      label: 'Primary School',
      boardLine: 'PRIMARY SCHOOL CBC EXAMINATION',
      stageLine: 'Examination for Primary School Certificate',
      paperWord: 'Item',
      candidateLabel: 'Learner',
      editionLabel: 'LEARNER PAPER',
      defaultMaterials: ['Pencil, eraser and ruler'],
      informationPoints: ['The number of marks is given in brackets [ ] at the end of each task or part task.', 'Write neatly and clearly in the spaces provided.', 'Cell phones are not allowed in the examination room.'],
      identityLine: 'Write your name, class and examination number in the spaces provided.',
    };
  }
  if (code === 'ADVANCED_SECONDARY') {
    return {
      code,
      label: 'Advanced Secondary',
      boardLine: 'EXAMINATIONS COUNCIL OF ZAMBIA — CBC EXAMINATION',
      stageLine: 'General Certificate of Education (Advanced Level)',
      paperWord: 'Item',
      candidateLabel: 'Candidate',
      editionLabel: 'CANDIDATE PAPER',
      defaultMaterials: ['Silent non-programmable electronic calculator', 'Geometrical instruments where required'],
      informationPoints: ['The number of marks is given in brackets [ ] at the end of each task or part task.', 'Cell phones are not allowed in the examination room.', 'Show all necessary working where applicable.'],
      identityLine: 'Write your centre number and examination number in the spaces provided.',
    };
  }
  if (code === 'COLLEGE') {
    return {
      code,
      label: 'College',
      boardLine: `${String(schoolName).toUpperCase()} — COLLEGE EXAMINATION`,
      stageLine: 'Certificate / Diploma Programme Examination',
      paperWord: 'Question',
      candidateLabel: 'Student',
      editionLabel: 'STUDENT PAPER',
      defaultMaterials: ['Writing materials and a silent calculator where permitted'],
      informationPoints: ['The number of marks is given in brackets [ ] at the end of each task or part task.', 'Answer all tasks as directed in each section.', 'Electronic devices are not allowed unless stated by the invigilator.'],
      identityLine: 'Write your student number and programme in the spaces provided.',
    };
  }
  if (code === 'UNIVERSITY') {
    return {
      code,
      label: 'University',
      boardLine: `${String(schoolName).toUpperCase()} — UNIVERSITY EXAMINATION`,
      stageLine: 'Semester / End-of-Semester Examination',
      paperWord: 'Question',
      candidateLabel: 'Student',
      editionLabel: 'STUDENT PAPER',
      defaultMaterials: ['Writing materials and a silent calculator where permitted'],
      informationPoints: ['The number of marks is given in brackets [ ] at the end of each task or part task.', 'Answer the required number of questions as indicated in each section.', 'Academic dishonest behaviour is not permitted.'],
      identityLine: 'Write your student number and programme in the spaces provided.',
    };
  }
  return {
    code: 'SECONDARY_SCHOOL',
    label: 'Secondary School',
    boardLine: 'EXAMINATIONS COUNCIL OF ZAMBIA — CBC EXAMINATION',
    stageLine: 'Examination for Certificate of Secondary Education (Ordinary Level)',
    paperWord: 'Item',
    candidateLabel: 'Candidate',
    editionLabel: 'CANDIDATE PAPER',
    defaultMaterials: ['Silent non-programmable electronic calculator', 'Geometrical instruments', 'Ruler, pencil and eraser'],
    informationPoints: ['The number of marks is given in brackets [ ] at the end of each task or part task.', 'Cell phones are not allowed in the examination room.', 'The use of non-programmable calculators is expected where applicable.'],
    identityLine: 'Write your centre number and examination number in the spaces provided.',
  };
}

export function schoolContextHint(school: { district?: string | null; province?: string | null } | null | undefined) {
  if (!school) return 'Zambia';
  return [school.district, school.province, 'Zambia'].filter(Boolean).join(', ');
}
