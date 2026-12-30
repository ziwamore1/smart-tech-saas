'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { stampEngineApi } from '@/lib/api';

type ShapeType = 'circle' | 'rectangle' | 'square' | 'oval';

type ShapeKind =
  | 'triangle' | 'pentagon' | 'hexagon' | 'octagon'
  | 'star' | 'star-4' | 'star-5' | 'star-6' | 'star-8'
  | 'diamond' | 'cross' | 'shield' | 'heart' | 'arrow'
  | 'rounded-rect' | 'square' | 'circle' | 'oval'
  | 'parallelogram' | 'trapezoid' | 'flag';

interface LayerDraft {
  id: string;
  type: 'curved-text' | 'text' | 'image' | 'shape' | 'date' | 'serial' | 'verification-marker';
  name: string;
  enabled: boolean;
  content?: string;
  x: number; y: number; rotation: number; opacity: number; zIndex: number;
  fontFamily: string; fontSize: number; fontWeight: string; letterSpacing: number; color: string;
  curveRadius?: number; startAngle?: number; endAngle?: number;
  curveCenterX?: number; curveCenterY?: number;
  autoFit?: boolean;
  separator?: string;
  direction?: 'horizontal' | 'vertical';
  assetId?: string; width?: number; height?: number;
  showTime?: boolean; label?: string;
  shape?: ShapeKind;
  size?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  rx?: number;
  innerRatio?: number;
  tint?: 'none' | 'fill' | 'multiply';
}

type ResizeHandle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

const SHAPE_OPTIONS: { value: ShapeKind; label: string }[] = [
  { value: 'shield', label: 'Shield (crest)' },
  { value: 'hexagon', label: 'Hexagon' },
  { value: 'octagon', label: 'Octagon' },
  { value: 'pentagon', label: 'Pentagon' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'star', label: 'Star (5)' },
  { value: 'star-4', label: 'Star (4)' },
  { value: 'star-6', label: 'Star (6)' },
  { value: 'star-8', label: 'Star (8)' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'cross', label: 'Cross' },
  { value: 'heart', label: 'Heart' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'rounded-rect', label: 'Rounded box' },
  { value: 'square', label: 'Square' },
  { value: 'circle', label: 'Circle' },
  { value: 'oval', label: 'Oval' },
  { value: 'parallelogram', label: 'Parallelogram' },
  { value: 'trapezoid', label: 'Trapezoid' },
  { value: 'flag', label: 'Banner / pennant' },
];

interface TemplateRow {
  id: string; name: string; status: string; version: number; isDefault: boolean; updatedAt: string;
}

const uid = () => Math.random().toString(36).slice(2, 10);
const CANVAS = 600;

/**
 * Calculate the maximum font size that fits the full text on a curved arc.
 * Uses the SVG arc length and a per-character width estimate that accounts
 * for font family, weight and letter-spacing.
 */
function fitCurvedTextToArc(
  content: string,
  fontSize: number,
  letterSpacing: number,
  fontFamily: string,
  fontWeight: string,
  curveRadius: number,
  startAngle: number,
  endAngle: number,
): number {
  if (!content) return fontSize;
  const arcLength = curveRadius * Math.abs(endAngle - startAngle) * (Math.PI / 180);
  // Character width factor: bold serif is widest, sans is slightly narrower
  const isSerif = fontFamily.toLowerCase().includes('serif');
  const isBold = fontWeight === 'bold';
  const charWidthFactor = isSerif ? (isBold ? 0.60 : 0.55) : (isBold ? 0.54 : 0.50);
  const charCount = content.length;
  // Total text width = sum of (charWidth * fontSize) + (charCount - 1) * letterSpacing
  const textWidth = charCount * charWidthFactor * fontSize + (charCount - 1) * letterSpacing;
  if (textWidth <= arcLength) return fontSize; // already fits
  // Solve for the font size that makes textWidth == arcLength
  const optimal = (arcLength - (charCount - 1) * letterSpacing) / (charCount * charWidthFactor);
  return Math.max(8, Math.floor(optimal));
}

const defaultLayers = (): LayerDraft[] => ([
  { id: uid(), type: 'curved-text', name: 'Top arc — institution name', enabled: true, content: 'INSTITUTION NAME', x: 300, y: 120, rotation: 0, opacity: 1, zIndex: 10, fontFamily: 'serif', fontSize: 40, fontWeight: 'bold', letterSpacing: 4, color: '#123456', curveRadius: 225, startAngle: -155, endAngle: -25 },
  { id: uid(), type: 'curved-text', name: 'Bottom arc — motto / office', enabled: true, content: 'OFFICIAL DOCUMENT', x: 300, y: 480, rotation: 0, opacity: 1, zIndex: 11, fontFamily: 'serif', fontSize: 30, fontWeight: 'bold', letterSpacing: 3, color: '#123456', curveRadius: 235, startAngle: 150, endAngle: 30 },
  { id: uid(), type: 'image', name: 'Center logo / emblem', enabled: false, x: 300, y: 255, rotation: 0, opacity: 1, zIndex: 20, fontFamily: 'serif', fontSize: 12, fontWeight: 'normal', letterSpacing: 0, color: '#123456', assetId: '', width: 130, height: 130 },
  { id: uid(), type: 'text', name: 'Department', enabled: true, content: 'DEPARTMENT OF EDUCATION', x: 300, y: 385, rotation: 0, opacity: 1, zIndex: 30, fontFamily: 'sans-serif', fontSize: 16, fontWeight: 'bold', letterSpacing: 2, color: '#1e3a5f' },
  { id: uid(), type: 'date', name: 'Stamp date (+ time)', enabled: true, label: 'DIGITALLY STAMPED', showTime: true, x: 300, y: 425, rotation: 0, opacity: 1, zIndex: 31, fontFamily: 'serif', fontSize: 14, fontWeight: 'bold', letterSpacing: 1, color: '#111827' },
  { id: uid(), type: 'serial', name: 'Serial number', enabled: true, label: '', x: 300, y: 458, rotation: 0, opacity: 1, zIndex: 32, fontFamily: 'monospace', fontSize: 13, fontWeight: 'bold', letterSpacing: 1, color: '#374151' },
  { id: uid(), type: 'verification-marker', name: 'Verification check', enabled: false, x: 300, y: 520, rotation: 0, opacity: 1, zIndex: 33, fontFamily: 'sans-serif', fontSize: 11, fontWeight: 'bold', letterSpacing: 1, color: '#15803d', label: 'VERIFIED DIGITALLY', width: 34, height: 34 },
]);

const rectangularStampLayers = (): LayerDraft[] => ([
  { id: uid(), type: 'text', name: 'Institution name', enabled: true, content: 'INSTITUTION NAME', x: 300, y: 100, rotation: 0, opacity: 1, zIndex: 10, fontFamily: 'serif', fontSize: 24, fontWeight: 'bold', letterSpacing: 3, color: '#123456', direction: 'horizontal' },
  { id: uid(), type: 'image', name: 'Left logo', enabled: false, x: 145, y: 280, rotation: 0, opacity: 1, zIndex: 15, fontFamily: 'serif', fontSize: 12, fontWeight: 'normal', letterSpacing: 0, color: '#123456', assetId: '', width: 70, height: 70 },
  { id: uid(), type: 'image', name: 'Right logo', enabled: false, x: 455, y: 280, rotation: 0, opacity: 1, zIndex: 16, fontFamily: 'serif', fontSize: 12, fontWeight: 'normal', letterSpacing: 0, color: '#123456', assetId: '', width: 70, height: 70 },
  { id: uid(), type: 'date', name: 'Stamp date (+ time)', enabled: true, label: 'DIGITALLY STAMPED', showTime: true, x: 300, y: 290, rotation: 0, opacity: 1, zIndex: 20, fontFamily: 'serif', fontSize: 13, fontWeight: 'bold', letterSpacing: 1, color: '#111827' },
  { id: uid(), type: 'text', name: 'Department', enabled: true, content: 'DEPARTMENT OF EDUCATION', x: 300, y: 420, rotation: 0, opacity: 1, zIndex: 30, fontFamily: 'sans-serif', fontSize: 14, fontWeight: 'bold', letterSpacing: 2, color: '#1e3a5f', direction: 'horizontal' },
  { id: uid(), type: 'text', name: 'Address', enabled: true, content: 'P.O. Box 1234, City', x: 300, y: 450, rotation: 0, opacity: 1, zIndex: 31, fontFamily: 'sans-serif', fontSize: 11, fontWeight: 'normal', letterSpacing: 1, color: '#4b5563', direction: 'horizontal' },
  { id: uid(), type: 'serial', name: 'Serial number', enabled: true, label: '', x: 300, y: 475, rotation: 0, opacity: 1, zIndex: 32, fontFamily: 'monospace', fontSize: 11, fontWeight: 'bold', letterSpacing: 1, color: '#374151' },
]);

const squareStampLayers = (): LayerDraft[] => ([
  { id: uid(), type: 'text', name: 'Institution name', enabled: true, content: 'INSTITUTION NAME', x: 300, y: 90, rotation: 0, opacity: 1, zIndex: 10, fontFamily: 'serif', fontSize: 22, fontWeight: 'bold', letterSpacing: 3, color: '#123456', direction: 'horizontal' },
  { id: uid(), type: 'image', name: 'Left logo', enabled: false, x: 145, y: 300, rotation: 0, opacity: 1, zIndex: 15, fontFamily: 'serif', fontSize: 12, fontWeight: 'normal', letterSpacing: 0, color: '#123456', assetId: '', width: 65, height: 65 },
  { id: uid(), type: 'image', name: 'Right logo', enabled: false, x: 455, y: 300, rotation: 0, opacity: 1, zIndex: 16, fontFamily: 'serif', fontSize: 12, fontWeight: 'normal', letterSpacing: 0, color: '#123456', assetId: '', width: 65, height: 65 },
  { id: uid(), type: 'date', name: 'Stamp date (+ time)', enabled: true, label: 'DIGITALLY STAMPED', showTime: true, x: 300, y: 310, rotation: 0, opacity: 1, zIndex: 20, fontFamily: 'serif', fontSize: 13, fontWeight: 'bold', letterSpacing: 1, color: '#111827' },
  { id: uid(), type: 'text', name: 'Department', enabled: true, content: 'DEPARTMENT OF EDUCATION', x: 300, y: 440, rotation: 0, opacity: 1, zIndex: 30, fontFamily: 'sans-serif', fontSize: 14, fontWeight: 'bold', letterSpacing: 2, color: '#1e3a5f', direction: 'horizontal' },
  { id: uid(), type: 'text', name: 'Address', enabled: true, content: 'P.O. Box 1234, City', x: 300, y: 470, rotation: 0, opacity: 1, zIndex: 31, fontFamily: 'sans-serif', fontSize: 11, fontWeight: 'normal', letterSpacing: 1, color: '#4b5563', direction: 'horizontal' },
  { id: uid(), type: 'serial', name: 'Serial number', enabled: true, label: '', x: 300, y: 495, rotation: 0, opacity: 1, zIndex: 32, fontFamily: 'monospace', fontSize: 11, fontWeight: 'bold', letterSpacing: 1, color: '#374151' },
]);

const ovalStampLayers = (): LayerDraft[] => ([
  { id: uid(), type: 'curved-text', name: 'Top arc — institution name', enabled: true, content: 'INSTITUTION NAME', x: 300, y: 110, rotation: 0, opacity: 1, zIndex: 10, fontFamily: 'serif', fontSize: 32, fontWeight: 'bold', letterSpacing: 4, color: '#123456', curveRadius: 230, startAngle: -150, endAngle: -30 },
  { id: uid(), type: 'image', name: 'Left logo', enabled: false, x: 130, y: 300, rotation: 0, opacity: 1, zIndex: 15, fontFamily: 'serif', fontSize: 12, fontWeight: 'normal', letterSpacing: 0, color: '#123456', assetId: '', width: 60, height: 60 },
  { id: uid(), type: 'image', name: 'Right logo', enabled: false, x: 470, y: 300, rotation: 0, opacity: 1, zIndex: 16, fontFamily: 'serif', fontSize: 12, fontWeight: 'normal', letterSpacing: 0, color: '#123456', assetId: '', width: 60, height: 60 },
  { id: uid(), type: 'date', name: 'Stamp date (+ time)', enabled: true, label: 'DIGITALLY STAMPED', showTime: true, x: 300, y: 300, rotation: 0, opacity: 1, zIndex: 20, fontFamily: 'serif', fontSize: 13, fontWeight: 'bold', letterSpacing: 1, color: '#111827' },
  { id: uid(), type: 'text', name: 'Department', enabled: true, content: 'DEPARTMENT OF EDUCATION', x: 300, y: 420, rotation: 0, opacity: 1, zIndex: 30, fontFamily: 'sans-serif', fontSize: 14, fontWeight: 'bold', letterSpacing: 2, color: '#1e3a5f', direction: 'horizontal' },
  { id: uid(), type: 'text', name: 'Address', enabled: true, content: 'P.O. Box 1234, City', x: 300, y: 450, rotation: 0, opacity: 1, zIndex: 31, fontFamily: 'sans-serif', fontSize: 11, fontWeight: 'normal', letterSpacing: 1, color: '#4b5563', direction: 'horizontal' },
  { id: uid(), type: 'serial', name: 'Serial number', enabled: true, label: '', x: 300, y: 475, rotation: 0, opacity: 1, zIndex: 32, fontFamily: 'monospace', fontSize: 11, fontWeight: 'bold', letterSpacing: 1, color: '#374151' },
]);

export default function StampDesignerPage() {
  const [name, setName] = useState('Official School Stamp');
  const [shapeType, setShapeType] = useState<ShapeType>('circle');
  const [borderColor, setBorderColor] = useState('#123456');
  const [borderWidth, setBorderWidth] = useState(7);
  const [borderCount, setBorderCount] = useState(2);
  const [innerRing, setInnerRing] = useState(true);
  const [innerRingDashed, setInnerRingDashed] = useState(true);
  const [inkOpacity, setInkOpacity] = useState(0.92);
  const [noiseAmount, setNoiseAmount] = useState(0.18);
  const [logoTreatment, setLogoTreatment] = useState<'original' | 'ink'>('ink');
  const [watermarkText, setWatermarkText] = useState('');
  const [layers, setLayers] = useState<LayerDraft[]>(defaultLayers());
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addMenu, setAddMenu] = useState<'text' | 'shape' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [svg, setSvg] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [openVersions, setOpenVersions] = useState<string | null>(null);
  const [versions, setVersions] = useState<any[]>([]);

  // ── Shape sizing ──
  const [outerRadius, setOuterRadius] = useState(280);
  const [shapeWidth, setShapeWidth] = useState(560);
  const [shapeHeight, setShapeHeight] = useState(560);
  const [innerRingRadius, setInnerRingRadius] = useState(238);
  const [innerInset, setInnerInset] = useState(22);
  const [innerScale, setInnerScale] = useState(100);
  const [innerWidth, setInnerWidth] = useState(460);
  const [innerHeight, setInnerHeight] = useState(340);

  // ── Drag state ──
  const previewRef = useRef<HTMLDivElement>(null);
  const scrollBoxRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0, layerX: 0, layerY: 0, curved: false });
  const [dragging, setDragging] = useState(false);
  const interactionRef = useRef<{
    id: string; handle: ResizeHandle | null; startX: number; startY: number;
    x: number; y: number; width: number; height: number; fontSize: number;
  } | null>(null);

  // ── Canvas zoom + independent scrolling ──
  const [zoom, setZoom] = useState(1);
  const [baseW, setBaseW] = useState(CANVAS);
  const minZoom = 0.25;
  const maxZoom = 3;
  const clampZoom = (z: number) => Math.min(maxZoom, Math.max(minZoom, Math.round(z * 100) / 100));
  const canvasSize = Math.round(baseW * zoom);

  // Keep the canvas's unscaled width in sync with its viewport so zooming
  // produces real scrollable overflow (scrollbars) instead of just scaling.
  useEffect(() => {
    const el = scrollBoxRef.current;
    if (!el) return;
    const update = () => setBaseW(Math.max(120, Math.floor(el.clientWidth || CANVAS)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Shape resize state ──
  const isResizing = useRef(false);
  const resizeHandleRef = useRef<string>('');
  const resizeStart = useRef({ mouseX: 0, mouseY: 0, w: 0, h: 0, innerVal: 0, iw: 0, ih: 0 });

  const debounceRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const renderFailures = useRef(0);

  const notify = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 3500);
  };

  // ── Sync shape dimensions when shape type changes ──
  useEffect(() => {
    if (shapeType === 'circle') {
      setShapeWidth(outerRadius * 2);
      setShapeHeight(outerRadius * 2);
    } else {
      const w = outerRadius * 2;
      setShapeWidth(w);
      setShapeHeight(shapeType === 'square' ? w : w);
    }
  }, [shapeType]);

  const configJson = useMemo(() => ({
    canvas: { width: CANVAS, height: CANVAS, background: 'transparent' },
    shape: {
      type: shapeType,
      outerRadius: shapeType === 'circle' ? outerRadius : undefined,
      width: shapeType !== 'circle' ? shapeWidth : undefined,
      height: shapeType !== 'circle' ? shapeHeight : undefined,
      borderWidth, borderColor, borderCount,
      innerRings: innerRing
         ? [{ radius: shapeType === 'circle' ? innerRingRadius : undefined, inset: shapeType !== 'circle' ? innerInset : undefined, scale: innerScale, width: 2, color: borderColor, dashed: innerRingDashed, innerWidth: shapeType !== 'circle' ? innerWidth : undefined, innerHeight: shapeType !== 'circle' ? innerHeight : undefined }]
        : [],
    },
    layers: layers
      .filter(l => l.enabled)
      .map(l => {
        if (l.type === 'curved-text') {
          return { id: l.id, type: l.type, name: l.name, content: l.content || '', x: l.x, y: l.y, rotation: l.rotation, opacity: l.opacity, zIndex: l.zIndex, fontFamily: l.fontFamily, fontSize: l.fontSize, fontWeight: l.fontWeight, letterSpacing: l.letterSpacing, color: l.color, separator: l.separator || undefined,
            curve: { centerX: l.curveCenterX ?? CANVAS / 2, centerY: l.curveCenterY ?? CANVAS / 2, radius: l.curveRadius ?? 225, startAngle: l.startAngle ?? -150, endAngle: l.endAngle ?? -30, orientation: (l.startAngle ?? 0) > 90 ? 'inward' : 'outward' } };
        }
        if (l.type === 'image') {
          return { id: l.id, type: l.type, name: l.name, x: l.x, y: l.y, rotation: l.rotation, opacity: l.opacity, zIndex: l.zIndex, assetId: l.assetId || undefined, width: l.width ?? 130, height: l.height ?? 130 };
        }
        if (l.type === 'shape') {
          return { id: l.id, type: l.type, name: l.name, x: l.x, y: l.y, rotation: l.rotation, opacity: l.opacity, zIndex: l.zIndex, shape: l.shape || 'shield', size: l.size ?? 120, width: l.width, height: l.height, fill: l.fill || '#1e3a5f', stroke: l.stroke || undefined, strokeWidth: l.strokeWidth, rx: l.rx, innerRatio: l.innerRatio, tint: l.tint || undefined };
        }
        if (l.type === 'verification-marker') {
          return { id: l.id, type: l.type, name: l.name, x: l.x, y: l.y, rotation: l.rotation, opacity: l.opacity, zIndex: l.zIndex, text: l.label || undefined, size: 36, fontSize: l.fontSize };
        }
        return { id: l.id, type: l.type, name: l.name, content: l.content || '', x: l.x, y: l.y, rotation: l.rotation, opacity: l.opacity, zIndex: l.zIndex, fontFamily: l.fontFamily, fontSize: l.fontSize, fontWeight: l.fontWeight, letterSpacing: l.letterSpacing, color: l.color, label: l.label || undefined, showTime: l.showTime, direction: l.direction || undefined };
      }),
    effects: { inkOpacity, inkColor: borderColor, texture: noiseAmount > 0 ? 'ink' : 'none', logoTreatment, watermarkText: watermarkText || undefined, noiseAmount },
  }), [shapeType, outerRadius, shapeWidth, shapeHeight, innerRingRadius, innerInset, innerScale, innerWidth, innerHeight, borderWidth, borderColor, borderCount, innerRing, innerRingDashed, inkOpacity, noiseAmount, logoTreatment, watermarkText, layers]);

  const assetIds = useMemo(() => layers.filter(l => l.enabled && l.type === 'image' && l.assetId).map(l => l.assetId as string), [layers]);

  // ── Auto-fit curved text font size when autoFit is enabled ──
  useEffect(() => {
    let changed = false;
    const next = layers.map(l => {
      if (l.type !== 'curved-text' || !l.autoFit || !l.content) return l;
      const optimal = fitCurvedTextToArc(
        l.content, l.fontSize, l.letterSpacing, l.fontFamily, l.fontWeight,
        l.curveRadius ?? 225, l.startAngle ?? -150, l.endAngle ?? -30,
      );
      if (optimal !== l.fontSize) { changed = true; return { ...l, fontSize: optimal }; }
      return l;
    });
    if (changed) setLayers(next);
  }, [layers]);

  // ── Debounced server-rendered live preview with retry ──
  useEffect(() => {
    mountedRef.current = true;
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      if (!mountedRef.current) return;
      try {
        const res = await stampEngineApi.renderPreview(configJson, assetIds);
        if (mountedRef.current) {
          setSvg(res.data.svg);
          renderFailures.current = 0;
        }
      } catch {
        if (mountedRef.current && renderFailures.current < 3) {
          renderFailures.current++;
          const retryDelay = renderFailures.current * 500;
          debounceRef.current = setTimeout(async () => {
            if (!mountedRef.current) return;
            try {
              const res = await stampEngineApi.renderPreview(configJson, assetIds);
              if (mountedRef.current) {
                setSvg(res.data.svg);
                renderFailures.current = 0;
              }
            } catch { /* give up after retries */ }
          }, retryDelay);
        }
      }
    }, 300);
    return () => {
      mountedRef.current = false;
      clearTimeout(debounceRef.current);
    };
  }, [configJson, assetIds]);

  // ── Unmount cleanup ──
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  const loadLists = useCallback(async () => {
    try {
      const [t, a] = await Promise.all([stampEngineApi.listTemplates(), stampEngineApi.listAssets()]);
      if (mountedRef.current) {
        setTemplates(t.data.templates || []);
        setAssets(a.data.assets || []);
      }
    } catch { /* gated tiers */ }
  }, []);

  useEffect(() => { loadLists(); }, [loadLists]);

  const updateLayer = (id: string, patch: Partial<LayerDraft>) =>
    setLayers(prev => prev.map(l => (l.id === id ? { ...l, ...patch } : l)));

  const getLayerBounds = (layer: LayerDraft) => {
    const isCurved = layer.type === 'curved-text';
    const isShape = layer.type === 'shape';
    const shapeSize = layer.size ?? 120;
    const isCircle = isShape && (layer.shape || 'shield') === 'circle';
    const isVertical = layer.type === 'text' && layer.direction === 'vertical';
    const text = layer.content || layer.label || layer.name;
    const textWidth = isVertical
      ? Math.max(28, layer.fontSize * 1.6)
      : Math.max(48, text.length * layer.fontSize * 0.62 + Math.max(0, text.length - 1) * layer.letterSpacing + layer.fontSize * 0.4);
    const textHeight = isVertical
      ? Math.max(28, Math.max(1, text.length) * layer.fontSize * 1.3 + layer.fontSize * 0.2)
      : Math.max(28, layer.fontSize * 1.6);
    const width = isShape
      ? (isCircle ? shapeSize : (layer.width ?? shapeSize))
      : layer.type === 'image'
        ? (layer.width ?? 130)
        : isCurved ? (layer.curveRadius ?? 225) * 2
          : textWidth;
    const height = isShape
      ? (isCircle ? shapeSize : (layer.height ?? shapeSize))
      : layer.type === 'image'
        ? (layer.height ?? 130)
        : isCurved ? (layer.curveRadius ?? 225) * 2
          : textHeight;
    return {
      x: isCurved ? (layer.curveCenterX ?? CANVAS / 2) : layer.x,
      y: isCurved ? (layer.curveCenterY ?? CANVAS / 2) : layer.y,
      width, height,
    };
  };

  const beginLayerInteraction = (layer: LayerDraft, handle: ResizeHandle | null, e: React.PointerEvent) => {
    if (busy) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedId(layer.id);
    const bounds = getLayerBounds(layer);
    interactionRef.current = { id: layer.id, handle, startX: e.clientX, startY: e.clientY, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, fontSize: layer.fontSize };
    setDragging(!handle);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const interaction = interactionRef.current;
      if (!interaction || !previewRef.current) return;
      const rect = previewRef.current.getBoundingClientRect();
      const dx = (e.clientX - interaction.startX) * CANVAS / rect.width;
      const dy = (e.clientY - interaction.startY) * CANVAS / rect.height;
      const layer = layers.find(item => item.id === interaction.id);
      if (!layer) return;
      const clamp = (value: number) => Math.max(0, Math.min(CANVAS, Math.round(value)));
      if (!interaction.handle) {
        if (layer.type === 'curved-text') {
          updateLayer(layer.id, { curveCenterX: clamp(interaction.x + dx), curveCenterY: clamp(interaction.y + dy) });
        } else {
          updateLayer(layer.id, { x: clamp(interaction.x + dx), y: clamp(interaction.y + dy) });
        }
        return;
      }
      const h = interaction.handle;
      const horizontal = h.includes('e') || h.includes('w');
      const vertical = h.includes('n') || h.includes('s');
      const nextWidth = Math.max(24, interaction.width + (h.includes('e') ? dx : h.includes('w') ? -dx : 0));
      const nextHeight = Math.max(24, interaction.height + (h.includes('s') ? dy : h.includes('n') ? -dy : 0));
      const centerX = interaction.x + (horizontal ? dx / 2 : 0);
      const centerY = interaction.y + (vertical ? dy / 2 : 0);
      const ratioX = nextWidth / Math.max(1, interaction.width);
      const ratioY = nextHeight / Math.max(1, interaction.height);
      const scale = horizontal && vertical ? Math.max(ratioX, ratioY) : horizontal ? ratioX : ratioY;
      if (layer.type === 'shape') {
        if ((layer.shape || 'shield') === 'circle') {
          const nextSize = Math.round(horizontal && vertical ? Math.max(nextWidth, nextHeight) : horizontal ? nextWidth : nextHeight);
          updateLayer(layer.id, { x: clamp(centerX), y: clamp(centerY), size: nextSize, width: nextSize, height: nextSize });
        } else {
          updateLayer(layer.id, { x: clamp(centerX), y: clamp(centerY), width: Math.round(nextWidth), height: Math.round(nextHeight) });
        }
      } else if (layer.type === 'image') {
        updateLayer(layer.id, { x: clamp(centerX), y: clamp(centerY), width: Math.round(nextWidth), height: Math.round(nextHeight) });
      } else if (layer.type === 'curved-text') {
        updateLayer(layer.id, {
          curveCenterX: clamp(centerX), curveCenterY: clamp(centerY),
          curveRadius: Math.round(Math.max(20, (layer.curveRadius ?? 225) * scale)),
          fontSize: Math.max(8, Math.round(interaction.fontSize * scale)),
        });
      } else {
        updateLayer(layer.id, { x: clamp(centerX), y: clamp(centerY), fontSize: Math.max(8, Math.round(interaction.fontSize * scale)) });
      }
    };
    const end = () => { interactionRef.current = null; setDragging(false); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [layers]);

  // ── Drag-to-position handlers ──
  const getCanvasCoords = useCallback((e: { clientX: number; clientY: number }) => {
    const el = previewRef.current;
    if (!el) return { cx: 0, cy: 0 };
    const rect = el.getBoundingClientRect();
    const scaleX = CANVAS / rect.width;
    const scaleY = CANVAS / rect.height;
    return {
      cx: (e.clientX - rect.left) * scaleX,
      cy: (e.clientY - rect.top) * scaleY,
    };
  }, []);

  const handlePreviewMouseDown = useCallback((e: React.PointerEvent) => {
    if (!selectedId || busy) return;
    e.preventDefault();
    const coords = getCanvasCoords(e);
    const layer = layers.find(l => l.id === selectedId);
    if (!layer) return;
    const bounds = getLayerBounds(layer);
    isDragging.current = true;
    setDragging(true);
    dragStart.current = { x: coords.cx, y: coords.cy, layerX: bounds.x, layerY: bounds.y, curved: layer.type === 'curved-text' };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }, [selectedId, layers, busy, getCanvasCoords]);

  const handlePreviewMouseMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging.current || !selectedId) return;
    const coords = getCanvasCoords(e);
    const dx = coords.cx - dragStart.current.x;
    const dy = coords.cy - dragStart.current.y;
    const newX = Math.max(0, Math.min(CANVAS, Math.round(dragStart.current.layerX + dx)));
    const newY = Math.max(0, Math.min(CANVAS, Math.round(dragStart.current.layerY + dy)));
    if (dragStart.current.curved) updateLayer(selectedId, { curveCenterX: newX, curveCenterY: newY });
    else updateLayer(selectedId, { x: newX, y: newY });
  }, [selectedId, getCanvasCoords]);

  const handlePreviewMouseUp = useCallback(() => {
    isDragging.current = false;
    isResizing.current = false;
    resizeHandleRef.current = '';
    setDragging(false);
  }, []);

  // ── Shape resize handlers ──
  const handleResizeStart = useCallback((handle: string, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    isResizing.current = true;
    resizeHandleRef.current = handle;
    const innerVal = handle.startsWith('i-')
      ? (shapeType === 'circle' ? innerRingRadius : innerInset)
      : 0;
    resizeStart.current = { mouseX: e.clientX, mouseY: e.clientY, w: shapeWidth, h: shapeHeight, innerVal, iw: innerWidth, ih: innerHeight };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }, [shapeType, shapeWidth, shapeHeight, innerRingRadius, innerInset, innerWidth, innerHeight]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!isResizing.current || !previewRef.current) return;
      const rect = previewRef.current.getBoundingClientRect();
      const scaleX = CANVAS / rect.width;
      const scaleY = CANVAS / rect.height;
      const dx = (e.clientX - resizeStart.current.mouseX) * scaleX;
      const dy = (e.clientY - resizeStart.current.mouseY) * scaleY;
      const h = resizeHandleRef.current;
      const isInner = h.startsWith('i-');
      const handle = h.replace(/^i-/, '');
      const hasLeft = handle.includes('l');
      const hasRight = handle.includes('r');
      const hasTop = handle.includes('t');
      const hasBottom = handle.includes('b');
      const horizontal = hasLeft || hasRight;
      const vertical = hasTop || hasBottom;
      const horizontalDelta = hasRight ? dx : hasLeft ? -dx : 0;
      const verticalDelta = hasBottom ? dy : hasTop ? -dy : 0;
      const radialDelta = horizontal && vertical ? (horizontalDelta + verticalDelta) / 2 : horizontalDelta || verticalDelta;
      const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

      if (shapeType === 'circle') {
        if (isInner) {
          setInnerRingRadius(Math.round(clamp(resizeStart.current.innerVal + radialDelta, 40, outerRadius - 10)));
        } else {
          const clamped = Math.round(clamp(resizeStart.current.w / 2 + radialDelta, 80, 290));
          setOuterRadius(clamped);
          setShapeWidth(clamped * 2);
          setShapeHeight(clamped * 2);
        }
      } else if (isInner) {
        const clampW = (value: number) => Math.round(clamp(value, 60, shapeWidth - 20));
        const clampH = (value: number) => Math.round(clamp(value, 60, shapeHeight - 20));
        if (horizontal) setInnerWidth(clampW(resizeStart.current.iw + horizontalDelta * 2));
        if (vertical) setInnerHeight(clampH(resizeStart.current.ih + verticalDelta * 2));
      } else {
        if (horizontal) setShapeWidth(Math.round(clamp(resizeStart.current.w + horizontalDelta * 2, 100, 580) / 2) * 2);
        if (vertical) setShapeHeight(Math.round(clamp(resizeStart.current.h + verticalDelta * 2, 100, 580) / 2) * 2);
      }
    };
    const onUp = () => { isResizing.current = false; resizeHandleRef.current = ''; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [shapeWidth, shapeHeight, shapeType, outerRadius, innerRingRadius, innerInset, innerWidth, innerHeight]);

  // ── Keyboard nudge ──
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!selectedId || (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
      const step = e.shiftKey ? 10 : 1;
      const layer = layers.find(l => l.id === selectedId);
      if (!layer) return;
      const isCurved = layer.type === 'curved-text';
      const x = isCurved ? (layer.curveCenterX ?? CANVAS / 2) : layer.x;
      const y = isCurved ? (layer.curveCenterY ?? CANVAS / 2) : layer.y;
      const moveTo = (nx: number, ny: number) => {
        const patch: Partial<LayerDraft> = isCurved
          ? { curveCenterX: Math.max(0, Math.min(CANVAS, nx)), curveCenterY: Math.max(0, Math.min(CANVAS, ny)) }
          : { x: Math.max(0, Math.min(CANVAS, nx)), y: Math.max(0, Math.min(CANVAS, ny)) };
        updateLayer(selectedId, patch);
      };
      switch (e.key) {
        case 'ArrowLeft': e.preventDefault(); moveTo(x - step, y); break;
        case 'ArrowRight': e.preventDefault(); moveTo(x + step, y); break;
        case 'ArrowUp': e.preventDefault(); moveTo(x, y - step); break;
        case 'ArrowDown': e.preventDefault(); moveTo(x, y + step); break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedId, layers]);

  // ── Alignment helpers ──
  const alignLayer = (axis: 'cx' | 'cy' | 'left' | 'right' | 'top' | 'bottom') => {
    if (!selectedId) return;
    const layer = layers.find(l => l.id === selectedId);
    if (!layer) return;
    const isCurved = layer.type === 'curved-text';
    const patch: Partial<LayerDraft> = {};
    const setPos = (axis: 'x' | 'y', value: number) => {
      if (isCurved) {
        if (axis === 'x') patch.curveCenterX = value;
        else patch.curveCenterY = value;
      } else {
        patch[axis] = value;
      }
    };
    switch (axis) {
      case 'cx': setPos('x', CANVAS / 2); break;
      case 'cy': setPos('y', CANVAS / 2); break;
      case 'left': setPos('x', 20); break;
      case 'right': setPos('x', CANVAS - 20); break;
      case 'top': setPos('y', 20); break;
      case 'bottom': setPos('y', CANVAS - 20); break;
    }
    updateLayer(selectedId, patch);
  };

  const handleUploadAsset = async (file: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await stampEngineApi.uploadAsset(file, file.name.replace(/\.[^.]+$/, ''), 'LOGO');
      setAssets(prev => [res.data, ...prev]);
      notify('ok', 'Asset uploaded');
    } catch (e: any) {
      notify('err', e?.response?.data?.message || 'Upload failed');
    } finally { setBusy(false); }
  };

  const saveTemplate = async (publish: boolean) => {
    setBusy(true);
    try {
      const targetId = editingId;
      let templateId: string | null = targetId;

      if (templateId) {
        // Editing an existing template: write back to that exact id.
        await stampEngineApi.updateTemplate(templateId, { configJson });
        if (publish) {
          await stampEngineApi.publishTemplate(templateId, 'Updated from designer');
        }
      } else {
        const res = await stampEngineApi.createTemplate({ name, configJson });
        const createdId = String(res.data.id);
        templateId = createdId;
        if (publish) {
          await stampEngineApi.publishTemplate(createdId, 'Published from designer');
        }
        setEditingId(createdId);
      }
      await loadLists();
      // Refresh the preview after save so the displayed SVG keeps the current effects.
      try {
        const preview = await stampEngineApi.renderPreview(configJson, assetIds);
        if (mountedRef.current) setSvg(preview.data.svg);
      } catch { /* the existing preview remains visible if refresh fails */ }
      notify('ok', publish ? 'Template published' : templateId ? 'Template updated' : 'Draft saved');
    } catch (e: any) {
      notify('err', e?.response?.data?.message || e?.message || 'Save failed');
    } finally { setBusy(false); }
  };

  const saveAsNewTemplate = async (publish: boolean) => {
    setBusy(true);
    try {
      const res = await stampEngineApi.createTemplate({ name, configJson });
      const templateId = res.data.id;
      if (publish) {
        await stampEngineApi.publishTemplate(templateId, 'Published from designer');
      }
      setEditingId(templateId);
      await loadLists();
      // Refresh the preview after save so the displayed SVG keeps the current effects.
      try {
        const preview = await stampEngineApi.renderPreview(configJson, assetIds);
        if (mountedRef.current) setSvg(preview.data.svg);
      } catch { /* the existing preview remains visible if refresh fails */ }
      notify('ok', publish ? 'Template published' : 'Draft saved as new');
    } catch (e: any) {
      notify('err', e?.response?.data?.message || e?.message || 'Save failed');
    } finally { setBusy(false); }
  };

  const selected = layers.find(l => l.id === selectedId) || null;

  const renderLayerOverlay = (layer: LayerDraft) => {
    if (!layer.enabled) return null;
    const bounds = getLayerBounds(layer);
    const handleStyles: Record<ResizeHandle, React.CSSProperties> = {
      n: { left: '50%', top: 0, cursor: 'ns-resize' }, ne: { right: 0, top: 0, cursor: 'nesw-resize' },
      e: { right: 0, top: '50%', cursor: 'ew-resize' }, se: { right: 0, bottom: 0, cursor: 'nwse-resize' },
      s: { left: '50%', bottom: 0, cursor: 'ns-resize' }, sw: { left: 0, bottom: 0, cursor: 'nesw-resize' },
      w: { left: 0, top: '50%', cursor: 'ew-resize' }, nw: { left: 0, top: 0, cursor: 'nwse-resize' },
    };
    return (
      <div
        key={`overlay-${layer.id}`}
        className={`absolute border ${selectedId === layer.id ? 'border-blue-500' : 'border-transparent hover:border-blue-300'}`}
        style={{ left: `${((bounds.x - bounds.width / 2) / CANVAS) * 100}%`, top: `${((bounds.y - bounds.height / 2) / CANVAS) * 100}%`, width: `${(bounds.width / CANVAS) * 100}%`, height: `${(bounds.height / CANVAS) * 100}%`, touchAction: 'none', zIndex: selectedId === layer.id ? 500 : Math.max(0, layer.zIndex) }}
        onPointerDown={e => beginLayerInteraction(layer, null, e)}
      >
        {selectedId === layer.id && (Object.keys(handleStyles) as ResizeHandle[]).map(handle => (
          <span key={handle} onPointerDown={e => beginLayerInteraction(layer, handle, e)} className="absolute block h-4 w-4 -translate-x-1/2 -translate-y-1/2 touch-none rounded-md border-2 border-blue-600 bg-white shadow-sm sm:h-3 sm:w-3 sm:rounded-sm" style={handleStyles[handle]} />
        ))}
      </div>
    );
  };

  const hydrateFromConfig = (tplName: string, cfg: any) => {
    if (!cfg || !Array.isArray(cfg.layers)) { notify('err', 'Template has no layer config'); return; }
    const shape = cfg.shape || {};
    const effects = cfg.effects || {};
    setName(tplName);
    setShapeType((shape.type || 'circle') as ShapeType);
    setBorderColor(shape.borderColor || '#123456');
    setBorderWidth(shape.borderWidth ?? 7);
    setBorderCount(shape.borderCount ?? 2);
    const ring = (shape.innerRings || [])[0];
    setInnerRing(Boolean(ring));
    setInnerRingDashed(Boolean(ring?.dashed));
    setOuterRadius(shape.outerRadius ?? 280);
    setShapeWidth(shape.width ?? 560);
    setShapeHeight(shape.height ?? 560);
    setInnerRingRadius(ring?.radius ?? 238);
    setInnerInset(ring?.inset ?? 22);
    setInnerScale(ring?.scale ?? 100);
    setInnerWidth(ring?.innerWidth ?? 460);
    setInnerHeight(ring?.innerHeight ?? 340);
    setInkOpacity(effects.inkOpacity ?? 0.92);
    setNoiseAmount(effects.noiseAmount ?? 0.18);
    setLogoTreatment(effects.logoTreatment || 'ink');
    setWatermarkText(effects.watermarkText || '');
    setLayers(cfg.layers.map((l: any): LayerDraft => ({
      id: l.id || uid(), type: l.type, name: l.name || l.type, enabled: true,
      content: l.content, x: l.x ?? 300, y: l.y ?? 300, rotation: l.rotation ?? 0,
      opacity: l.opacity ?? 1, zIndex: l.zIndex ?? 10,
      fontFamily: l.fontFamily || 'serif', fontSize: l.fontSize ?? 14,
      fontWeight: l.fontWeight || 'normal', letterSpacing: l.letterSpacing ?? 0,
      color: l.color || '#123456',
      curveRadius: l.curve?.radius, startAngle: l.curve?.startAngle, endAngle: l.curve?.endAngle,
      curveCenterX: l.curve?.centerX, curveCenterY: l.curve?.centerY,
      separator: l.separator || undefined,
      direction: l.direction || undefined,
      assetId: l.assetId || '', width: l.width ?? 130, height: l.height ?? 130,
      showTime: l.showTime, label: l.label ?? l.text,
    })));
    setSelectedId(null);
    notify('ok', `Loaded "${tplName}" into the designer`);
  };

  const loadIntoDesigner = async (t: TemplateRow, edit = false) => {
    try {
      const res = await stampEngineApi.getTemplate(t.id);
      if (edit) setEditingId(t.id); else setEditingId(null);
      hydrateFromConfig(t.name, res.data?.configJson);
      if (edit) notify('ok', `Editing "${t.name}" — changes will update this template`);
    } catch (e: any) {
      notify('err', e?.response?.data?.message || 'Load failed');
    }
  };

  const editTemplate = (t: TemplateRow) => loadIntoDesigner(t, true);

  const duplicateTemplate = async (t: TemplateRow) => {
    setBusy(true);
    try {
      const res = await stampEngineApi.getTemplate(t.id);
      await stampEngineApi.createTemplate({ name: `${t.name} (Copy)`, configJson: res.data?.configJson });
      await loadLists();
      notify('ok', 'Duplicated as new draft');
    } catch (e: any) {
      notify('err', e?.response?.data?.message || 'Duplicate failed');
    } finally { setBusy(false); }
  };

  const toggleVersions = async (t: TemplateRow) => {
    if (openVersions === t.id) { setOpenVersions(null); return; }
    try {
      const res = await stampEngineApi.templateVersions(t.id);
      setVersions(res.data?.versions || []);
      setOpenVersions(t.id);
    } catch { notify('err', 'Could not load version history'); }
  };

  const rollbackTo = async (t: TemplateRow, v: number) => {
    setBusy(true);
    try {
      await stampEngineApi.rollbackTemplate(t.id, v);
      await loadLists();
      setOpenVersions(null);
      notify('ok', `Rolled back to v${v} as new draft`);
    } catch (e: any) {
      notify('err', e?.response?.data?.message || 'Rollback failed');
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen overflow-auto p-4 sm:p-6 max-w-[1600px] mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Digital Stamp Designer</h1>
          <p className="text-sm text-gray-500">Reproduce your institution&apos;s official stamp. Preview uses the production rendering engine.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editingId && (
            <span className="px-2 py-1 text-[11px] font-medium bg-blue-50 text-blue-700 rounded-lg border border-blue-100">Editing saved template</span>
          )}
          <button disabled={busy} onClick={() => saveTemplate(false)} className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium hover:bg-gray-50 disabled:opacity-50">{editingId ? 'Update Draft' : 'Save New Draft'}</button>
          <button disabled={busy} onClick={() => saveTemplate(true)} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50">{editingId ? 'Update & Publish' : 'Create & Publish'}</button>
          <button disabled={busy} onClick={() => saveAsNewTemplate(false)} className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">Save As New</button>
        </div>
      </div>

      {toast && (
        <div className={`mb-4 px-4 py-2 rounded-lg text-sm ${toast.kind === 'ok' ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`}>{toast.text}</div>
      )}

       <div className="flex flex-col xl:flex-row gap-6 items-stretch xl:items-start overflow-visible pb-6">
        {/* ── Left: Controls ── */}
         <div className="order-2 xl:order-1 w-full xl:w-[340px] xl:max-h-[calc(100vh-8rem)] shrink-0 space-y-4 overflow-x-auto overflow-y-auto overscroll-contain pr-1">
          <section className="bg-white rounded-xl border p-4 space-y-3">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Identity</h2>
            <label className="block text-xs font-medium text-gray-600">Template name
              <input value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-gray-600">Shape
                <select value={shapeType} onChange={e => { setShapeType(e.target.value as ShapeType); setEditingId(null); }} className="mt-1 w-full border rounded-lg px-2 py-2 text-sm">
                  <option value="circle">Circle</option><option value="oval">Oval</option>
                  <option value="rectangle">Rectangle</option><option value="square">Square</option>
                </select>
              </label>
              <label className="block text-xs font-medium text-gray-600">Ink opacity
                <input type="range" min={0.3} max={1} step={0.02} value={inkOpacity} onChange={e => setInkOpacity(parseFloat(e.target.value))} className="mt-2 w-full" />
              </label>
              <label className="block text-xs font-medium text-gray-600">Ink texture
                <div className="flex items-center gap-2 mt-1">
                  <input type="range" min={0} max={1} step={0.05} value={noiseAmount}
                    onChange={e => setNoiseAmount(parseFloat(e.target.value))}
                    className="flex-1" />
                  <span className="text-xs text-gray-500 w-10 text-right">{noiseAmount > 0 ? `${Math.round(noiseAmount * 100)}%` : 'Off'}</span>
                </div>
              </label>
              <label className="col-span-2 flex items-center gap-2 text-xs font-medium text-gray-600">
                <input type="checkbox" checked={logoTreatment === 'ink'} onChange={e => setLogoTreatment(e.target.checked ? 'ink' : 'original')} /> Convert uploaded logos to ink
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className="block text-xs font-medium text-gray-600">Border
                <input type="color" value={borderColor} onChange={e => setBorderColor(e.target.value)} className="mt-1 w-full h-9 rounded cursor-pointer" />
              </label>
              <label className="block text-xs font-medium text-gray-600">Thickness
                <input type="number" min={1} max={16} value={borderWidth} onChange={e => setBorderWidth(parseInt(e.target.value) || 1)} className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
              </label>
              <label className="block text-xs font-medium text-gray-600">Borders
                <input type="number" min={1} max={4} value={borderCount} onChange={e => setBorderCount(parseInt(e.target.value) || 1)} className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
              </label>
            </div>
            <div className="flex items-center gap-4 text-xs text-gray-600">
              <label className="flex items-center gap-1"><input type="checkbox" checked={innerRing} onChange={e => setInnerRing(e.target.checked)} /> Inner ring</label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={innerRingDashed} disabled={!innerRing} onChange={e => setInnerRingDashed(e.target.checked)} /> Dashed</label>
            </div>
            <label className="block text-xs font-medium text-gray-600">Watermark (optional)
              <input value={watermarkText} onChange={e => setWatermarkText(e.target.value)} placeholder="e.g. SPECIMEN" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" />
            </label>
          </section>

          <section className="bg-white rounded-xl border p-4 space-y-2">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Presets</h2>
            <button
              onClick={() => {
                setShapeType('rectangle');
                setEditingId(null);
                setShapeWidth(560);
                setShapeHeight(400);
                setBorderWidth(4);
                setBorderCount(1);
                setInnerRing(true);
                setInnerRingDashed(false);
                setInnerInset(60);
                setInnerWidth(440);
                setInnerHeight(280);
                setLayers(rectangularStampLayers());
                setSelectedId(null);
                notify('ok', 'Loaded rectangular stamp preset');
              }}
              className="w-full text-left px-3 py-2 text-xs border rounded-lg hover:bg-gray-50"
            >
              <span className="font-medium text-gray-800">Rectangular Stamp</span>
              <span className="block text-gray-400 mt-0.5">Outer + inner rectangle, institution, department, logos</span>
            </button>
            <button
              onClick={() => {
                setShapeType('square');
                setEditingId(null);
                setShapeWidth(500);
                setShapeHeight(500);
                setBorderWidth(4);
                setBorderCount(1);
                setInnerRing(true);
                setInnerRingDashed(false);
                setInnerInset(55);
                setInnerWidth(390);
                setInnerHeight(390);
                setLayers(squareStampLayers());
                setSelectedId(null);
                notify('ok', 'Loaded square stamp preset');
              }}
              className="w-full text-left px-3 py-2 text-xs border rounded-lg hover:bg-gray-50"
            >
              <span className="font-medium text-gray-800">Square Stamp</span>
              <span className="block text-gray-400 mt-0.5">Outer + inner square, institution, department, logos</span>
            </button>
            <button
              onClick={() => {
                setShapeType('oval');
                setEditingId(null);
                setShapeWidth(560);
                setShapeHeight(400);
                setBorderWidth(4);
                setBorderCount(1);
                setInnerRing(true);
                setInnerRingDashed(false);
                setInnerInset(50);
                setInnerWidth(460);
                setInnerHeight(300);
                setLayers(ovalStampLayers());
                setSelectedId(null);
                notify('ok', 'Loaded oval stamp preset');
              }}
              className="w-full text-left px-3 py-2 text-xs border rounded-lg hover:bg-gray-50"
            >
              <span className="font-medium text-gray-800">Oval Stamp</span>
              <span className="block text-gray-400 mt-0.5">Outer oval, curved top text, inner oval, department</span>
            </button>
          </section>

          {/* ── Shape sizing ── */}
          <section className="bg-white rounded-xl border p-4 space-y-3">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Shape Size</h2>
            {shapeType === 'circle' ? (
              <>
                <label className="block text-xs font-medium text-gray-600">Outer radius
                  <div className="flex items-center gap-2 mt-1">
                    <input type="range" min={80} max={290} step={1} value={outerRadius}
                      onChange={e => { const v = parseInt(e.target.value); setOuterRadius(v); setShapeWidth(v * 2); setShapeHeight(v * 2); }}
                      className="flex-1" />
                    <span className="text-xs text-gray-500 w-10 text-right">{outerRadius}</span>
                  </div>
                </label>
                <label className="block text-xs font-medium text-gray-600">Inner ring radius
                  <div className="flex items-center gap-2 mt-1">
                    <input type="range" min={60} max={outerRadius - 10} step={1} value={innerRingRadius}
                      onChange={e => setInnerRingRadius(parseInt(e.target.value))}
                      className="flex-1" />
                    <span className="text-xs text-gray-500 w-10 text-right">{innerRingRadius}</span>
                  </div>
                </label>
              </>
            ) : (
              <>
                <label className="block text-xs font-medium text-gray-600">Width
                  <div className="flex items-center gap-2 mt-1">
                    <input type="range" min={100} max={580} step={2} value={shapeWidth}
                      onChange={e => setShapeWidth(parseInt(e.target.value))}
                      className="flex-1" />
                    <span className="text-xs text-gray-500 w-10 text-right">{shapeWidth}</span>
                  </div>
                </label>
                <label className="block text-xs font-medium text-gray-600">Height
                  <div className="flex items-center gap-2 mt-1">
                    <input type="range" min={100} max={580} step={2} value={shapeHeight}
                      onChange={e => setShapeHeight(parseInt(e.target.value))}
                      className="flex-1" />
                    <span className="text-xs text-gray-500 w-10 text-right">{shapeHeight}</span>
                  </div>
                </label>
                <label className="block text-xs font-medium text-gray-600">Inner width
                  <div className="flex items-center gap-2 mt-1">
                    <input type="range" min={60} max={shapeWidth - 20} step={2} value={Math.min(innerWidth, shapeWidth - 20)}
                      onChange={e => setInnerWidth(parseInt(e.target.value))}
                      className="flex-1" />
                    <span className="text-xs text-gray-500 w-10 text-right">{innerWidth}</span>
                  </div>
                </label>
                <label className="block text-xs font-medium text-gray-600">Inner height
                  <div className="flex items-center gap-2 mt-1">
                    <input type="range" min={60} max={shapeHeight - 20} step={2} value={Math.min(innerHeight, shapeHeight - 20)}
                      onChange={e => setInnerHeight(parseInt(e.target.value))}
                      className="flex-1" />
                    <span className="text-xs text-gray-500 w-10 text-right">{innerHeight}</span>
                  </div>
                </label>
              </>
            )}
            <label className="block text-xs font-medium text-gray-600">Inner shape scale <span className="text-gray-400">(circle)</span>
              <div className="flex items-center gap-2 mt-1">
                <input type="range" min={10} max={100} step={1} value={innerScale}
                  onChange={e => setInnerScale(parseInt(e.target.value))}
                  className="flex-1" />
                <span className="text-xs text-gray-500 w-10 text-right">{innerScale}%</span>
              </div>
            </label>
          </section>

          <section className="bg-white rounded-xl border p-4 space-y-2">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Logo / Emblem</h2>
            <input type="file" accept=".png,.svg,.webp" onChange={e => handleUploadAsset(e.target.files?.[0] as File)} className="block w-full text-xs text-gray-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700" />
            <p className="text-[11px] text-gray-400">PNG / SVG / WebP · transparency preserved · upload only assets your institution is authorised to use.</p>
            {assets.length > 0 && layers.filter(l => l.type === 'image').map(imgLayer => (
              <div key={imgLayer.id} className="flex items-center gap-2">
                <span className="text-[11px] text-gray-500 w-16 shrink-0 truncate">{imgLayer.name}</span>
                <select
                  value={imgLayer.assetId || ''}
                  onChange={e => updateLayer(imgLayer.id, { assetId: e.target.value, enabled: Boolean(e.target.value) })}
                  className="flex-1 border rounded-lg px-2 py-1.5 text-xs"
                >
                  <option value="">— None —</option>
                  {assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
            ))}
          </section>

          <section className="bg-white rounded-xl border p-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Layers</h2>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <button type="button" onClick={() => setAddMenu(prev => prev === 'text' ? null : 'text')} aria-expanded={addMenu === 'text'} className="px-2 py-1 text-[10px] font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700">+ Add Text</button>
                  {addMenu === 'text' && (
                    <div className="absolute right-0 top-full mt-1 z-30 bg-white border rounded-lg shadow-lg whitespace-nowrap">
                      <button onClick={() => {
                        const id = uid();
                        const newLayer: LayerDraft = { id, type: 'text', name: 'Custom text', enabled: true, content: 'CUSTOM TEXT', x: 300, y: 300, rotation: 0, opacity: 1, zIndex: 40 + layers.length, fontFamily: 'serif', fontSize: 20, fontWeight: 'bold', letterSpacing: 2, color: '#123456', direction: 'horizontal' };
                        setLayers(prev => [...prev, newLayer]);
                        setSelectedId(id);
                        setAddMenu(null);
                      }} className="block w-full text-left px-3 py-2 text-xs hover:bg-gray-50 rounded-t-lg">Horizontal</button>
                      <button onClick={() => {
                        const id = uid();
                        const newLayer: LayerDraft = { id, type: 'text', name: 'Vertical text', enabled: true, content: 'VERTICAL', x: 300, y: 300, rotation: 0, opacity: 1, zIndex: 40 + layers.length, fontFamily: 'serif', fontSize: 20, fontWeight: 'bold', letterSpacing: 2, color: '#123456', direction: 'vertical' };
                        setLayers(prev => [...prev, newLayer]);
                        setSelectedId(id);
                        setAddMenu(null);
                      }} className="block w-full text-left px-3 py-2 text-xs hover:bg-gray-50">Vertical</button>
                      <button onClick={() => {
                        const id = uid();
                        const newLayer: LayerDraft = { id, type: 'curved-text', name: 'Curved text', enabled: true, content: 'CURVED TEXT', x: 300, y: 120, rotation: 0, opacity: 1, zIndex: 40 + layers.length, fontFamily: 'serif', fontSize: 28, fontWeight: 'bold', letterSpacing: 2, color: '#123456', curveRadius: 200, startAngle: -150, endAngle: -30 };
                        setLayers(prev => [...prev, newLayer]);
                        setSelectedId(id);
                        setAddMenu(null);
                      }} className="block w-full text-left px-3 py-2 text-xs hover:bg-gray-50 rounded-b-lg">Curved</button>
                    </div>
                  )}
                </div>
                <div className="relative">
                  <button type="button" onClick={() => setAddMenu(prev => prev === 'shape' ? null : 'shape')} aria-expanded={addMenu === 'shape'} className="px-2 py-1 text-[10px] font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">+ Add Shape</button>
                  {addMenu === 'shape' && (
                    <div className="absolute right-0 top-full mt-1 z-30 bg-white border rounded-lg shadow-lg max-h-72 overflow-y-auto whitespace-nowrap">
                      {SHAPE_OPTIONS.map(opt => (
                        <button key={opt.value} onClick={() => {
                          const id = uid();
                          const newLayer: LayerDraft = { id, type: 'shape', name: opt.label, enabled: true, x: 300, y: 300, rotation: 0, opacity: 1, zIndex: 40 + layers.length, fontFamily: 'serif', fontSize: 12, fontWeight: 'normal', letterSpacing: 0, color: '#123456', shape: opt.value, size: 120, fill: '#1e3a5f', stroke: undefined, strokeWidth: 0, innerRatio: opt.value === 'star' || opt.value.startsWith('star') ? 0.5 : undefined };
                          setLayers(prev => [...prev, newLayer]);
                          setSelectedId(id);
                          setAddMenu(null);
                        }} className="block w-full text-left px-3 py-2 text-xs hover:bg-gray-50">{opt.label}</button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
            {addMenu && <div className="fixed inset-0 z-20" onClick={() => setAddMenu(null)} />}
            <div className="max-h-[28rem] overflow-x-auto overflow-y-auto overscroll-contain space-y-1">
              {[...layers].sort((a, b) => a.zIndex - b.zIndex).map(l => (
                <div key={l.id} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer ${selectedId === l.id ? 'bg-blue-50 ring-1 ring-blue-300' : 'hover:bg-gray-50'}`} onClick={() => setSelectedId(l.id)}>
                  <input type="checkbox" checked={l.enabled} onClick={e => e.stopPropagation()} onChange={e => updateLayer(l.id, { enabled: e.target.checked })} />
                  <span className={`flex-1 truncate ${l.enabled ? 'text-gray-700' : 'text-gray-400 line-through'}`}>{l.name}</span>
                  <span className="text-gray-400">z{l.zIndex}</span>
                </div>
              ))}
            </div>
          </section>

          {selected && (
            <section className="bg-white rounded-xl border p-4 space-y-3">
              <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Layer: {selected.name}</h2>
              {(selected.type === 'curved-text' || selected.type === 'text') && (
                <>
                  <label className="block text-xs font-medium text-gray-600">Content
                    <input value={selected.content || ''} onChange={e => updateLayer(selected.id, { content: e.target.value })} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" />
                  </label>
                  {selected.type === 'text' && (
                    <label className="block text-xs font-medium text-gray-600">Direction
                      <select value={selected.direction || 'horizontal'} onChange={e => updateLayer(selected.id, { direction: e.target.value as 'horizontal' | 'vertical' })} className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm">
                        <option value="horizontal">Horizontal</option><option value="vertical">Vertical</option>
                      </select>
                    </label>
                  )}
                  {selected.type === 'curved-text' && (
                    <>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="text-xs text-gray-600">Radius<input type="number" value={selected.curveRadius ?? 225} onChange={e => updateLayer(selected.id, { curveRadius: parseInt(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1 text-sm" /></label>
                        <label className="text-xs text-gray-600">Start°<input type="number" value={selected.startAngle ?? -150} onChange={e => updateLayer(selected.id, { startAngle: parseInt(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1 text-sm" /></label>
                        <label className="text-xs text-gray-600">End°<input type="number" value={selected.endAngle ?? -30} onChange={e => updateLayer(selected.id, { endAngle: parseInt(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1 text-sm" /></label>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1 text-xs text-gray-600">
                          <input type="checkbox" checked={Boolean(selected.autoFit)} onChange={e => updateLayer(selected.id, { autoFit: e.target.checked })} />
                          Auto-fit font size
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            if (!selected.content) return;
                            const optimal = fitCurvedTextToArc(
                              selected.content, selected.fontSize, selected.letterSpacing,
                              selected.fontFamily, selected.fontWeight,
                              selected.curveRadius ?? 225, selected.startAngle ?? -150, selected.endAngle ?? -30,
                            );
                            updateLayer(selected.id, { fontSize: optimal, autoFit: true });
                          }}
                          className="px-2 py-0.5 text-[10px] border rounded hover:bg-blue-50 text-blue-700"
                        >
                          Fit to arc
                        </button>
                      </div>
                      <p className="text-[10px] text-gray-400 -mt-1">Shrinks font to fit full text on the arc while preserving letter-spacing.</p>
                      <label className="block text-xs font-medium text-gray-600 mt-1">Gap separator (e.g. ★)
                        <input value={selected.separator || ''} onChange={e => updateLayer(selected.id, { separator: e.target.value || undefined })} placeholder="★" className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" />
                      </label>
                      <p className="text-[10px] text-gray-400 -mt-1">Places a character at the midpoint of the arc gap (where text doesn&apos;t cover).</p>
                    </>
                  )}
                </>
              )}
              {selected.type === 'shape' && (
                <>
                  <label className="block text-xs font-medium text-gray-600">Shape
                    <select value={selected.shape || 'shield'} onChange={e => updateLayer(selected.id, { shape: e.target.value as ShapeKind })} className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm">
                      {SHAPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  <div className="grid grid-cols-2 gap-2 text-xs text-gray-600">
                    <label>Size<input type="number" min={20} max={400} value={selected.size ?? 120} onChange={e => updateLayer(selected.id, { size: parseInt(e.target.value) || 20 })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <div className="grid grid-cols-2 gap-1">
                      <label>W<input type="number" min={10} max={400} value={selected.width ?? ''} onChange={e => updateLayer(selected.id, { width: e.target.value ? parseInt(e.target.value) : undefined })} className="mt-1 w-full border rounded px-2 py-1" placeholder="auto" /></label>
                      <label>H<input type="number" min={10} max={400} value={selected.height ?? ''} onChange={e => updateLayer(selected.id, { height: e.target.value ? parseInt(e.target.value) : undefined })} className="mt-1 w-full border rounded px-2 py-1" placeholder="auto" /></label>
                    </div>
                    <label>Ink fill<input type="color" value={selected.fill || '#1e3a5f'} onChange={e => updateLayer(selected.id, { fill: e.target.value })} className="mt-1 w-full h-8 rounded cursor-pointer" /></label>
                    <label>Stroke colour<input type="color" value={selected.stroke || '#1e3a5f'} onChange={e => updateLayer(selected.id, { stroke: e.target.value })} className="mt-1 w-full h-8 rounded cursor-pointer" /></label>
                    <label>Stroke width<input type="number" min={0} max={12} step={0.5} value={selected.strokeWidth ?? 0} onChange={e => updateLayer(selected.id, { strokeWidth: parseFloat(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>Corner radius<input type="number" min={0} max={80} value={selected.rx ?? 0} onChange={e => updateLayer(selected.id, { rx: parseInt(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                  </div>
                  {(selected.shape === 'star' || (selected.shape && selected.shape.startsWith('star'))) && (
                    <label className="block text-xs font-medium text-gray-600">Star inner ratio (spikiness)
                      <input type="range" min={0.2} max={1} step={0.05} value={selected.innerRatio ?? 0.5} onChange={e => updateLayer(selected.id, { innerRatio: parseFloat(e.target.value) })} className="mt-1 w-full" />
                    </label>
                  )}
                  <p className="text-[10px] text-gray-400 -mt-1">Free-position secondary shape: drag on the canvas to move it, rotate and recolor to match the stamp ink. Set <i>Size</i> for uniform scaling, or W/H for non-uniform.</p>
                </>
              )}
              {selected.type === 'date' && (
                <label className="block text-xs font-medium text-gray-600">Label
                  <input value={selected.label || ''} onChange={e => updateLayer(selected.id, { label: e.target.value })} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" />
                </label>
              )}
              {selected.type === 'verification-marker' && (
                <label className="block text-xs font-medium text-gray-600">Marker text
                  <input value={selected.label || ''} onChange={e => updateLayer(selected.id, { label: e.target.value })} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" />
                </label>
              )}

              {/* Position & alignment */}
              <div className="grid grid-cols-2 gap-2 text-xs text-gray-600">
                <label>X<input type="number" value={selected.x} onChange={e => updateLayer(selected.id, { x: parseInt(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                <label>Y<input type="number" value={selected.y} onChange={e => updateLayer(selected.id, { y: parseInt(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
              </div>
              <div className="flex gap-1 flex-wrap">
                <button onClick={() => alignLayer('cx')} className="px-2 py-1 text-[10px] border rounded hover:bg-gray-50" title="Center horizontally">⇔ Center</button>
                <button onClick={() => alignLayer('cy')} className="px-2 py-1 text-[10px] border rounded hover:bg-gray-50" title="Center vertically">⇕ Center</button>
                <button onClick={() => alignLayer('left')} className="px-2 py-1 text-[10px] border rounded hover:bg-gray-50">Left</button>
                <button onClick={() => alignLayer('right')} className="px-2 py-1 text-[10px] border rounded hover:bg-gray-50">Right</button>
                <button onClick={() => alignLayer('top')} className="px-2 py-1 text-[10px] border rounded hover:bg-gray-50">Top</button>
                <button onClick={() => alignLayer('bottom')} className="px-2 py-1 text-[10px] border rounded hover:bg-gray-50">Bottom</button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs text-gray-600">
                <label>Rotation°<input type="number" value={selected.rotation} onChange={e => updateLayer(selected.id, { rotation: parseFloat(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                <label>Z-index<input type="number" value={selected.zIndex} onChange={e => updateLayer(selected.id, { zIndex: parseInt(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                <label>Font size<input type="number" value={selected.fontSize} onChange={e => updateLayer(selected.id, { fontSize: parseInt(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                <label>Letter spacing<input type="number" value={selected.letterSpacing} onChange={e => updateLayer(selected.id, { letterSpacing: parseFloat(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                <label>Font family
                  <select value={selected.fontFamily} onChange={e => updateLayer(selected.id, { fontFamily: e.target.value })} className="mt-1 w-full border rounded px-2 py-1">
                    <option value="serif">Serif</option><option value="sans-serif">Sans</option><option value="monospace">Mono</option><option value="cursive">Cursive</option>
                  </select>
                </label>
                <label>Weight
                  <select value={selected.fontWeight} onChange={e => updateLayer(selected.id, { fontWeight: e.target.value })} className="mt-1 w-full border rounded px-2 py-1">
                    <option value="normal">Normal</option><option value="bold">Bold</option>
                  </select>
                </label>
                <label>Colour<input type="color" value={selected.color} onChange={e => updateLayer(selected.id, { color: e.target.value })} className="mt-1 w-full h-8 rounded cursor-pointer" /></label>
                <label>Opacity<input type="range" min={0.1} max={1} step={0.05} value={selected.opacity} onChange={e => updateLayer(selected.id, { opacity: parseFloat(e.target.value) })} className="mt-2 w-full" /></label>
              </div>
              {selected.type === 'image' && (
                <div className="grid grid-cols-2 gap-2 text-xs text-gray-600">
                  <label>Width<input type="number" min={10} max={300} value={selected.width ?? 130} onChange={e => updateLayer(selected.id, { width: parseInt(e.target.value) || 10 })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                  <label>Height<input type="number" min={10} max={300} value={selected.height ?? 130} onChange={e => updateLayer(selected.id, { height: parseInt(e.target.value) || 10 })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                </div>
              )}
            </section>
          )}
        </div>

        {/* ── Center: Live preview ── */}
         <div className="order-1 xl:order-2 w-full xl:flex-1 min-w-0">
          <div className="bg-white rounded-xl border p-3 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Live Preview</h2>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-gray-400">Tap to select · Drag to move · Handles resize · Arrows nudge (Shift = 10px)</span>
                <span className="text-[11px] px-2 py-0.5 bg-green-50 text-green-700 rounded-full">engine-rendered</span>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div
                ref={scrollBoxRef}
                className="flex-1 min-w-0 overflow-x-auto overflow-y-auto overscroll-contain max-h-[75vh] rounded-lg"
                onWheel={e => {
                  if (!e.ctrlKey && !e.metaKey) return;
                  e.preventDefault();
                  setZoom(z => clampZoom(z - e.deltaY * 0.001));
                }}
              >
                <div
                  ref={previewRef}
                  className={`rounded-lg select-none relative ${dragging ? 'cursor-grabbing' : selectedId ? 'cursor-grab' : 'cursor-crosshair'}`}
                  style={{
                    width: `${canvasSize}px`,
                    height: `${canvasSize}px`,
                    touchAction: selectedId ? 'none' : undefined,
                    backgroundImage: 'linear-gradient(45deg,#f0f0f0 25%,transparent 25%),linear-gradient(-45deg,#f0f0f0 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#f0f0f0 75%),linear-gradient(-45deg,transparent 75%,#f0f0f0 75%)',
                    backgroundSize: `${Math.round(16 * zoom)}px ${Math.round(16 * zoom)}px`,
                    backgroundPosition: '0 0,0 8px,8px -8px,-8px 0',
                  }}
                  onPointerDown={handlePreviewMouseDown}
                  onPointerMove={handlePreviewMouseMove}
                  onPointerUp={handlePreviewMouseUp}
                  onPointerCancel={handlePreviewMouseUp}
                >
                   <div
                     className="w-full h-full flex items-center justify-center [&>svg]:block [&>svg]:h-full [&>svg]:w-full"
                     dangerouslySetInnerHTML={{ __html: svg || '<span style="color:#9ca3af;font-size:13px">Rendering…</span>' }}
                   />
                   <div className="absolute inset-0">{[...layers].sort((a, b) => a.zIndex - b.zIndex).map(renderLayerOverlay)}</div>
                   {(() => {
                const isCircle = shapeType === 'circle';
                const oR = isCircle ? outerRadius : shapeWidth / 2;
                const oRB = isCircle ? outerRadius : shapeHeight / 2;
                const oL = ((300 - oR) / 600) * 100;
                const oT = ((300 - oRB) / 600) * 100;
                const oRr = ((300 + oR) / 600) * 100;
                const oB = ((300 + oRB) / 600) * 100;
                const iRad = isCircle ? innerRingRadius : 0;
                const iInset = isCircle ? 0 : innerInset;
                const iHalfW = isCircle ? iRad : shapeType === 'rectangle' || shapeType === 'square' || shapeType === 'oval' ? innerWidth / 2 : shapeWidth / 2 - iInset;
                const iHalfH = isCircle ? iRad : shapeType === 'rectangle' || shapeType === 'square' || shapeType === 'oval' ? innerHeight / 2 : shapeHeight / 2 - iInset;
                const iL = ((300 - (isCircle ? iRad : iHalfW)) / 600) * 100;
                const iT = ((300 - (isCircle ? iRad : iHalfH)) / 600) * 100;
                const iRr = ((300 + (isCircle ? iRad : iHalfW)) / 600) * 100;
                const iB = ((300 + (isCircle ? iRad : iHalfH)) / 600) * 100;
                const showInner = isCircle ? innerRing : true;
                return (
                  <>
                    {/* Outer handles (blue) */}
                    <div onPointerDown={e => handleResizeStart('left', e)} className="absolute touch-none cursor-ew-resize bg-blue-500/40 hover:bg-blue-500/80 rounded-full z-[1000]" style={{ left: `${oL}%`, top: '50%', transform: 'translate(-50%, -50%)', width: 14, height: 44 }} />
                    <div onPointerDown={e => handleResizeStart('right', e)} className="absolute touch-none cursor-ew-resize bg-blue-500/40 hover:bg-blue-500/80 rounded-full z-[1000]" style={{ left: `${oRr}%`, top: '50%', transform: 'translate(-50%, -50%)', width: 14, height: 44 }} />
                    <div onPointerDown={e => handleResizeStart('top', e)} className="absolute touch-none cursor-ns-resize bg-blue-500/40 hover:bg-blue-500/80 rounded-full z-[1000]" style={{ top: `${oT}%`, left: '50%', transform: 'translate(-50%, -50%)', width: 44, height: 14 }} />
                    <div onPointerDown={e => handleResizeStart('bottom', e)} className="absolute touch-none cursor-ns-resize bg-blue-500/40 hover:bg-blue-500/80 rounded-full z-[1000]" style={{ top: `${oB}%`, left: '50%', transform: 'translate(-50%, -50%)', width: 44, height: 14 }} />
                    <div onPointerDown={e => handleResizeStart('tl', e)} className="absolute touch-none cursor-nwse-resize bg-blue-600/50 hover:bg-blue-600 rounded-full z-[1000]" style={{ left: `${oL}%`, top: `${oT}%`, transform: 'translate(-50%, -50%)', width: 16, height: 16 }} />
                    <div onPointerDown={e => handleResizeStart('tr', e)} className="absolute touch-none cursor-nesw-resize bg-blue-600/50 hover:bg-blue-600 rounded-full z-[1000]" style={{ left: `${oRr}%`, top: `${oT}%`, transform: 'translate(-50%, -50%)', width: 16, height: 16 }} />
                    <div onPointerDown={e => handleResizeStart('bl', e)} className="absolute touch-none cursor-nesw-resize bg-blue-600/50 hover:bg-blue-600 rounded-full z-[1000]" style={{ left: `${oL}%`, top: `${oB}%`, transform: 'translate(-50%, -50%)', width: 16, height: 16 }} />
                    <div onPointerDown={e => handleResizeStart('br', e)} className="absolute touch-none cursor-nwse-resize bg-blue-600/50 hover:bg-blue-600 rounded-full z-[1000]" style={{ left: `${oRr}%`, top: `${oB}%`, transform: 'translate(-50%, -50%)', width: 16, height: 16 }} />
                    {/* Inner handles (orange) */}
                    {showInner && (
                      <>
                        <div onPointerDown={e => handleResizeStart('i-left', e)} className="absolute touch-none cursor-ew-resize bg-orange-500/40 hover:bg-orange-500/80 rounded-full z-[1000]" style={{ left: `${iL}%`, top: '50%', transform: 'translate(-50%, -50%)', width: 14, height: 36 }} />
                        <div onPointerDown={e => handleResizeStart('i-right', e)} className="absolute touch-none cursor-ew-resize bg-orange-500/40 hover:bg-orange-500/80 rounded-full z-[1000]" style={{ left: `${iRr}%`, top: '50%', transform: 'translate(-50%, -50%)', width: 14, height: 36 }} />
                        <div onPointerDown={e => handleResizeStart('i-top', e)} className="absolute touch-none cursor-ns-resize bg-orange-500/40 hover:bg-orange-500/80 rounded-full z-[1000]" style={{ top: `${iT}%`, left: '50%', transform: 'translate(-50%, -50%)', width: 36, height: 14 }} />
                        <div onPointerDown={e => handleResizeStart('i-bottom', e)} className="absolute touch-none cursor-ns-resize bg-orange-500/40 hover:bg-orange-500/80 rounded-full z-[1000]" style={{ top: `${iB}%`, left: '50%', transform: 'translate(-50%, -50%)', width: 36, height: 14 }} />
                        <div onPointerDown={e => handleResizeStart('i-tl', e)} className="absolute touch-none cursor-nwse-resize bg-orange-600/50 hover:bg-orange-600 rounded-full z-[1000]" style={{ left: `${iL}%`, top: `${iT}%`, transform: 'translate(-50%, -50%)', width: 14, height: 14 }} />
                        <div onPointerDown={e => handleResizeStart('i-tr', e)} className="absolute touch-none cursor-nesw-resize bg-orange-600/50 hover:bg-orange-600 rounded-full z-[1000]" style={{ left: `${iRr}%`, top: `${iT}%`, transform: 'translate(-50%, -50%)', width: 14, height: 14 }} />
                        <div onPointerDown={e => handleResizeStart('i-bl', e)} className="absolute touch-none cursor-nesw-resize bg-orange-600/50 hover:bg-orange-600 rounded-full z-[1000]" style={{ left: `${iL}%`, top: `${iB}%`, transform: 'translate(-50%, -50%)', width: 14, height: 14 }} />
                        <div onPointerDown={e => handleResizeStart('i-br', e)} className="absolute touch-none cursor-nwse-resize bg-orange-600/50 hover:bg-orange-600 rounded-full z-[1000]" style={{ left: `${iRr}%`, top: `${iB}%`, transform: 'translate(-50%, -50%)', width: 14, height: 14 }} />
                      </>
                    )}
                  </>
                );
              })()}
                </div>
              </div>

              {/* ── Right: vertical canvas toolbar ── */}
              <div className="w-11 shrink-0 flex flex-col items-center gap-1.5 py-1 border-l border-gray-200">
                <button
                  onClick={() => setZoom(z => clampZoom(z + 0.25))}
                  className="w-8 h-8 rounded-lg text-lg leading-none text-gray-600 hover:bg-blue-50 hover:text-blue-700"
                  title="Zoom in"
                >＋</button>
                <span className="text-[10px] font-medium text-gray-500 tabular-nums">{Math.round(zoom * 100)}%</span>
                <button
                  onClick={() => setZoom(z => clampZoom(z - 0.25))}
                  className="w-8 h-8 rounded-lg text-lg leading-none text-gray-600 hover:bg-blue-50 hover:text-blue-700"
                  title="Zoom out"
                >－</button>
                <button
                  onClick={() => setZoom(1)}
                  className="w-8 h-8 mt-1 rounded-lg text-[10px] text-gray-600 hover:bg-blue-50 hover:text-blue-700"
                  title="Reset zoom to fit"
                >1:1</button>
                <div className="flex-1 min-h-2" />
                <span className="w-7 h-24 flex items-center justify-center text-[9px] text-gray-400 [writing-mode:vertical-rl]">scroll · Ctrl+wheel to zoom</span>
              </div>
            </div>
            <p className="text-[11px] text-gray-400 mt-3 text-center">
              Finalised documents receive the authoritative date/time and serial number from the server.
            </p>
          </div>
        </div>

        {/* ── Right: Templates + Security note ── */}
         <div className="order-3 xl:order-3 w-full xl:w-[280px] xl:max-h-[calc(100vh-8rem)] shrink-0 space-y-3 overflow-x-auto overflow-y-auto overscroll-contain pr-1">
          <section className="bg-white rounded-xl border p-4">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide mb-2">Templates</h2>
            {templates.length === 0 && <p className="text-xs text-gray-400">No templates yet — save your first draft.</p>}
            <div className="space-y-2">
              {templates.map(t => (
                <div key={t.id} className="border rounded-lg p-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-gray-800 truncate">{t.name}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] ${t.status === 'PUBLISHED' ? 'bg-green-100 text-green-700' : t.status === 'ARCHIVED' ? 'bg-gray-100 text-gray-500' : 'bg-amber-100 text-amber-700'}`}>{t.status}</span>
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-gray-400">v{t.version}{t.isDefault ? ' · default' : ''}</span>
                    <div className="flex gap-1">
                      <button onClick={() => loadIntoDesigner(t)} className="px-1.5 py-0.5 border rounded hover:bg-gray-50">Load</button>
                      <button onClick={() => editTemplate(t)} className={`px-1.5 py-0.5 border rounded ${editingId === t.id ? 'bg-blue-600 text-white' : 'hover:bg-blue-50 text-blue-700'}`}>Edit</button>
                      <button disabled={busy} onClick={() => duplicateTemplate(t)} className="px-1.5 py-0.5 border rounded hover:bg-gray-50">Copy</button>
                      <button onClick={() => toggleVersions(t)} className={`px-1.5 py-0.5 border rounded ${openVersions === t.id ? 'bg-blue-50 text-blue-700' : 'hover:bg-gray-50'}`}>History</button>
                      {!t.isDefault && t.status === 'PUBLISHED' && (
                        <button onClick={() => stampEngineApi.setDefaultTemplate(t.id).then(loadLists)} className="px-1.5 py-0.5 border rounded hover:bg-gray-50">Default</button>
                      )}
                      {t.status !== 'ARCHIVED' && (
                        <button onClick={() => stampEngineApi.archiveTemplate(t.id).then(loadLists)} className="px-1.5 py-0.5 border rounded text-red-600 hover:bg-red-50">Archive</button>
                      )}
                    </div>
                  </div>
                  {openVersions === t.id && (
                    <div className="mt-2 border-t pt-2 space-y-1">
                      {versions.length === 0 && <p className="text-[10px] text-gray-400">No versions recorded.</p>}
                      {versions.map((v: any) => (
                        <div key={v.version} className="flex items-center justify-between gap-2">
                          <span className="truncate text-gray-500" title={v.changeNote || ''}>v{v.version}{v.changeNote ? ` · ${v.changeNote}` : ''}</span>
                          {v.version !== t.version && (
                            <button disabled={busy} onClick={() => rollbackTo(t, v.version)} className="px-1.5 py-0.5 border rounded whitespace-nowrap hover:bg-blue-50">Restore</button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="bg-blue-50 rounded-xl border border-blue-100 p-4 text-xs text-blue-900 leading-relaxed">
            <strong>Security note.</strong> The visual stamp is the institutional representation only.
            Authenticity comes from cryptographic hashing, unique serial numbers, audit trails and the public verification endpoint.
          </section>
        </div>
      </div>
    </div>
  );
}
