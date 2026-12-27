import type { IdCardDesign } from './id-card.types';
import { PALETTES } from './starter-kit';
import { landscapeCrest } from './starter-layout-landscape-crest';
import { landscapeMinimal } from './starter-layout-landscape-minimal';
import { landscapeModern } from './starter-layout-landscape-modern';
import { landscapeWave } from './starter-layout-landscape-wave';
import { portraitCrest } from './starter-layout-portrait-crest';
import { portraitModern } from './starter-layout-portrait-modern';

export const STARTER_TEMPLATE_VERSION = 4;

export const LEGACY_STARTER_ALIASES: Record<string, string> = {
  '01 Professional Blue Landscape Front+Back': '01 Campus Crest - Navy',
  'Professional Blue Landscape': '01 Campus Crest - Navy',
  '02 Modern Minimal Portrait': '13 Portrait Indigo Modern',
  '03 School Crest Classic Portrait': '10 Portrait Crest - Navy',
  '04 Bold Header Landscape': '06 Ocean Teal - Modern',
  '05 Photo Left Landscape': '07 Coral Sunset - Modern',
  '06 Low-Ink Simple Front Only': '08 Indigo Minimal',
};

export function findStarterTemplate(name: string): StarterTemplate | undefined {
  const targetName = LEGACY_STARTER_ALIASES[name] ?? name;
  return STARTER_TEMPLATES.find((item) => item.name === targetName);
}

export type StarterTemplate = {
  name: string;
  description: string;
  orientation: 'LANDSCAPE' | 'PORTRAIT';
  isDefault: boolean;
  starterVersion: number;
  designJson: IdCardDesign;
};

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    name: '01 Campus Crest - Navy',
    description: 'Reference-inspired navy crest card with photo, QR verification, guardian emergency block and barcode reverse.',
    orientation: 'LANDSCAPE',
    isDefault: true,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeCrest(PALETTES.navy),
  },
  {
    name: '02 Emerald Scholar - Crest',
    description: 'Deep emerald campus crest with gold accents, ideal for senior secondary schools and colleges.',
    orientation: 'LANDSCAPE',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeCrest(PALETTES.emerald),
  },
  {
    name: '03 Burgundy Prefect - Crest',
    description: 'Prestigious burgundy and gold layout for prefects, leadership teams and heritage institutions.',
    orientation: 'LANDSCAPE',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeCrest(PALETTES.burgundy),
  },
  {
    name: '04 Midnight Gold - Crest',
    description: 'Premium black and gold identity card with a clean white reverse for formal campus environments.',
    orientation: 'LANDSCAPE',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeCrest(PALETTES.midnight),
  },
  {
    name: '05 Royal Purple - Modern',
    description: 'Light modern card with a bold purple sidebar, amber accent and crisp information grid.',
    orientation: 'LANDSCAPE',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeModern(PALETTES.purple),
  },
  {
    name: '06 Ocean Teal - Modern',
    description: 'Fresh teal sidebar layout with bright amber highlights and scannable student data.',
    orientation: 'LANDSCAPE',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeModern(PALETTES.teal),
  },
  {
    name: '07 Coral Sunset - Modern',
    description: 'Warm coral sidebar paired with a deep teal accent for energetic, friendly schools.',
    orientation: 'LANDSCAPE',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeModern(PALETTES.coral),
  },
  {
    name: '08 Indigo Minimal',
    description: 'Low-ink white layout with indigo typography and a clean verification QR. Great for everyday printing.',
    orientation: 'LANDSCAPE',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeMinimal(PALETTES.indigo),
  },
  {
    name: '09 Monochrome Ink-Saver',
    description: 'Budget-friendly monochrome card that keeps full front and back information on plain paper.',
    orientation: 'LANDSCAPE',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeMinimal(PALETTES.monochrome),
  },
  {
    name: '10 Portrait Crest - Navy',
    description: 'Vertical navy crest card with centred photo, prominent name and QR verification panel.',
    orientation: 'PORTRAIT',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: portraitCrest(PALETTES.navy),
  },
  {
    name: '11 Portrait Emerald - Crest',
    description: 'Vertical emerald and gold crest layout for lanyards, wallets and badge holders.',
    orientation: 'PORTRAIT',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: portraitCrest(PALETTES.emerald),
  },
  {
    name: '12 Portrait Maroon Heritage',
    description: 'Classic maroon heritage portrait card with gold detailing and a full reverse information panel.',
    orientation: 'PORTRAIT',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: portraitCrest(PALETTES.maroon),
  },
  {
    name: '13 Portrait Indigo Modern',
    description: 'Modern indigo header portrait card with a photo-led hero section and clear data columns.',
    orientation: 'PORTRAIT',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: portraitModern(PALETTES.indigo),
  },
  {
    name: '14 Portrait Lilac Future',
    description: 'Bright lilac and pink portrait card for creative, modern and future-focused campuses.',
    orientation: 'PORTRAIT',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: portraitModern(PALETTES.lilac),
  },
  {
    name: '15 Zambia Wave - National',
    description: 'White-space wave layout using Zambia-inspired green, red and orange accents with a clean official front and reverse.',
    orientation: 'LANDSCAPE',
    isDefault: false,
    starterVersion: STARTER_TEMPLATE_VERSION,
    designJson: landscapeWave(PALETTES.zambia),
  },
];
