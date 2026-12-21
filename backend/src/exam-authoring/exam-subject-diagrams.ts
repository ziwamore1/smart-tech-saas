import { DiagramSpec, SvgDiagramSpec } from './exam-diagram-renderer';

const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));

const label = (x: number, y: number, text: string, anchor: 'start' | 'middle' | 'end' = 'start', size = 12, weight = '600') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" font-weight="${weight}" fill="#111827">${esc(text)}</text>`;

const leader = (x1: number, y1: number, x2: number, y2: number) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#334155" stroke-width="1.2"/>`;

const box = (x: number, y: number, w: number, h: number, fill: string, stroke = '#111827') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`;

const svg = (title: string, body: string, width = 640, height = 380): SvgDiagramSpec => ({
  type: 'SVG',
  title,
  caption: `Expected labelled illustration: ${title}.`,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img"><rect width="${width}" height="${height}" fill="#ffffff"/>${label(width / 2, 24, title, 'middle', 15, '700')}${body}</svg>`,
});

export function tableDiagram(title: string, headers: string[], rows: string[][]): SvgDiagramSpec {
  const colWidth = Math.floor(600 / Math.max(1, headers.length));
  const rowHeight = 34;
  const tableHeight = (rows.length + 1) * rowHeight;
  const height = Math.max(180, 70 + tableHeight);
  const parts: string[] = [];
  headers.forEach((header, column) => {
    parts.push(box(20 + column * colWidth, 54, colWidth, rowHeight, '#e2e8f0'));
    parts.push(label(20 + column * colWidth + colWidth / 2, 76, header, 'middle', 12, '700'));
  });
  rows.forEach((row, rowIndex) => {
    row.forEach((cell, column) => {
      const y = 54 + (rowIndex + 1) * rowHeight;
      parts.push(box(20 + column * colWidth, y, colWidth, rowHeight, rowIndex % 2 ? '#f8fafc' : '#ffffff'));
      parts.push(label(20 + column * colWidth + colWidth / 2, y + 22, cell, 'middle', 11, '400'));
    });
  });
  return {
    type: 'SVG',
    title,
    caption: `Expected table layout: ${title}.`,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 ${height}" role="img"><rect width="640" height="${height}" fill="#ffffff"/>${label(320, 30, title, 'middle', 14, '700')}${parts.join('')}</svg>`,
  };
}

export function microscopeDiagram(): SvgDiagramSpec {
  const parts = [
    `<ellipse cx="250" cy="345" rx="130" ry="16" fill="#e2e8f0" stroke="#111827" stroke-width="1.8"/>`,
    box(238, 300, 24, 45, '#94a3b8'),
    box(200, 285, 110, 18, '#94a3b8'),
    `<path d="M 225 285 C 200 230 200 150 255 120" fill="none" stroke="#111827" stroke-width="10" stroke-linecap="round"/>`,
    box(238, 150, 22, 90, '#cbd5e1'),
    box(230, 115, 38, 38, '#94a3b8'),
    box(240, 95, 18, 28, '#64748b'),
    `<line x1="258" y1="242" x2="330" y2="242" stroke="#111827" stroke-width="4"/>`,
    box(350, 236, 45, 12, '#64748b'),
    `<line x1="250" y1="300" x2="210" y2="315" stroke="#111827" stroke-width="5"/>`,
    `<circle cx="205" cy="317" r="11" fill="#64748b" stroke="#111827" stroke-width="1.5"/>`,
    `<line x1="280" y1="285" x2="320" y2="292" stroke="#111827" stroke-width="4"/>`,
    leader(370, 130, 250, 125),
    leader(330, 70, 262, 100),
    leader(250, 250, 180, 250),
    leader(410, 240, 348, 242),
    leader(500, 290, 332, 290),
    leader(150, 315, 196, 316),
    leader(470, 350, 250, 348),
    leader(430, 175, 255, 190),
    leader(435, 210, 258, 218),
    label(376, 132, 'eyepiece (eye lens)'),
    label(332, 68, 'body tube'),
    label(78, 254, 'revolving nosepiece'),
    label(414, 238, 'objective lens'),
    label(504, 290, 'stage'),
    label(70, 318, 'coarse adjustment knob'),
    label(474, 352, 'base'),
    label(434, 178, 'arm'),
    label(438, 212, 'fine adjustment knob'),
    label(125, 92, 'Expected microscope: do not use marks for unlabelled parts.', 'start', 11, '400'),
  ];
  return svg('Labelled light microscope', parts.join(''), 660, 380);
}

export function cellDiagram(kind: 'plant' | 'animal' | 'bacteria' = 'plant'): SvgDiagramSpec {
  if (kind === 'animal') {
    const parts = [
      `<ellipse cx="300" cy="200" rx="150" ry="110" fill="#fff7ed" stroke="#111827" stroke-width="2.4"/>`,
      `<circle cx="280" cy="185" r="46" fill="#fed7aa" stroke="#111827" stroke-width="2"/>`,
      `<circle cx="280" cy="185" r="14" fill="#9a3412"/>`,
      `<ellipse cx="205" cy="240" rx="30" ry="16" fill="#fecaca" stroke="#991b1b" stroke-width="1.5"/>`,
      `<ellipse cx="370" cy="240" rx="26" ry="14" fill="#fecaca" stroke="#991b1b" stroke-width="1.5"/>`,
      `<ellipse cx="340" cy="135" rx="24" ry="13" fill="#fecaca" stroke="#991b1b" stroke-width="1.5"/>`,
      `<circle cx="380" cy="180" r="8" fill="#f99b9b"/>`,
      `<circle cx="210" cy="150" r="8" fill="#f99b9b"/>`,
      leader(420, 110, 350, 140),
      leader(90, 160, 185, 185),
      leader(490, 270, 395, 240),
      leader(220, 95, 270, 138),
      leader(510, 150, 365, 175),
      label(422, 112, 'cell membrane'),
      label(18, 162, 'cytoplasm'),
      label(492, 272, 'mitochondrion'),
      label(90, 90, 'nucleus'),
      label(512, 152, 'lysosome / vesicle'),
    ];
    return svg('Labelled animal cell', parts.join(''), 660, 380);
  }
  if (kind === 'bacteria') {
    const parts = [
      `<rect x="160" y="150" width="320" height="120" rx="60" fill="#f0fdf4" stroke="#111827" stroke-width="2.4"/>`,
      `<ellipse cx="300" cy="210" rx="80" ry="38" fill="#dcfce7" stroke="#166534" stroke-width="1.6" stroke-dasharray="6 4"/>`,
      `<path d="M 270 200 Q 285 185 300 200 T 330 200" fill="none" stroke="#166534" stroke-width="3"/>`,
      `<circle cx="215" cy="190" r="7" fill="#16a34a"/><circle cx="230" cy="230" r="7" fill="#16a34a"/><circle cx="400" cy="195" r="7" fill="#16a34a"/>`,
      leader(180, 95, 190, 156),
      leader(330, 85, 310, 150),
      leader(500, 120, 430, 175),
      leader(510, 310, 450, 262),
      label(100, 90, 'capsule / slime layer'),
      label(332, 82, 'cell wall and cell membrane'),
      label(504, 122, 'cytoplasm with ribosomes'),
      label(514, 312, 'circular DNA (nucleoid)'),
    ];
    return svg('Labelled bacterial cell', parts.join(''), 660, 380);
  }
  const parts = [
    `<rect x="120" y="95" width="390" height="230" rx="14" fill="#f0fdf4" stroke="#166534" stroke-width="3"/>`,
    box(140, 115, 350, 190, '#ffffff', '#22c55e'),
    `<rect x="160" y="135" width="255" height="150" rx="14" fill="#e0f2fe" stroke="#0369a1" stroke-width="1.8"/>`,
    `<circle cx="360" cy="185" r="38" fill="#fde68a" stroke="#92400e" stroke-width="2"/>`,
    `<circle cx="360" cy="185" r="11" fill="#92400e"/>`,
    `<ellipse cx="230" cy="165" rx="22" ry="13" fill="#86efac" stroke="#166534" stroke-width="1.4" transform="rotate(-25 230 165)"/>`,
    `<ellipse cx="250" cy="240" rx="22" ry="13" fill="#86efac" stroke="#166534" stroke-width="1.4" transform="rotate(18 250 240)"/>`,
    `<ellipse cx="290" cy="155" rx="22" ry="13" fill="#86efac" stroke="#166534" stroke-width="1.4" transform="rotate(30 290 155)"/>`,
    leader(160, 70, 135, 100),
    leader(330, 55, 280, 132),
    leader(540, 110, 490, 155),
    leader(560, 240, 415, 215),
    leader(530, 300, 400, 240),
    leader(100, 320, 150, 300),
    label(120, 66, 'cell wall'),
    label(332, 52, 'cytoplasm'),
    label(542, 112, 'cell membrane'),
    label(562, 242, 'nucleus'),
    label(532, 302, 'chloroplast'),
    label(58, 324, 'large central vacuole'),
  ];
  return svg('Labelled plant cell', parts.join(''), 660, 380);
}

export function reflexArcDiagram(): SvgDiagramSpec {
  const parts = [
    `<circle cx="105" cy="220" r="34" fill="#fef3c7" stroke="#111827" stroke-width="2"/>`,
    label(105, 216, 'receptor', 'middle', 11, '700'),
    label(105, 232, '(skin)', 'middle', 10, '400'),
    box(255, 90, 160, 180, '#dbeafe', '#1d4ed8'),
    label(335, 175, 'spinal cord', 'middle', 13, '700'),
    label(335, 194, '(coordinator)', 'middle', 10, '400'),
    `<rect x="330" y="235" width="80" height="70" rx="12" fill="#fecaca" stroke="#991b1b" stroke-width="2"/>`,
    label(370, 268, 'muscle', 'middle', 11, '700'),
    label(370, 284, '(effector)', 'middle', 10, '400'),
    `<path d="M 138 220 C 190 220 210 160 255 150" fill="none" stroke="#1d4ed8" stroke-width="4"/>`,
    `<path d="M 255 200 C 205 200 190 240 145 238" fill="none" stroke="#dc2626" stroke-width="4"/>`,
    `<path d="M 415 160 C 470 150 470 250 412 262" fill="none" stroke="#059669" stroke-width="4"/>`,
    `<path d="M 330 305 C 300 340 170 340 135 252" fill="none" stroke="#7c3aed" stroke-width="4"/>`,
    label(196, 150, 'sensory neurone'),
    label(192, 268, 'relay neurone'),
    label(470, 140, 'motor neurone'),
    label(300, 360, 'response pathway / impulse direction'),
    label(25, 70, 'Expected reflex arc (arrows show direction of impulse)', 'start', 12, '600'),
  ];
  return svg('Labelled reflex arc', parts.join(''), 660, 390);
}

export function flowerDiagram(): SvgDiagramSpec {
  const parts = [
    `<line x1="320" y1="210" x2="320" y2="340" stroke="#166534" stroke-width="10"/>`,
    `<path d="M 320 280 C 260 250 230 270 215 300 C 260 310 295 300 320 290" fill="#86efac" stroke="#166534" stroke-width="2"/>`,
    `<path d="M 320 280 C 380 250 410 270 425 300 C 380 310 345 300 320 290" fill="#86efac" stroke="#166534" stroke-width="2"/>`,
    `<ellipse cx="250" cy="160" rx="34" ry="58" fill="#fbcfe8" stroke="#9d174d" stroke-width="2" transform="rotate(-25 250 160)"/>`,
    `<ellipse cx="390" cy="160" rx="34" ry="58" fill="#fbcfe8" stroke="#9d174d" stroke-width="2" transform="rotate(25 390 160)"/>`,
    `<ellipse cx="320" cy="90" rx="34" ry="58" fill="#f9a8d4" stroke="#9d174d" stroke-width="2"/>`,
    `<ellipse cx="320" cy="220" rx="70" ry="26" fill="#bbf7d0" stroke="#166534" stroke-width="2"/>`,
    `<rect x="313" y="150" width="14" height="90" fill="#fde68a" stroke="#92400e" stroke-width="1.5"/>`,
    `<circle cx="320" cy="145" r="12" fill="#f59e0b" stroke="#92400e" stroke-width="1.5"/>`,
    leader(160, 105, 300, 105),
    leader(470, 105, 340, 105),
    leader(150, 160, 222, 160),
    leader(500, 190, 385, 174),
    leader(500, 225, 390, 222),
    leader(460, 300, 375, 250),
    leader(120, 250, 312, 168),
    leader(100, 330, 315, 325),
    label(58, 108, 'stigma'),
    label(472, 102, 'anther'),
    label(118, 164, 'petal (corolla)'),
    label(504, 192, 'filament'),
    label(504, 228, 'sepal'),
    label(440, 310, 'ovary with ovules'),
    label(24, 254, 'style'),
    label(78, 334, 'receptacle / stem'),
  ];
  return svg('Labelled structure of a flower (longitudinal section)', parts.join(''), 660, 380);
}

export function seedDiagram(): SvgDiagramSpec {
  const parts = [
    `<ellipse cx="290" cy="200" rx="115" ry="145" fill="#fef3c7" stroke="#92400e" stroke-width="2.6"/>`,
    `<path d="M 290 60 C 220 120 215 280 290 340 C 365 280 370 120 290 60 Z" fill="#fde68a" stroke="#92400e" stroke-width="1.6" stroke-dasharray="6 4"/>`,
    `<path d="M 290 220 C 260 220 230 245 225 280 C 260 282 285 265 290 240 Z" fill="#bbf7d0" stroke="#166534" stroke-width="1.6"/>`,
    `<path d="M 290 110 C 268 130 260 160 262 185 C 280 175 290 155 290 135 Z" fill="#a7f3d0" stroke="#166534" stroke-width="1.6"/>`,
    leader(140, 120, 235, 155),
    leader(460, 150, 350, 170),
    leader(470, 265, 310, 242),
    leader(120, 300, 235, 278),
    label(80, 118, 'seed coat (testa)'),
    label(462, 148, 'cotyledon / food store'),
    label(474, 268, 'embryo (plumule and radicle)'),
    label(50, 304, 'hilum / micropyle'),
  ];
  return svg('Labelled internal structure of a seed', parts.join(''), 640, 380);
}

export function foodWebDiagram(): SvgDiagramSpec {
  const parts = [
    box(40, 290, 120, 50, '#dcfce7'), label(100, 320, 'maize / grass', 'middle', 11, '700'),
    box(240, 290, 120, 50, '#fef9c3'), label(300, 320, 'grasshopper', 'middle', 11, '700'),
    box(440, 290, 120, 50, '#ffedd5'), label(500, 320, 'lizard', 'middle', 11, '700'),
    box(240, 180, 120, 50, '#fee2e2'), label(300, 210, 'mouse', 'middle', 11, '700'),
    box(440, 180, 120, 50, '#fecaca'), label(500, 210, 'hawk / snake', 'middle', 11, '700'),
    box(40, 60, 160, 50, '#e0f2fe'), label(120, 90, 'sunlight (energy source)', 'middle', 11, '700'),
    `<line x1="150" y1="260" x2="100" y2="110" stroke="#f59e0b" stroke-width="3" marker-end="url(#a)"/>`,
    `<line x1="200" y1="300" x2="240" y2="300" stroke="#111827" stroke-width="2" marker-end="url(#a)"/>`,
    `<line x1="280" y1="290" x2="290" y2="230" stroke="#111827" stroke-width="2" marker-end="url(#a)"/>`,
    `<line x1="360" y1="300" x2="440" y2="300" stroke="#111827" stroke-width="2" marker-end="url(#a)"/>`,
    `<line x1="360" y1="205" x2="440" y2="205" stroke="#111827" stroke-width="2" marker-end="url(#a)"/>`,
    `<line x1="520" y1="290" x2="510" y2="230" stroke="#111827" stroke-width="2" marker-end="url(#a)"/>`,
    `<defs><marker id="a" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#111827"/></marker></defs>`,
    label(320, 48, 'Expected food web with arrows pointing from food to consumer', 'middle', 12, '600'),
  ];
  return svg('Food web in a Zambian school garden', parts.join(''), 620, 370);
}

export function circuitDiagram(kind: 'series' | 'parallel' = 'series'): SvgDiagramSpec {
  const parts = [
    `<path d="M 120 110 H 280" stroke="#111827" stroke-width="3"/>`,
    `<line x1="280" y1="98" x2="280" y2="122" stroke="#111827" stroke-width="3"/>`,
    `<path d="M 280 104 H 340 V 116 H 280" fill="none" stroke="#111827" stroke-width="3"/>`,
    `<path d="M 120 110 V 80" stroke="#111827" stroke-width="3"/><path d="M 108 80 H 132" stroke="#111827" stroke-width="3"/><path d="M 120 70 V 50" stroke="#111827" stroke-width="3"/>`,
    `<path d="M 120 220 V 270 H 280" stroke="#111827" stroke-width="3"/>`,
    `<line x1="330" y1="270" x2="360" y2="270" stroke="#111827" stroke-width="3"/>`,
  ];
  if (kind === 'parallel') {
    parts.push(
      `<path d="M 360 270 H 520 V 150" stroke="#111827" stroke-width="3"/>`,
      `<path d="M 360 150 H 520" stroke="#111827" stroke-width="3"/>`,
      `<path d="M 360 150 V 270" stroke="#111827" stroke-width="3"/>`,
      `<line x1="410" y1="140" x2="410" y2="160" stroke="#111827" stroke-width="3"/><rect x="400" y="160" width="20" height="50" fill="#e2e8f0" stroke="#111827" stroke-width="2"/>`,
      `<line x1="470" y1="140" x2="470" y2="160" stroke="#111827" stroke-width="3"/><rect x="460" y="160" width="20" height="50" fill="#e2e8f0" stroke="#111827" stroke-width="2"/>`,
      label(145, 100, 'switch (closed)'),
      label(283, 95, 'cell / battery'),
      label(367, 140, 'resistor R1'),
      label(427, 140, 'resistor R2'),
      label(300, 310, 'Expected parallel circuit: resistors have common ends across the cells.', 'middle', 12, '600'),
    );
  } else {
    parts.push(
      `<path d="M 360 270 H 520 V 110 H 280" stroke="#111827" stroke-width="3"/>`,
      `<rect x="390" y="100" width="70" height="24" fill="#e2e8f0" stroke="#111827" stroke-width="2"/>`,
      `<rect x="440" y="140" width="70" height="24" fill="#e2e8f0" stroke="#111827" stroke-width="2"/>`,
      label(145, 100, 'switch (closed)'),
      label(283, 95, 'cell / battery'),
      label(392, 90, 'resistor R1'),
      label(442, 130, 'resistor R2'),
      label(300, 310, 'Expected series circuit: one complete path, current is the same everywhere.', 'middle', 12, '600'),
    );
  }
  return svg(kind === 'series' ? 'Labelled series circuit' : 'Labelled parallel circuit', parts.join(''), 640, 340);
}

export function apparatusDiagram(kind: 'filtration' | 'distillation' | 'heating'): SvgDiagramSpec {
  if (kind === 'filtration') {
    const parts = [
      `<path d="M 200 120 L 280 300 L 360 120 Z" fill="#f8fafc" stroke="#111827" stroke-width="2"/>`,
      `<path d="M 215 140 H 345" stroke="#111827" stroke-width="5" stroke-dasharray="4 5"/>`,
      `<rect x="225" y="150" width="110" height="70" fill="#fde68a" fill-opacity="0.6" stroke="#92400e" stroke-width="1.2"/>`,
      `<path d="M 280 300 V 330" stroke="#38bdf8" stroke-width="4"/>`,
      `<rect x="240" y="325" width="120" height="35" fill="#e0f2fe" stroke="#111827" stroke-width="2"/>`,
      leader(390, 135, 335, 140), leader(420, 180, 345, 170), leader(420, 320, 360, 320), leader(100, 335, 240, 340),
      label(394, 138, 'filter funnel'), label(424, 182, 'filter paper'), label(424, 322, 'residue'), label(30, 338, 'filtrate in beaker'),
    ];
    return svg('Labelled filtration apparatus', parts.join(''), 660, 380);
  }
  if (kind === 'distillation') {
    const parts = [
      box(130, 220, 130, 100, '#e0f2fe'), label(195, 275, 'flask + mixture', 'middle', 11, '700'),
      `<path d="M 260 230 L 380 170 L 460 230" fill="none" stroke="#111827" stroke-width="6"/>`,
      `<rect x="440" y="250" width="90" height="80" fill="#e0f2fe" stroke="#111827" stroke-width="2"/>`,
      `<line x1="195" y1="290" x2="195" y2="345" stroke="#38bdf8" stroke-width="5"/>`,
      `<rect x="160" y="340" width="70" height="14" fill="#f59e0b" stroke="#92400e" stroke-width="1.2"/>`,
      leader(400, 120, 330, 195), leader(560, 275, 490, 275), leader(300, 350, 195, 345), leader(110, 250, 135, 250),
      label(404, 118, 'thermometer'), label(564, 278, 'conical flask (cooled distillate)'), label(304, 352, 'heat source'), label(24, 254, 'distilling flask'),
    ];
    return svg('Labelled simple distillation apparatus', parts.join(''), 660, 390);
  }
  const parts = [
    box(230, 180, 160, 120, '#e0f2fe'), label(310, 245, 'beaker of water', 'middle', 11, '700'),
    `<path d="M 200 300 H 420 L 390 340 H 230 Z" fill="#94a3b8" stroke="#111827" stroke-width="2"/>`,
    `<rect x="285" y="120" width="50" height="95" fill="#f8fafc" stroke="#111827" stroke-width="2"/>`,
    `<path d="M 285 120 Q 310 95 335 120" fill="none" stroke="#111827" stroke-width="2"/>`,
    `<path d="M 305 215 V 280" stroke="#f97316" stroke-width="3" stroke-dasharray="5 4"/>`,
    `<rect x="278" y="330" width="64" height="12" fill="#f59e0b" stroke="#92400e" stroke-width="1.2"/>`,
    `<circle cx="310" cy="105" r="10" fill="#e2e8f0" stroke="#111827" stroke-width="1.5"/>`,
    leader(460, 140, 345, 140), leader(470, 220, 375, 220), leader(180, 360, 278, 342), leader(480, 340, 390, 330), leader(170, 120, 290, 120),
    label(464, 142, 'delivery tube'), label(474, 222, 'test tube / boiling tube'), label(90, 362, 'heat source / Bunsen burner'), label(484, 342, 'tripod and gauze'), label(100, 122, 'thermometer / clamp'),
  ];
  return svg('Labelled heating apparatus', parts.join(''), 660, 390);
}

export function particleDiagram(state: 'solid' | 'liquid' | 'gas'): SvgDiagramSpec {
  const dots: string[] = [];
  if (state === 'solid') {
    for (let row = 0; row < 4; row += 1) for (let col = 0; col < 5; col += 1) dots.push(`<circle cx="${240 + col * 34}" cy="${130 + row * 34}" r="11" fill="#93c5fd" stroke="#1d4ed8" stroke-width="1.5"/>`);
  } else if (state === 'liquid') {
    for (let row = 0; row < 5; row += 1) for (let col = 0; col < 5; col += 1) dots.push(`<circle cx="${235 + col * 34 + (row % 2) * 12}" cy="${220 + row * 22}" r="11" fill="#93c5fd" stroke="#1d4ed8" stroke-width="1.5"/>`);
  } else {
    const positions = [[190, 130], [300, 100], [410, 140], [230, 220], [360, 250], [170, 280], [450, 270], [310, 170], [480, 150], [130, 200]];
    positions.forEach(([x, y]) => dots.push(`<circle cx="${x}" cy="${y}" r="11" fill="#93c5fd" stroke="#1d4ed8" stroke-width="1.5"/>`));
  }
  const parts = [...dots, label(320, 350, state === 'solid' ? 'Particles closely packed in a regular pattern, vibrating about fixed positions.' : state === 'liquid' ? 'Particles close but irregular, able to slide past one another.' : 'Particles far apart and randomly arranged, moving freely.', 'middle', 11, '500')];
  return svg(`Particle arrangement in a ${state}`, parts.join(''), 640, 380);
}

export function electrolysisDiagram(): SvgDiagramSpec {
  const parts = [
    box(160, 130, 300, 190, '#e0f2fe'), label(310, 155, 'electrolyte (e.g. copper sulphate solution)', 'middle', 11, '700'),
    `<line x1="220" y1="80" x2="220" y2="290" stroke="#111827" stroke-width="5"/>`,
    `<line x1="400" y1="80" x2="400" y2="290" stroke="#111827" stroke-width="5"/>`,
    `<rect x="220" y="250" width="18" height="40" fill="#fb923c" stroke="#111827" stroke-width="1.5"/>`,
    `<rect x="382" y="250" width="18" height="40" fill="#fb923c" stroke="#111827" stroke-width="1.5"/>`,
    `<path d="M 270 80 H 360" stroke="#111827" stroke-width="3"/>`,
    label(315, 65, 'd.c. power supply / battery', 'middle', 11, '700'),
    label(220, 215, 'anode (+)', 'middle', 11, '700'),
    label(400, 215, 'cathode (-)', 'middle', 11, '700'),
    label(115, 150, 'electrode', 'start', 11, '600'),
    label(115, 170, '(metal / graphite)', 'start', 11, '400'),
    label(320, 360, 'Expected electrolysis cell with labelled anode, cathode and electrolyte.', 'middle', 11, '500'),
  ];
  return svg('Labelled electrolysis apparatus', parts.join(''), 640, 380);
}

export function atomicStructureDiagram(): SvgDiagramSpec {
  const parts = [
    `<circle cx="320" cy="200" r="26" fill="#fecaca" stroke="#991b1b" stroke-width="2"/>`,
    label(320, 196, 'p+ n0', 'middle', 11, '700'),
    `<ellipse cx="320" cy="200" rx="110" ry="78" fill="none" stroke="#1d4ed8" stroke-width="2"/>`,
    `<ellipse cx="320" cy="200" rx="160" ry="112" fill="none" stroke="#1d4ed8" stroke-width="2"/>`,
    `<circle cx="210" cy="200" r="8" fill="#3b82f6"/><circle cx="430" cy="200" r="8" fill="#3b82f6"/>`,
    `<circle cx="160" cy="200" r="8" fill="#3b82f6"/><circle cx="480" cy="200" r="8" fill="#3b82f6"/>`,
    leader(460, 100, 350, 175), leader(120, 90, 205, 190), leader(150, 310, 300, 230),
    label(464, 98, 'proton / neutron in nucleus'), label(20, 86, 'electron shell / orbit'), label(70, 314, 'electron'),
    label(320, 60, 'Expected atomic structure: nucleus contains protons and neutrons; electrons occupy shells.', 'middle', 11, '500'),
  ];
  return svg('Labelled atomic structure', parts.join(''), 640, 380);
}

export function rayDiagram(kind: 'reflection' | 'refraction' | 'lens' = 'reflection'): SvgDiagramSpec {
  if (kind === 'refraction') {
    const parts = [
      `<line x1="80" y1="200" x2="560" y2="200" stroke="#111827" stroke-width="2.4"/>`,
      `<line x1="320" y1="70" x2="320" y2="330" stroke="#64748b" stroke-width="1.8" stroke-dasharray="6 5"/>`,
      `<path d="M 150 100 L 320 200 L 430 280" fill="none" stroke="#dc2626" stroke-width="2.6" marker-end="url(#r)"/>`,
      `<path d="M 150 100 L 320 200 L 380 150" fill="none" stroke="#94a3b8" stroke-width="1.6" stroke-dasharray="5 4"/>`,
      `<defs><marker id="r" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#dc2626"/></marker></defs>`,
      `<text x="335" y="130" font-family="Arial" font-size="12" fill="#111827">normal</text>`,
      `<text x="105" y="95" font-family="Arial" font-size="12" fill="#111827">incident ray</text>`,
      `<text x="440" y="292" font-family="Arial" font-size="12" fill="#111827">refracted ray</text>`,
      `<text x="115" y="205" font-family="Arial" font-size="12" fill="#111827">air</text>`,
      `<text x="115" y="250" font-family="Arial" font-size="12" fill="#111827">glass / water</text>`,
      `<text x="320" y="360" text-anchor="middle" font-family="Arial" font-size="11" fill="#111827">Expected ray diagram: ray bends towards the normal on entering a denser medium.</text>`,
    ];
    return svg('Labelled refraction ray diagram', parts.join(''), 640, 380);
  }
  if (kind === 'lens') {
    const parts = [
      `<line x1="60" y1="200" x2="580" y2="200" stroke="#111827" stroke-width="2.2" marker-end="url(#l)"/>`,
      `<ellipse cx="320" cy="200" rx="14" ry="85" fill="#e0f2fe" stroke="#1d4ed8" stroke-width="2"/>`,
      `<line x1="170" y1="200" x2="170" y2="100" stroke="#dc2626" stroke-width="2.4" marker-end="url(#l)"/>`,
      `<path d="M 170 100 L 320 200 L 470 100" fill="none" stroke="#dc2626" stroke-width="2.4" marker-end="url(#l)"/>`,
      `<line x1="100" y1="160" x2="540" y2="160" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="5 4"/>`,
      `<defs><marker id="l" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#111827"/></marker></defs>`,
      `<text x="160" y="90" font-family="Arial" font-size="12" fill="#111827">object</text>`,
      `<text x="330" y="300" font-family="Arial" font-size="12" fill="#111827">convex lens</text>`,
      `<text x="320" y="360" text-anchor="middle" font-family="Arial" font-size="11" fill="#111827">Expected ray diagram: parallel rays converge at the principal focus after passing through the lens.</text>`,
    ];
    return svg('Labelled convex lens ray diagram', parts.join(''), 640, 380);
  }
  const parts = [
    `<line x1="80" y1="280" x2="560" y2="280" stroke="#111827" stroke-width="3"/>`,
    `<line x1="320" y1="70" x2="320" y2="320" stroke="#64748b" stroke-width="1.8" stroke-dasharray="6 5"/>`,
    `<path d="M 150 110 L 320 280 L 490 110" fill="none" stroke="#dc2626" stroke-width="2.6" marker-end="url(#f)"/>`,
    `<defs><marker id="f" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#dc2626"/></marker></defs>`,
    `<text x="105" y="105" font-family="Arial" font-size="12" fill="#111827">incident ray</text>`,
    `<text x="500" y="105" font-family="Arial" font-size="12" fill="#111827">reflected ray</text>`,
    `<text x="335" y="160" font-family="Arial" font-size="12" fill="#111827">normal</text>`,
    `<text x="150" y="310" font-family="Arial" font-size="12" fill="#111827">plane mirror</text>`,
    `<text x="320" y="360" text-anchor="middle" font-family="Arial" font-size="11" fill="#111827">Expected reflection diagram: angle of incidence i equals angle of reflection r.</text>`,
  ];
  return svg('Labelled reflection ray diagram', parts.join(''), 640, 380);
}

export function heartDiagram(): SvgDiagramSpec {
  const parts = [
    `<path d="M 320 90 C 210 90 130 180 170 270 C 210 350 320 330 320 330 C 320 330 430 350 470 270 C 510 180 430 90 320 90 Z" fill="#fee2e2" stroke="#991b1b" stroke-width="2.6"/>`,
    `<path d="M 320 120 V 300" stroke="#991b1b" stroke-width="2" stroke-dasharray="6 4"/>`,
    `<rect x="270" y="130" width="38" height="70" rx="8" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="1.6"/>`,
    `<rect x="332" y="130" width="38" height="70" rx="8" fill="#fecaca" stroke="#b91c1c" stroke-width="1.6"/>`,
    `<rect x="262" y="220" width="42" height="75" rx="8" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="1.6"/>`,
    `<rect x="336" y="220" width="42" height="75" rx="8" fill="#fecaca" stroke="#b91c1c" stroke-width="1.6"/>`,
    leader(160, 105, 275, 145), leader(480, 105, 365, 145), leader(150, 255, 262, 250), leader(490, 255, 378, 250),
    leader(540, 165, 470, 165), leader(100, 165, 170, 165),
    label(50, 108, 'right atrium'), label(486, 102, 'left atrium'), label(35, 258, 'right ventricle'), label(496, 258, 'left ventricle'),
    label(545, 168, 'pulmonary artery / aorta'), label(40, 168, 'vena cava'),
    label(320, 370, 'Expected heart diagram: label chambers, valves, aorta, pulmonary artery and vena cava.', 'middle', 11, '500'),
  ];
  return svg('Labelled external/internal structure of the heart', parts.join(''), 680, 390);
}
