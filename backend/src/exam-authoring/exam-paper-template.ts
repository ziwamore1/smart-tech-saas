import { renderDiagramSvg } from './exam-diagram-renderer';
import { getInstitutionProfile, getSubjectProfile } from './exam-subject-profiles';
import { candidateSectionMarks as blueprintCandidateSectionMarks, requiredQuestionCount } from './blueprint.types';

export interface ExamPaperTemplateInput {
  version: number;
  title: string;
  subjectName: string;
  className: string;
  termName?: string;
  academicYearName?: string;
  durationMinutes: number;
  totalMarks: number;
  institutionType?: string | null;
  schoolType?: string | null;
  levelName?: string | null;
  paperCode?: string | null;
  school: {
    name: string;
    logoUrl?: string | null;
    motto?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    primaryColor?: string | null;
  };
  snapshot: any;
  includeAnswers: boolean;
}

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));

const safeColor = (value: unknown) => /^#[0-9a-f]{3,8}$/i.test(String(value || '')) ? String(value) : '#173b68';

const answerSpace = (marks: number) =>
  `<div class="answer-space" style="--answer-lines:${Math.max(2, Math.min(7, Math.ceil(Number(marks || 0) / 2)))}" aria-label="Written answer area"></div>`;

const taskAnswerSpace = (task: any, section?: any) => {
  const configuredSpace = String(section?.candidateAnswerSpace || '').toUpperCase();
  if (configuredSpace === 'NONE') return '';
  if (configuredSpace === 'GRID') return '<div class="graph-answer-space" aria-label="Grid answer area"></div>';
  if (configuredSpace === 'DIAGRAM') return '<div class="diagram-answer-space" aria-label="Diagram answer area"></div>';
  if (configuredSpace === 'LINED') return answerSpace(task.marks);
  const prompt = String(task.prompt || '').toLowerCase();
  if (/graph|cartesian|histogram|frequency polygon|plot/.test(prompt)) return '<div class="graph-answer-space" aria-label="Graph answer area"></div>';
  if (/venn/.test(prompt)) return '<div class="venn-answer-space" aria-label="Venn diagram answer area"></div>';
  if (/construct|construction|triangle|circumcircle|scale model/.test(prompt)) return '<div class="construction-answer-space" aria-label="Construction answer area"></div>';
  if (/draw|diagram|sketch|illustrate|label/.test(prompt)) return '<div class="diagram-answer-space" aria-label="Diagram answer area"></div>';
  if (/table/.test(prompt)) return '<div class="table-answer-space" aria-label="Table answer area"></div>';
  return answerSpace(task.marks);
};

const isMultipleChoice = (section: any, question: any) =>
  String(question?.type || '').toUpperCase() === 'MULTIPLE_CHOICE'
  || ['MULTIPLE_CHOICE', 'OBJECTIVE'].includes(String(section?.responseType || '').toUpperCase())
  || ['OBJECTIVE', 'MULTIPLE_CHOICE'].includes(String(section?.type || '').toUpperCase());

const renderOptions = (question: any) => {
  const options = Array.isArray(question.options) ? question.options.map((option: any) => String(option || '').trim()).filter(Boolean) : [];
  if (!options.length) return '';
  return `<div class="mcq-options">${options.map((option, index) => {
    const label = ['A', 'B', 'C', 'D', 'E', 'F'][index] || String(index + 1);
    const text = /^[A-F][.)]\s*/.test(option) ? option : `${label}. ${option}`;
    return `<div class="mcq-option">${escapeHtml(text)}</div>`;
  }).join('')}</div><div class="mcq-answer"><strong>Answer:</strong> <span class="mcq-box"></span></div>`;
};

const sectionRules = (section: any) => {
  const base = section.answerRule === 'ONE'
    ? `Answer one item in ${section.title}.`
    : section.answerRule === 'ANY'
      ? `Answer ${requiredQuestionCount(section)} items in ${section.title}.`
      : section.answerRule === 'ALL'
        ? `Answer all items in ${section.title}.`
        : '';
  const responseType = String(section.responseType || '').toUpperCase();
  if (isMultipleChoice(section, {})) return `${base} Each item has four options; write the letter of the correct option.`;
  if (responseType === 'ESSAY') return `${base} Write in continuous prose and support your points with relevant evidence or examples.`;
  if (responseType === 'PRACTICAL' || responseType === 'DRAWING') return `${base} Show all diagrams, labels, readings or working clearly.`;
  return base;
};

const defaultInstructions = (snapshot: any, profile: ReturnType<typeof getInstitutionProfile>, subjectMaterials: string[]) => {
  const supplied = Array.isArray(snapshot?.candidateInstructions) ? snapshot.candidateInstructions : [];
  if (supplied.length) return supplied.map((item: any) => String(item));
  return [
    profile.identityLine,
    'Write your examination number on every page of this paper.',
    'Follow the answer rule stated for each section.',
    'The number of marks is given in brackets [ ] at the end of each task or part task.',
    'Write all answers in the spaces provided and show all necessary working where applicable.',
    ...subjectMaterials.slice(0, 1).map(material => `${material} will be provided where required.`),
  ];
};

const additionalMaterials = (snapshot: any, profile: ReturnType<typeof getInstitutionProfile>, subjectMaterials: string[]) => {
  const materials = snapshot?.metadata?.additionalMaterials || snapshot?.additionalMaterials || snapshot?.blueprint?.additionalMaterials;
  if (Array.isArray(materials) && materials.length) return materials.map((item: any) => String(item)).filter(Boolean);
  return [...new Set([...subjectMaterials, ...profile.defaultMaterials])];
};

const sectionCandidateMarks = (section: any) => blueprintCandidateSectionMarks(section, section.questions || []);

const renderMarksTable = (sections: any[]) => {
  const rows = sections.map(section => {
    const marks = sectionCandidateMarks(section);
    const response = section.answerRule === 'ONE' ? 'One item' : section.answerRule === 'ANY' ? `${requiredQuestionCount(section)} items` : 'All items';
    return `<tr><td>${escapeHtml(section.title)}</td><td>${(section.questions || []).length}</td><td>${marks}</td><td>${escapeHtml(response)}</td></tr>`;
  }).join('');
  const total = sections.reduce((sum, section) => sum + sectionCandidateMarks(section), 0);
  return `<table class="marks-table"><thead><tr><th>Section</th><th>Items</th><th>Marks</th><th>Candidate response</th></tr></thead><tbody>${rows}<tr class="total-row"><th colspan="2">Total</th><th>${total}</th><th></th></tr></tbody></table>`;
};

const renderExaminerUseGrid = (sections: any[], includeAnswers: boolean) => {
  const rows = sections.map(section => (section.questions || []).map((question: any) => {
    const marks = Number(question.marks || 0);
    const box = includeAnswers
      ? `<span class="examiner-box">${marks}</span>`
      : `<span class="examiner-box">&nbsp;</span>`;
    return `<tr><td>${escapeHtml(section.title)}</td><td>${escapeHtml(question.number)}</td><td>${marks}</td><td>${box}</td><td>${box}</td></tr>`;
  }).join('')).join('');
  return `<table class="examiner-grid"><thead><tr><th>Section</th><th>Item</th><th>Maximum</th><th>Examiner's mark</th><th>Moderator's mark</th></tr></thead><tbody>${rows}</tbody></table>`;
};

const renderMarkingKey = (key: any) => {
  const diagram = key.diagram
    ? renderDiagramSvg(key.diagram)
    : key.diagramSvg
      ? renderDiagramSvg({ type: 'SVG', svg: key.diagramSvg })
      : '';
  const caption = key.diagram?.caption ? `<div class="diagram-caption">${escapeHtml(key.diagram.caption)}</div>` : '';
  return `<div class="marking-key-item"><p><b>${escapeHtml(key.task || 'Answer')}</b>: ${escapeHtml(key.answer || '')}<br/><span class="criteria">${(key.markAllocation || []).map((item: any) => `${item.marks} ${escapeHtml(item.criterion || '')}`).join('; ')}</span>${key.acceptableAlternatives?.length ? `<br/><span class="alternatives">Accept: ${escapeHtml(key.acceptableAlternatives.join('; '))}</span>` : ''}</p>${diagram ? `<div class="diagram">${diagram}${caption}</div>` : ''}</div>`;
};

const renderSections = (snapshot: any, includeAnswers: boolean, input: ExamPaperTemplateInput, profile: ReturnType<typeof getInstitutionProfile>) => {
  const sections = snapshot.sections || [];
  return sections.map((section: any, sectionIndex: number) => {
    const candidateMarks = sectionCandidateMarks(section);
    const questions = (section.questions || []).map((question: any) => {
      const multipleChoice = isMultipleChoice(section, question);
      const tasks = question.tasks || [];
      const taskRows = multipleChoice
        ? `${renderOptions(question)}`
        : tasks.map((task: any) => `<div class="task-block"><div class="task"><strong>${escapeHtml(task.label || '')}</strong> ${escapeHtml(task.prompt || '')} <span class="mark">[${escapeHtml(task.marks)}]</span></div>${includeAnswers ? '' : taskAnswerSpace(task, section)}</div>`).join('');
      const answerKey = includeAnswers
        ? `<div class="answer-key"><div class="answer-key-title">Marking key</div>${(question.markingKey || []).map(renderMarkingKey).join('')}</div>`
        : '';
      const subtopicMeta = question.subtopic
        ? `<span class="question-meta">${escapeHtml(question.topic || '')}${question.subtopic ? ` · ${escapeHtml(question.subtopic)}` : ''}</span>`
        : '';
      const showItemMarks = multipleChoice || !tasks.length;
      return `<article class="question-block"><div class="question-stem"><strong>${escapeHtml(question.number)}.</strong> ${escapeHtml(question.stem)}${showItemMarks ? ` <span class="mark">[${escapeHtml(question.marks)}]</span>` : ''}</div>${includeAnswers && subtopicMeta ? subtopicMeta : ''}${taskRows}${answerKey}</article>`;
    }).join('');
    const turnOver = sectionIndex < sections.length - 1 ? '<div class="turn-over">Turn over</div>' : '<div class="end-paper">END OF PAPER</div>';
    return `<section class="paper-section"><div class="running-header"><span>${escapeHtml(profile.stageLine)}</span><span>${escapeHtml(input.subjectName)} — ${escapeHtml(input.title)}</span><span>${escapeHtml(String(input.academicYearName || new Date().getFullYear()))}</span></div><h2>${escapeHtml(section.title)} <span>${candidateMarks} Marks</span></h2><p class="section-instruction">${escapeHtml(section.instructions || sectionRules(section))}</p>${questions}${turnOver}</section>`;
  }).join('');
};

export function renderExamPaperHtml(input: ExamPaperTemplateInput) {
  const color = safeColor(input.school.primaryColor);
  const sections = input.snapshot?.sections || [];
  const subjectProfile = getSubjectProfile(input.subjectName, input.snapshot?.subject?.code || '');
  const profile = getInstitutionProfile({
    institutionCode: input.institutionType,
    schoolType: input.schoolType,
    levelName: input.levelName,
    className: input.className,
    schoolName: input.school.name,
    year: input.academicYearName || new Date().getFullYear(),
  });
  const instructions = defaultInstructions(input.snapshot, profile, subjectProfile.additionalMaterials);
  const materials = additionalMaterials(input.snapshot, profile, subjectProfile.additionalMaterials);
  const logo = input.school.logoUrl
    ? `<img class="school-logo" src="${escapeHtml(input.school.logoUrl)}" alt="${escapeHtml(input.school.name)} logo"/>`
    : `<div class="school-logo-placeholder">${escapeHtml(input.school.name.slice(0, 2).toUpperCase())}</div>`;
  const contact = [input.school.address, input.school.phone, input.school.email].filter(Boolean).map(escapeHtml).join(' | ');
  const edition = input.includeAnswers ? 'EXAMINER MARKING SCHEME' : profile.editionLabel;
  const year = input.academicYearName || new Date().getFullYear();
  const questionCount = sections.reduce((sum: number, section: any) => sum + (section.questions || []).length, 0);
  const pageCount = Math.max(2, 1 + Math.ceil(questionCount / 2) + (input.includeAnswers ? 1 : 0));
  const identityFields = !input.includeAnswers
    ? `<div class="identity-grid"><div class="identity-field"><strong>${escapeHtml(profile.candidateLabel)} name:</strong></div><div class="identity-field"><strong>Examination number:</strong></div><div class="identity-field"><strong>Class/Form:</strong> ${escapeHtml(input.className)}</div><div class="identity-field"><strong>Date:</strong></div></div>`
    : '';
  const informationPoints = [
    ...profile.informationPoints,
    ...(input.snapshot?.metadata?.qualityChecks || []).slice(0, 1),
  ];

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(input.title)} — ${escapeHtml(input.subjectName)}</title>
<style>
@page{size:A4;margin:18mm 15mm 17mm}
body{font-family:Arial,Helvetica,sans-serif;color:#111827;font-size:10.5pt;line-height:1.45;margin:0}
*{box-sizing:border-box}
.cover-page{min-height:252mm;page-break-after:always;display:flex;flex-direction:column}
.cover-brand{display:flex;align-items:center;gap:14px;border-bottom:2px solid #111827;padding:4px 0 10px}
.school-logo,.school-logo-placeholder{width:62px;height:62px;object-fit:contain;border:1px solid #94a3b8;border-radius:6px}
.school-logo-placeholder{display:flex;align-items:center;justify-content:center;background:#eef4fb;color:${color};font-size:20px;font-weight:700}
.school-name{font-size:15pt;font-weight:800;color:${color};margin:0;letter-spacing:.2px}
.motto{font-size:9pt;color:#475569;margin-top:2px}
.contact{font-size:8pt;color:#475569;margin-top:3px}
.cover-title{text-align:center;margin:18px 0 12px}
.cover-title .edition{font-size:8.5pt;letter-spacing:1.4px;font-weight:700;color:${color}}
.cover-title .board-line{font-size:11pt;font-weight:800;letter-spacing:.8px;margin:8px 0 2px}
.cover-title h1{font-size:17pt;margin:6px 0 2px;color:#111827}
.cover-title h2{font-size:13pt;margin:2px 0;font-weight:700}
.cover-title .paper-meta{font-size:10pt;margin:6px 0 0}
.cover-title .exam-line{font-size:10pt;font-weight:600;margin-top:8px}
.exam-details{display:grid;grid-template-columns:1fr 1fr;border:1.5px solid #111827;margin:12px 0}
.exam-details div{padding:7px 10px;border-bottom:1px solid #cbd5e1}
.exam-details div:nth-child(odd){border-right:1px solid #cbd5e1}
.exam-details div:nth-last-child(-n+2){border-bottom:0}
.exam-details strong{display:block;font-size:7.5pt;text-transform:uppercase;color:#475569;letter-spacing:.6px}
.exam-details span{font-size:10pt;font-weight:700}
.identity-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 18px;margin:4px 0 14px}
.identity-field{border-bottom:1px solid #334155;min-height:30px;padding:5px 0}
.cover-columns{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.cover-box{border-top:2px solid #111827;padding-top:5px}
.cover-box h3{font-size:10pt;margin:0 0 5px;color:#111827;text-transform:uppercase;letter-spacing:.4px}
.cover-box ol,.cover-box ul{margin:3px 0 0 19px;padding:0}
.cover-box li{margin:3px 0}
.cover-footer{margin-top:auto;padding-top:10px;border-top:1px solid #94a3b8;display:flex;justify-content:space-between;gap:12px;font-size:8pt;color:#475569}
.marks-table,.examiner-grid{width:100%;border-collapse:collapse;font-size:9pt}
.marks-table th,.marks-table td,.examiner-grid th,.examiner-grid td{border:1px solid #94a3b8;padding:5px 7px;text-align:left}
.marks-table th,.examiner-grid th{background:#eef2f7;font-size:8pt;text-transform:uppercase;letter-spacing:.3px}
.marks-table .total-row th{background:#f8fafc}
.examiner-box{display:inline-block;min-width:52px;min-height:18px;border:1px solid #64748b;text-align:center;padding:0 4px}
.paper-section{page-break-before:always}
.running-header{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #94a3b8;padding-bottom:5px;margin-bottom:8px;font-size:7.5pt;color:#475569;text-transform:uppercase;letter-spacing:.3px}
.paper-section h2{font-size:12.5pt;margin:4px 0 2px;border-bottom:1.5px solid #111827;padding-bottom:3px}
.paper-section h2 span{float:right;font-size:10pt}
.section-instruction{font-style:italic;margin:4px 0 12px;font-size:9.5pt}
.question-block{margin:0 0 18px;page-break-inside:auto}
.question-stem{margin:0 0 8px;text-align:justify}
.question-meta{display:block;font-size:8pt;color:#64748b;margin:-3px 0 7px;font-style:italic}
.task-block{margin:5px 0 10px;padding-left:10px;border-left:2px solid #e2e8f0;page-break-inside:auto}
.task{margin:0 0 6px;text-align:justify}
.mark{float:right;margin-left:8px;font-weight:700;white-space:nowrap}
.answer-space{height:calc(var(--answer-lines) * 9mm);border-bottom:1px dotted #cbd5e1;background:repeating-linear-gradient(to bottom,transparent 0,transparent 8.6mm,#cbd5e1 8.7mm,transparent 9mm);margin:4px 0 10px}
.mcq-options{display:grid;grid-template-columns:1fr 1fr;gap:5px 18px;margin:6px 0 8px 14px}
.mcq-option{padding:3px 0;text-align:left}
.mcq-answer{margin:4px 0 10px 14px}
.mcq-box{display:inline-block;width:34px;height:22px;border:1px solid #475569;vertical-align:middle;margin-left:6px}
[aria-label="Graph answer area"]{height:68mm;border:1px solid #475569;background-image:linear-gradient(#e2e8f0 1px,transparent 1px),linear-gradient(90deg,#e2e8f0 1px,transparent 1px);background-size:8mm 8mm;margin:6px 0 12px}
[aria-label="Venn diagram answer area"]{height:62mm;border:1px solid #475569;margin:6px 0 12px}
[aria-label="Construction answer area"]{height:72mm;border:1px solid #475569;margin:6px 0 12px}
.diagram-answer-space{height:62mm;border:1px solid #475569;margin:6px 0 12px}
.table-answer-space{height:55mm;border:1px solid #475569;margin:6px 0 12px;background-image:linear-gradient(#e2e8f0 1px,transparent 1px),linear-gradient(90deg,#e2e8f0 1px,transparent 1px);background-size:100% 10mm,25% 100%}
.answer-key{border:1px solid #94a3b8;background:#f8fafc;padding:10px 12px;margin-top:8px;page-break-inside:auto}
.answer-key-title{font-weight:800;text-transform:uppercase;letter-spacing:.5px;font-size:9pt;border-bottom:1px solid #94a3b8;margin-bottom:7px;padding-bottom:3px}
.marking-key-item{margin:0 0 10px;page-break-inside:auto}
.marking-key-item p{margin:0}
.criteria,.alternatives{font-size:9pt;color:#334155}
.diagram{margin-top:7px;border:1px solid #cbd5e1;padding:6px;background:#ffffff;page-break-inside:avoid}
.diagram svg{display:block;width:100%;height:auto;max-height:95mm}
.diagram-caption{font-size:8.5pt;color:#475569;margin-top:4px}
.turn-over,.end-paper{text-align:center;font-weight:800;font-size:9pt;letter-spacing:1px;border-top:1px solid #94a3b8;margin-top:14px;padding-top:7px}
@media print{.cover-page{min-height:auto}.answer-space,.table-answer-space{page-break-inside:avoid}}
</style>
</head>
<body>
<main class="cover-page">
  <div class="cover-brand">${logo}<div><p class="school-name">${escapeHtml(input.school.name)}</p>${input.school.motto ? `<div class="motto">${escapeHtml(input.school.motto)}</div>` : ''}${contact ? `<div class="contact">${contact}</div>` : ''}</div></div>
  <div class="cover-title">
    <div class="edition">${escapeHtml(edition)}</div>
    <div class="board-line">${escapeHtml(profile.boardLine)}</div>
    <h1>${escapeHtml(input.title)}</h1>
    <h2>${escapeHtml(input.subjectName)}</h2>
    <p class="exam-line">${escapeHtml(profile.stageLine)}</p>
    <p class="paper-meta">${escapeHtml(input.className)}${input.termName ? ` · ${escapeHtml(input.termName)}` : ''} · ${escapeHtml(String(year))}${input.paperCode ? ` · Paper ${escapeHtml(input.paperCode)}` : ''}</p>
  </div>
  <div class="exam-details">
    <div><strong>Time allowed</strong><span>${escapeHtml(input.durationMinutes)} minutes</span></div>
    <div><strong>Total marks</strong><span>${escapeHtml(input.totalMarks)}</span></div>
    <div><strong>Version</strong><span>${escapeHtml(input.version)}</span></div>
    <div><strong>Paper status</strong><span>${input.includeAnswers ? 'Examiner copy — marking scheme' : 'Candidate copy'}</span></div>
  </div>
  ${identityFields}
  <div class="cover-columns">
    <div class="cover-box"><h3>${input.includeAnswers ? 'Examiner information' : `Instructions to ${profile.candidateLabel.toLowerCase()}s`}</h3><ol>${instructions.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ol></div>
    <div class="cover-box"><h3>Additional materials</h3>${materials.length ? `<ul>${materials.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p>No additional materials are required for this paper.</p>'}<h3 style="margin-top:12px">Information</h3><ul>${informationPoints.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul></div>
  </div>
  <div class="cover-box" style="margin-top:16px"><h3>Paper structure and marks</h3>${renderMarksTable(sections)}</div>
  <div class="cover-box" style="margin-top:14px"><h3>For examiner's use only</h3>${renderExaminerUseGrid(sections, input.includeAnswers)}</div>
  ${input.includeAnswers ? '<div class="cover-box" style="margin-top:14px"><h3>Examiner use</h3><p>Use this copy with the marking key. Apply method, accuracy, reasoning and communication marks consistently and record moderation decisions through the examination authoring workflow.</p></div>' : ''}
  <div class="cover-footer"><span>© ${escapeHtml(String(year))} ${escapeHtml(input.school.name)}. All rights reserved.</span><span>This paper consists of ${pageCount} printed pages.</span></div>
</main>
${renderSections(input.snapshot, input.includeAnswers, input, profile)}
</body>
</html>`;
}

export function escapeExamHtml(value: unknown) {
  return escapeHtml(value);
}
