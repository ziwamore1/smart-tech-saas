import type { IdCardDesign } from './id-card.types';

export type IdElement = IdCardDesign['front']['elements'][number];
type TypedElement<T extends string> = Omit<Extract<IdElement, { type?: T }>, 'type'> & { type: T };
type TextElement = TypedElement<'text'>;
type ShapeElement = TypedElement<'shape'>;
type ImageElement = TypedElement<'image'>;
type QrElement = TypedElement<'qr'>;
type BarcodeElement = TypedElement<'barcode'>;
export type Align = 'left' | 'center' | 'right';
export type Orientation = 'landscape' | 'portrait';

export type Palette = {
  deep: string;
  primary: string;
  soft: string;
  accent: string;
  surface: string;
  tint: string;
  ink: string;
  muted: string;
  line: string;
  onDark: string;
  onDarkMuted: string;
  band: string;
};

export type TextOptions = {
  binding?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  align?: Align;
  fontFamily?: string;
  zIndex?: number;
};

const round = (value: number) => Math.round(value * 100) / 100;

const base = (id: string, x: number, y: number, width: number, height: number, zIndex: number) => ({
  id,
  x: round(x),
  y: round(y),
  width: round(width),
  height: round(height),
  rotation: 0,
  zIndex,
  locked: false,
  visible: true,
});

export const shape = (
  id: string,
  kind: ShapeElement['shape'],
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  zIndex = 1,
  options: { stroke?: string; strokeWidth?: number; cornerRadius?: number } = {},
): ShapeElement => ({
  ...base(id, x, y, width, height, zIndex),
  type: 'shape',
  shape: kind,
  fill,
  stroke: options.stroke ?? fill,
  strokeWidth: options.strokeWidth ?? 0,
  cornerRadius: options.cornerRadius ?? 0,
});

export const line = (id: string, x: number, y: number, width: number, stroke: string, strokeWidth = 0.22): ShapeElement =>
  shape(id, 'line', x, y, width, 0.06, stroke, 4, { stroke, strokeWidth });

export const text = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  content: string,
  options: TextOptions = {},
): TextElement => ({
  ...base(id, x, y, width, height, options.zIndex ?? 4),
  type: 'text',
  text: content,
  ...(options.binding ? { binding: options.binding } : {}),
  fontFamily: options.fontFamily ?? 'Arial',
  fontSize: options.fontSize ?? 2,
  fontWeight: options.fontWeight ?? 600,
  color: options.color ?? '#10243e',
  align: options.align ?? 'left',
});

export const image = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
   binding: NonNullable<ImageElement['binding']>,
  options: { shape?: ImageElement['shape']; borderColor?: string; borderWidth?: number; zIndex?: number } = {},
): ImageElement => ({
  ...base(id, x, y, width, height, options.zIndex ?? 4),
  type: 'image',
  src: '',
  binding,
  shape: options.shape ?? 'rounded',
  borderWidth: options.borderWidth ?? 0.45,
  borderColor: options.borderColor ?? '#ffffff',
});

export const qr = (
  id: string,
  x: number,
  y: number,
  size: number,
  foreground: string,
  background: string,
  zIndex = 5,
): QrElement => ({
  ...base(id, x, y, size, size, zIndex),
  type: 'qr',
  binding: 'student.verificationUrl',
  foreground,
  background,
});

export const barcode = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  zIndex = 4,
): BarcodeElement => ({
  ...base(id, x, y, width, height, zIndex),
  type: 'barcode',
  binding: 'student.idNumber',
  format: 'code128',
  showText: true,
});

export const design = (
  orientation: Orientation,
  background: string,
  front: IdElement[],
  back: IdElement[],
): IdCardDesign => ({
  version: 1,
  card: {
    widthMm: orientation === 'landscape' ? 85.6 : 53.98,
    heightMm: orientation === 'landscape' ? 53.98 : 85.6,
    orientation,
    background,
  },
  front: { elements: front },
  back: { elements: back },
});

export const PALETTES = {
  navy: {
    deep: '#0b2c50', primary: '#124a78', soft: '#1c6396', accent: '#e8b95f',
    surface: '#ffffff', tint: '#f1f6fb', ink: '#10243e', muted: '#5a7189', line: '#d8e4ef',
    onDark: '#ffffff', onDarkMuted: '#a9c6e1', band: '#082038',
  },
  emerald: {
    deep: '#083f31', primary: '#0f6b52', soft: '#16876a', accent: '#e2b457',
    surface: '#ffffff', tint: '#f0f8f4', ink: '#0f2d25', muted: '#587368', line: '#d3e6dd',
    onDark: '#ffffff', onDarkMuted: '#a7d3c2', band: '#052c22',
  },
  burgundy: {
    deep: '#4b1322', primary: '#7a2137', soft: '#9a3350', accent: '#e4b45a',
    surface: '#ffffff', tint: '#fbf3f5', ink: '#331119', muted: '#7a5a63', line: '#ecd6db',
    onDark: '#ffffff', onDarkMuted: '#e6b8c2', band: '#360d18',
  },
  midnight: {
    deep: '#12151d', primary: '#252b3b', soft: '#39435c', accent: '#d4af37',
    surface: '#ffffff', tint: '#f5f4f0', ink: '#151821', muted: '#6b6f7c', line: '#e3e1da',
    onDark: '#ffffff', onDarkMuted: '#b9b6a8', band: '#0a0c12',
  },
  purple: {
    deep: '#2c1d5e', primary: '#4b2f9f', soft: '#6a4bc4', accent: '#f0a93b',
    surface: '#ffffff', tint: '#f5f2fc', ink: '#221842', muted: '#6a6285', line: '#e0d9f2',
    onDark: '#ffffff', onDarkMuted: '#c5b8ee', band: '#201447',
  },
  teal: {
    deep: '#06424f', primary: '#0a677a', soft: '#12889f', accent: '#f2b94b',
    surface: '#ffffff', tint: '#eef8fa', ink: '#0c2e37', muted: '#5a7680', line: '#d2e6eb',
    onDark: '#ffffff', onDarkMuted: '#a8d4de', band: '#04323c',
  },
  coral: {
    deep: '#7a2330', primary: '#b93a4b', soft: '#d95868', accent: '#1f7a8c',
    surface: '#ffffff', tint: '#fdf1f2', ink: '#3a141a', muted: '#7b5a60', line: '#f0d6d9',
    onDark: '#ffffff', onDarkMuted: '#f2c3c8', band: '#5e1a25',
  },
  indigo: {
    deep: '#1e1b4b', primary: '#4338ca', soft: '#6d63e6', accent: '#f59e0b',
    surface: '#ffffff', tint: '#f2f3fd', ink: '#1c1a3a', muted: '#646289', line: '#dcdcf5',
    onDark: '#ffffff', onDarkMuted: '#c7c4f2', band: '#15133a',
  },
  monochrome: {
    deep: '#111827', primary: '#374151', soft: '#6b7280', accent: '#9ca3af',
    surface: '#ffffff', tint: '#f6f7f9', ink: '#111827', muted: '#6b7280', line: '#dfe3e8',
    onDark: '#ffffff', onDarkMuted: '#cbd5e1', band: '#0b1220',
  },
  maroon: {
    deep: '#3f0e18', primary: '#6d1a2a', soft: '#8f2f42', accent: '#e0b45c',
    surface: '#ffffff', tint: '#fbf2f3', ink: '#2c0c13', muted: '#785a60', line: '#ecd7da',
    onDark: '#ffffff', onDarkMuted: '#e5b9c1', band: '#2d0911',
  },
  lilac: {
    deep: '#3b1d6e', primary: '#6d3fc0', soft: '#8d63dd', accent: '#f472b6',
    surface: '#ffffff', tint: '#f8f3fd', ink: '#271445', muted: '#6c6085', line: '#e6daf5',
    onDark: '#ffffff', onDarkMuted: '#d5c4f0', band: '#2b1452',
  },
  zambia: {
    deep: '#0b4d2b', primary: '#16834b', soft: '#2ba866', accent: '#e58a16',
    surface: '#ffffff', tint: '#f5faf7', ink: '#10231a', muted: '#5c7065', line: '#d8e8dd',
    onDark: '#ffffff', onDarkMuted: '#c7e7d2', band: '#b42318',
  },
} satisfies Record<string, Palette>;
