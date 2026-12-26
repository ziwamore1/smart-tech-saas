import type { IdCardDesign, IdElement } from './types';

export type CardTheme = {
  id: string;
  name: string;
  swatch: string;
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
};

export const CARD_THEMES: CardTheme[] = [
  { id: 'navy', name: 'Campus Navy', swatch: '#124a78', deep: '#0b2c50', primary: '#124a78', soft: '#1c6396', accent: '#e8b95f', surface: '#ffffff', tint: '#f1f6fb', ink: '#10243e', muted: '#5a7189', line: '#d8e4ef', onDark: '#ffffff', onDarkMuted: '#a9c6e1' },
  { id: 'emerald', name: 'Emerald', swatch: '#0f6b52', deep: '#083f31', primary: '#0f6b52', soft: '#16876a', accent: '#e2b457', surface: '#ffffff', tint: '#f0f8f4', ink: '#0f2d25', muted: '#587368', line: '#d3e6dd', onDark: '#ffffff', onDarkMuted: '#a7d3c2' },
  { id: 'burgundy', name: 'Burgundy', swatch: '#7a2137', deep: '#4b1322', primary: '#7a2137', soft: '#9a3350', accent: '#e4b45a', surface: '#ffffff', tint: '#fbf3f5', ink: '#331119', muted: '#7a5a63', line: '#ecd6db', onDark: '#ffffff', onDarkMuted: '#e6b8c2' },
  { id: 'royal-purple', name: 'Royal Purple', swatch: '#4b2f9f', deep: '#2c1d5e', primary: '#4b2f9f', soft: '#6a4bc4', accent: '#f0a93b', surface: '#ffffff', tint: '#f5f2fc', ink: '#221842', muted: '#6a6285', line: '#e0d9f2', onDark: '#ffffff', onDarkMuted: '#c5b8ee' },
  { id: 'ocean-teal', name: 'Ocean Teal', swatch: '#0a677a', deep: '#06424f', primary: '#0a677a', soft: '#12889f', accent: '#f2b94b', surface: '#ffffff', tint: '#eef8fa', ink: '#0c2e37', muted: '#5a7680', line: '#d2e6eb', onDark: '#ffffff', onDarkMuted: '#a8d4de' },
  { id: 'coral', name: 'Coral Sunset', swatch: '#b93a4b', deep: '#7a2330', primary: '#b93a4b', soft: '#d95868', accent: '#1f7a8c', surface: '#ffffff', tint: '#fdf1f2', ink: '#3a141a', muted: '#7b5a60', line: '#f0d6d9', onDark: '#ffffff', onDarkMuted: '#f2c3c8' },
  { id: 'midnight-gold', name: 'Midnight Gold', swatch: '#252b3b', deep: '#12151d', primary: '#252b3b', soft: '#39435c', accent: '#d4af37', surface: '#ffffff', tint: '#f5f4f0', ink: '#151821', muted: '#6b6f7c', line: '#e3e1da', onDark: '#ffffff', onDarkMuted: '#b9b6a8' },
  { id: 'indigo', name: 'Indigo', swatch: '#4338ca', deep: '#1e1b4b', primary: '#4338ca', soft: '#6d63e6', accent: '#f59e0b', surface: '#ffffff', tint: '#f2f3fd', ink: '#1c1a3a', muted: '#646289', line: '#dcdcf5', onDark: '#ffffff', onDarkMuted: '#c7c4f2' },
  { id: 'forest', name: 'Forest', swatch: '#2f5d3a', deep: '#1c3320', primary: '#2f5d3a', soft: '#4a7d55', accent: '#d9a441', surface: '#ffffff', tint: '#f2f7f1', ink: '#18291c', muted: '#5d6f60', line: '#d8e5d6', onDark: '#ffffff', onDarkMuted: '#b9d1bd' },
  { id: 'maroon', name: 'Maroon Heritage', swatch: '#6d1a2a', deep: '#3f0e18', primary: '#6d1a2a', soft: '#8f2f42', accent: '#e0b45c', surface: '#ffffff', tint: '#fbf2f3', ink: '#2c0c13', muted: '#785a60', line: '#ecd7da', onDark: '#ffffff', onDarkMuted: '#e5b9c1' },
  { id: 'lilac', name: 'Lilac', swatch: '#6d3fc0', deep: '#3b1d6e', primary: '#6d3fc0', soft: '#8d63dd', accent: '#f472b6', surface: '#ffffff', tint: '#f8f3fd', ink: '#271445', muted: '#6c6085', line: '#e6daf5', onDark: '#ffffff', onDarkMuted: '#d5c4f0' },
  { id: 'graphite', name: 'Graphite', swatch: '#374151', deep: '#111827', primary: '#374151', soft: '#6b7280', accent: '#9ca3af', surface: '#ffffff', tint: '#f6f7f9', ink: '#111827', muted: '#6b7280', line: '#dfe3e8', onDark: '#ffffff', onDarkMuted: '#cbd5e1' },
];

type Rgb = { r: number; g: number; b: number };

function parseColor(value: string): Rgb | null {
  if (typeof value !== 'string') return null;
  let hex = value.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(hex)) hex = hex.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null;
  return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16) };
}

function toHex({ r, g, b }: Rgb): string {
  const part = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return { r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k };
}

function luma(c: Rgb): number {
  return (c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722) / 255;
}

function chroma(c: Rgb): number {
  return (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255;
}

function hue(c: Rgb): number {
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

type ColorStat = { color: string; rgb: Rgb; weight: number; luma: number; chroma: number; hue: number };

type Anchors = { primary: ColorStat | null; accent: ColorStat | null };

function collectColors(design: IdCardDesign): Map<string, ColorStat> {
  const stats = new Map<string, ColorStat>();
  const add = (color: string | undefined, weight: number) => {
    if (!color) return;
    const rgb = parseColor(color);
    if (!rgb) return;
    const key = toHex(rgb);
    const existing = stats.get(key);
    if (existing) existing.weight += weight;
    else stats.set(key, { color: key, rgb, weight, luma: luma(rgb), chroma: chroma(rgb), hue: hue(rgb) });
  };
  const cardArea = design.card.widthMm * design.card.heightMm;
  add(design.card.background, 4);
  for (const side of ['front', 'back'] as const) {
    for (const element of design[side].elements) {
      if (element.type === 'shape') {
        const areaRatio = (element.width * element.height) / Math.max(cardArea, 1);
        const areaWeight = Math.min(6, areaRatio * 10);
        add(element.fill, 2 + areaWeight);
        if (element.stroke && element.stroke.toLowerCase() !== element.fill.toLowerCase()) add(element.stroke, 0.5);
      } else if (element.type === 'text') {
        add(element.color, 0.6);
      } else if (element.type === 'image') {
        add(element.borderColor, 0.4);
      } else if (element.type === 'qr') {
        add(element.foreground, 1.5);
        add(element.background, 0.1);
      }
    }
  }
  return stats;
}

function findAnchors(stats: Map<string, ColorStat>): Anchors {
  const candidates = [...stats.values()].filter((stat) => stat.chroma >= 0.12 && stat.luma <= 0.86 && stat.luma >= 0.05);
  type Cluster = { hue: number; weight: number; lumaWeighted: number; members: ColorStat[] };
  const clusters: Cluster[] = [];
  for (const stat of candidates.sort((a, b) => b.weight - a.weight)) {
    const match = clusters.find((cluster) => hueDistance(cluster.hue, stat.hue) <= 28);
    if (match) {
      const total = match.weight + stat.weight;
      match.hue = (match.hue * match.weight + stat.hue * stat.weight) / Math.max(total, 0.001);
      match.lumaWeighted = (match.lumaWeighted * match.weight + stat.luma * stat.weight) / Math.max(total, 0.001);
      match.weight = total;
      match.members.push(stat);
    } else {
      clusters.push({ hue: stat.hue, weight: stat.weight, lumaWeighted: stat.luma, members: [stat] });
    }
  }
  clusters.sort((a, b) => b.weight - a.weight);
  const primaryCluster = clusters.find((cluster) => cluster.lumaWeighted < 0.62) ?? clusters[0] ?? null;
  const accentCluster = primaryCluster
    ? clusters.find((cluster) => cluster !== primaryCluster && hueDistance(cluster.hue, primaryCluster.hue) > 32) ?? null
    : null;
  const toStat = (cluster: Cluster | null): ColorStat | null => {
    if (!cluster) return null;
    const dominant = [...cluster.members].sort((a, b) => b.weight - a.weight)[0];
    return { ...dominant, weight: cluster.weight };
  };
  return { primary: toStat(primaryCluster), accent: toStat(accentCluster) };
}

function mapColor(color: string, anchors: Anchors, theme: CardTheme): string {
  const rgb = parseColor(color);
  if (!rgb) return color;
  const l = luma(rgb);
  const c = chroma(rgb);
  const hasAnchors = Boolean(anchors.primary);
  const white: Rgb = { r: 255, g: 255, b: 255 };
  const surface = parseColor(theme.surface) ?? white;
  const line = parseColor(theme.line) ?? white;
  const ink = parseColor(theme.ink) ?? { r: 17, g: 24, b: 39 };
  const muted = parseColor(theme.muted) ?? ink;
  const tint = parseColor(theme.tint) ?? surface;
  const deep = parseColor(theme.deep) ?? ink;
  const primary = parseColor(theme.primary) ?? ink;
  const accent = parseColor(theme.accent) ?? primary;

  if (c < 0.11) {
    if (l > 0.975) return toHex(surface);
    if (l > 0.94) return toHex(c > 0.015 ? tint : surface);
    if (l > 0.76) return toHex(line);
    if (l > 0.52) return toHex(accent);
    if (!hasAnchors && l > 0.2) return toHex(primary);
    if (l > 0.3) return toHex(muted);
    return toHex(ink);
  }

  if (!anchors.primary) {
    if (l > 0.86) return toHex(line);
    if (l > 0.55) return toHex(accent);
    if (l > 0.3) return toHex(primary);
    return toHex(ink);
  }

  const h = hue(rgb);
  const useAccent = anchors.accent ? hueDistance(h, anchors.accent.hue) < hueDistance(h, anchors.primary.hue) : false;
  const anchor = useAccent ? anchors.accent! : anchors.primary;
  const base = useAccent ? accent : primary;
  if (l < anchor.luma - 0.02) {
    const t = Math.min(1, (anchor.luma - l) / 0.1);
    return toHex(mix(base, deep, t));
  }
  const span = Math.max(1 - anchor.luma, 0.2);
  const t = Math.max(0, Math.min(1, (l - anchor.luma) / span)) * 0.9;
  return toHex(mix(base, white, t));
}

export function recolorDesign(design: IdCardDesign, theme: CardTheme): IdCardDesign {
  const next: IdCardDesign = structuredClone(design);
  const stats = collectColors(design);
  const anchors = findAnchors(stats);
  const map = (color: string) => mapColor(color, anchors, theme);
  next.card.background = map(design.card.background);
  for (const side of ['front', 'back'] as const) {
    next[side].elements = next[side].elements.map((element) => mapElement(element, map));
  }
  return next;
}

function mapElement(element: IdElement, map: (color: string) => string): IdElement {
  if (element.type === 'text') return { ...element, color: map(element.color) };
  if (element.type === 'image') return { ...element, borderColor: map(element.borderColor) };
  if (element.type === 'qr') return { ...element, foreground: map(element.foreground), background: map(element.background) };
  if (element.type === 'shape') {
    const fill = map(element.fill);
    const stroke = element.stroke.toLowerCase() === element.fill.toLowerCase() ? fill : map(element.stroke);
    return {
      ...element,
      fill,
      stroke,
      cornerRadius: element.shape === 'circle' ? 0 : element.cornerRadius,
      rotation: element.rotation,
      locked: element.locked,
      visible: element.visible,
    };
  }
  return element;
}
