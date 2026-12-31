'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { stampEngineApi, stampMarketplaceApi } from '@/lib/api';

type ShapeKind =
  | 'triangle' | 'pentagon' | 'hexagon' | 'octagon'
  | 'star' | 'star-4' | 'star-5' | 'star-6' | 'star-8'
  | 'diamond' | 'cross' | 'shield' | 'heart' | 'arrow'
  | 'rounded-rect' | 'square' | 'circle' | 'oval'
  | 'parallelogram' | 'trapezoid' | 'flag'
  | 'right-triangle' | 'chevron' | 'callout' | 'moon' | 'cloud' | 'lightning' | 'textbox';

interface ShapeLayer {
  id: string;
  shape: ShapeKind;
  x: number; y: number;
  size: number;
  width?: number; height?: number;
  fill: string;
  stroke?: string;
  strokeWidth: number;
  rotation: number;
  opacity: number;
  zIndex: number;
  innerRatio?: number;
  rx?: number;
  content?: string;
  fontSize?: number;
  fontWeight?: string;
}

interface ContentLayer {
  id: string;
  type: 'text' | 'image';
  name: string;
  content?: string;
  assetId?: string;
  url?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontWeight: string;
  letterSpacing: number;
  align: 'start' | 'middle' | 'end';
  rotation: number;
  opacity: number;
  zIndex: number;
}

interface CurvedTextLayer {
  id: string;
  name: string;
  content: string;
  x: number;
  y: number;
  radius: number;
  radiusY?: number;
  startAngle: number;
  endAngle: number;
  rotation: number;
  fontSize: number;
  letterSpacing: number;
  fontWeight: string;
  orientation: 'outward' | 'inward';
  separator: string;
  separatorPlacement: 'gap' | 'ends' | 'custom';
  separatorAngle: number;
  separatorOffset: number;
  opacity: number;
  zIndex: number;
}

type SystemLayerId = 'date' | 'serial';
type ResizeHandle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
type DesignerItem = ShapeLayer | ContentLayer | CurvedTextLayer;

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
  { value: 'right-triangle', label: 'Right triangle' },
  { value: 'chevron', label: 'Chevron' },
  { value: 'callout', label: 'Callout' },
  { value: 'moon', label: 'Moon' },
  { value: 'cloud', label: 'Cloud' },
  { value: 'lightning', label: 'Lightning bolt' },
  { value: 'textbox', label: 'Text box (Word style)' },
];

const CATEGORIES = ['CUSTOM', 'OFFICIAL_SCHOOL', 'EXAMINATION', 'CERTIFICATE', 'VERIFICATION'];
const TIERS = ['STANDARD', 'PREMIUM'];
const STAMP_TYPES = ['VERIFIED', 'PAID', 'APPROVED', 'CONFIDENTIAL', 'PRINCIPAL', 'EXAMINATION', 'REGISTRAR', 'DEPARTMENT', 'REGISTRATION BOARD'];
const SEPARATOR_OPTIONS = ['', '★', '•', '✦', '✧', '◆', '◇', '✚', '✠', '✶', '❖', '|'];

const CANVAS = 900;
const CENTER = CANVAS / 2;
const uid = () => Math.random().toString(36).slice(2, 10);

function ellipsePoint(cx: number, cy: number, rx: number, ry: number, deg: number) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + rx * Math.sin(rad), y: cy - ry * Math.cos(rad) };
}

function arcBounds(cx: number, cy: number, rx: number, ry: number, startAngle: number, endAngle: number, fontSize: number) {
  const steps = Math.max(12, Math.ceil(Math.abs(endAngle - startAngle) / 4));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i <= steps; i++) {
    const angle = startAngle + ((endAngle - startAngle) * i) / steps;
    const p = ellipsePoint(cx, cy, rx, ry, angle);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const pad = fontSize * 0.75;
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    width: Math.max(32, maxX - minX + pad * 2),
    height: Math.max(32, maxY - minY + pad * 2),
  };
}

export default function SuperAdminStampDesignerPage() {
  const [name, setName] = useState('Platform Academic Stamp');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('CUSTOM');
  const [minTier, setMinTier] = useState('STANDARD');

  const [outerShape, setOuterShape] = useState<'circle' | 'rectangle' | 'oval'>('circle');
  const [outerRadius, setOuterRadius] = useState(270);
  const [innerRadius, setInnerRadius] = useState(242);
  const [borderColor, setBorderColor] = useState('#1e3a5f');
  const [borderWidth, setBorderWidth] = useState(6);
  const [inkColor, setInkColor] = useState('#123456');
  const [noiseAmount, setNoiseAmount] = useState(0.18);
  const [logoTreatment, setLogoTreatment] = useState<'original' | 'ink'>('ink');

  const [centerText, setCenterText] = useState('CERTIFIED COPY');
  const [centerSub, setCenterSub] = useState('OFFICIAL');
  const [stampType, setStampType] = useState('VERIFIED');

  const [shapes, setShapes] = useState<ShapeLayer[]>([]);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [contentLayers, setContentLayers] = useState<ContentLayer[]>([
    { id: 'institution', type: 'text', name: 'Institution name', content: 'INSTITUTION NAME', x: 450, y: 255, width: 500, height: 40, fontSize: 28, fontWeight: 'bold', letterSpacing: 3, align: 'middle', rotation: 0, opacity: 1, zIndex: 15 },
    { id: 'stamp-type', type: 'text', name: 'Stamp type', content: 'CERTIFIED COPY', x: 450, y: 450, width: 460, height: 40, fontSize: 24, fontWeight: 'bold', letterSpacing: 2, align: 'middle', rotation: 0, opacity: 1, zIndex: 30 },
    { id: 'department', type: 'text', name: 'Office / department', content: 'OFFICIAL', x: 450, y: 495, width: 440, height: 32, fontSize: 16, fontWeight: 'normal', letterSpacing: 2, align: 'middle', rotation: 0, opacity: 1, zIndex: 31 },
  ]);
  const [assets, setAssets] = useState<any[]>([]);
  const [selectedContentId, setSelectedContentId] = useState<string | null>(null);
  const [selectedSystemId, setSelectedSystemId] = useState<SystemLayerId | null>(null);
  const [systemPositions, setSystemPositions] = useState<Record<SystemLayerId, { x: number; y: number; fontSize: number }>>({ date: { x: 450, y: 542, fontSize: 12 }, serial: { x: 450, y: 580, fontSize: 11 } });
  const [curvedLayers, setCurvedLayers] = useState<CurvedTextLayer[]>([
    { id: 'arc_top', name: 'Top circular text', content: 'REPUBLIC OF ZAMBIA', x: 450, y: 450, radius: 225, startAngle: -60, endAngle: 60, rotation: 0, fontSize: 30, letterSpacing: 4, fontWeight: 'bold', orientation: 'outward', separator: '★', separatorPlacement: 'ends', separatorAngle: 180, separatorOffset: 30, opacity: 1, zIndex: 10 },
    { id: 'arc_bottom', name: 'Bottom circular text', content: 'EDUCATION BOARD', x: 450, y: 450, radius: 235, startAngle: 240, endAngle: 120, rotation: 0, fontSize: 22, letterSpacing: 3, fontWeight: 'bold', orientation: 'inward', separator: '', separatorPlacement: 'gap', separatorAngle: 180, separatorOffset: 30, opacity: 1, zIndex: 12 },
  ]);
  const [selectedCurvedId, setSelectedCurvedId] = useState<string | null>(null);
  const [stampOffsetX, setStampOffsetX] = useState(0);
  const [stampOffsetY, setStampOffsetY] = useState(0);
  const [moveStampMode, setMoveStampMode] = useState(false);
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);

  const [templates, setTemplates] = useState<any[]>([]);
  const [listError, setListError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [message, setMessage] = useState('');
  const [renderMsg, setRenderMsg] = useState('');
  const [svg, setSvg] = useState('');
  const [zoom, setZoom] = useState(1);

  const [showPublish, setShowPublish] = useState(false);
  const [historyIndex, setHistoryIndex] = useState(0);
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef(0);
  const historyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoringHistoryRef = useRef(false);
  const lastPointerDownRef = useRef<{ id: string; time: number } | null>(null);
  const stampDragRef = useRef<{ startX: number; startY: number; ox: number; oy: number } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewWrapRef = useRef<HTMLDivElement>(null);
  const hasUserZoomed = useRef(false);
  const debounceRef = useRef<any>(null);
  const interactionRef = useRef<{
    kind: 'shape' | 'content' | 'curved' | 'system'; id: string; handle: ResizeHandle | null;
    startX: number; startY: number; x: number; y: number; width: number; height: number; fontSize: number;
  } | null>(null);

  const configJson = useMemo(() => {
    const cx = CANVAS / 2;
    const cy = CANVAS / 2;
    const layers: any[] = [];
    if (outerShape !== 'rectangle') for (const layer of curvedLayers) layers.push({ id: layer.id, type: 'curved-text', name: layer.name, content: layer.content, x: layer.x, y: layer.y, rotation: layer.rotation, opacity: layer.opacity, zIndex: layer.zIndex, fontFamily: 'serif', fontSize: layer.fontSize, fontWeight: layer.fontWeight, letterSpacing: layer.letterSpacing, color: inkColor, separator: layer.separator || undefined, separatorPlacement: layer.separatorPlacement, separatorAngle: layer.separatorAngle, separatorOffset: layer.separatorOffset, curve: { centerX: layer.x, centerY: layer.y, radius: layer.radius, radiusY: layer.radiusY, startAngle: layer.startAngle, endAngle: layer.endAngle, orientation: layer.orientation } });
    for (const s of shapes) {
      layers.push({ id: s.id, type: 'shape', name: s.id, x: s.x, y: s.y, rotation: s.rotation, opacity: s.opacity, zIndex: s.zIndex, shape: s.shape, size: s.size, width: s.width, height: s.height, fill: s.fill, stroke: s.stroke, strokeWidth: s.strokeWidth, rx: s.rx, innerRatio: s.innerRatio, text: s.content || undefined, fontSize: s.fontSize, fontWeight: s.fontWeight, color: inkColor, textPadding: 10 });
    }
    for (const layer of contentLayers) {
      if (layer.type === 'image') {
         layers.push({ id: layer.id, type: 'image', name: layer.name, assetId: layer.assetId, url: layer.url, x: layer.x, y: layer.y, width: layer.width, height: layer.height, rotation: layer.rotation, opacity: layer.opacity, zIndex: layer.zIndex });
      } else {
        layers.push({ id: layer.id, type: 'text', name: layer.name, content: layer.content || '', x: layer.x, y: layer.y, rotation: layer.rotation, opacity: layer.opacity, zIndex: layer.zIndex, fontFamily: 'sans-serif', fontSize: layer.fontSize, fontWeight: layer.fontWeight, letterSpacing: layer.letterSpacing, color: inkColor, align: layer.align, direction: 'horizontal' });
      }
    }
    layers.push({ id: 'date', type: 'date', name: 'Date', label: 'DIGITALLY STAMPED', showTime: true, x: systemPositions.date.x, y: systemPositions.date.y, rotation: 0, opacity: 1, zIndex: 40, fontFamily: 'sans-serif', fontSize: systemPositions.date.fontSize, fontWeight: 'bold', letterSpacing: 1, color: '#111827' });
    layers.push({ id: 'serial', type: 'serial', name: 'Serial', label: '', x: systemPositions.serial.x, y: systemPositions.serial.y, rotation: 0, opacity: 1, zIndex: 41, fontFamily: 'monospace', fontSize: systemPositions.serial.fontSize, fontWeight: 'bold', letterSpacing: 1, color: '#374151' });

    return {
      canvas: { width: CANVAS, height: CANVAS, background: 'transparent' },
      shape: outerShape === 'circle'
        ? { type: 'circle', outerRadius, offsetX: stampOffsetX, offsetY: stampOffsetY, borderWidth, borderColor, innerRings: [{ radius: Math.min(innerRadius, outerRadius - 4), width: 2, color: borderColor, dashed: false }] }
        : { type: outerShape, width: outerRadius * 2, height: outerRadius * 1.4, offsetX: stampOffsetX, offsetY: stampOffsetY, borderWidth, borderColor, innerRings: [{ inset: 24, width: 2, color: borderColor, dashed: false }] },
      layers,
      effects: { inkOpacity: 1, inkColor, texture: noiseAmount > 0 ? 'ink' : 'none', noiseAmount, logoTreatment },
    };
  }, [outerShape, outerRadius, innerRadius, borderColor, borderWidth, inkColor, noiseAmount, logoTreatment, shapes, contentLayers, curvedLayers, systemPositions, stampOffsetX, stampOffsetY]);

  // Snapshot history (debounced so a drag gesture is one undo step).
  useEffect(() => {
    if (restoringHistoryRef.current) return;
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current);
    historyTimerRef.current = setTimeout(() => {
      if (restoringHistoryRef.current) return;
      const snapshot = JSON.stringify({
        outerShape, outerRadius, innerRadius, borderColor, borderWidth, inkColor, noiseAmount, logoTreatment,
        shapes, contentLayers, curvedLayers, systemPositions, stampOffsetX, stampOffsetY, centerText, centerSub, stampType,
      });
      if (historyRef.current[historyIndexRef.current] === snapshot) return;
      const next = historyRef.current.slice(0, historyIndexRef.current + 1);
      next.push(snapshot);
      if (next.length > 80) next.shift();
      historyRef.current = next;
      historyIndexRef.current = next.length - 1;
      setHistoryIndex(historyIndexRef.current);
    }, 250);
    return () => { if (historyTimerRef.current) clearTimeout(historyTimerRef.current); };
  }, [outerShape, outerRadius, innerRadius, borderColor, borderWidth, inkColor, noiseAmount, logoTreatment, shapes, contentLayers, curvedLayers, systemPositions, stampOffsetX, stampOffsetY, centerText, centerSub, stampType]);

  const applyHistorySnapshot = (snapshot: string) => {
    const s = JSON.parse(snapshot);
    restoringHistoryRef.current = true;
    setOuterShape(s.outerShape); setOuterRadius(s.outerRadius); setInnerRadius(s.innerRadius);
    setBorderColor(s.borderColor); setBorderWidth(s.borderWidth); setInkColor(s.inkColor);
    setNoiseAmount(s.noiseAmount); setLogoTreatment(s.logoTreatment);
    setShapes(s.shapes); setContentLayers(s.contentLayers); setCurvedLayers(s.curvedLayers); setSystemPositions(s.systemPositions);
    setStampOffsetX(s.stampOffsetX ?? 0); setStampOffsetY(s.stampOffsetY ?? 0);
    setCenterText(s.centerText); setCenterSub(s.centerSub); setStampType(s.stampType);
    setTimeout(() => { restoringHistoryRef.current = false; }, 0);
  };
  const undo = () => {
    if (historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    setHistoryIndex(historyIndexRef.current);
    applyHistorySnapshot(historyRef.current[historyIndexRef.current]);
  };
  const redo = () => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    setHistoryIndex(historyIndexRef.current);
    applyHistorySnapshot(historyRef.current[historyIndexRef.current]);
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Debounced server-rendered live preview (same engine the PDF pipeline uses).
  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const res = await stampEngineApi.renderPreview(configJson, []);
        setSvg(res.data.svg);
        setRenderMsg('');
      } catch (err: any) {
        setRenderMsg(err?.response?.data?.message || 'Preview failed');
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [configJson]);

  useEffect(() => {
    const el = previewWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      if (hasUserZoomed.current) return;
      const available = el.clientWidth;
      if (!available) return;
      const next = Math.max(0.35, Math.min(1, Math.floor((available / CANVAS) * 100) / 100));
      setZoom(prev => (prev === next ? prev : next));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const load = useCallback(async () => {
    try {
      const [res, assetRes] = await Promise.all([
        stampMarketplaceApi.adminPlatformList(),
        stampEngineApi.listAssets().catch(() => ({ data: { assets: [] } })),
      ]);
      const list = res.data?.templates;
      setTemplates(Array.isArray(list) ? list : []);
      setListError(Array.isArray(list) ? '' : 'Unexpected response from the marketplace service.');
      setAssets(assetRes.data?.assets || []);
    } catch (err: any) {
      setTemplates([]);
      setListError(err?.response?.data?.message || 'Could not load saved platform stamps.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const selectTemplate = (t: any) => {
    const cfg = t.configJson || {};
    const originalCanvas = Number(cfg.canvas?.width) || 600;
    const legacyShift = originalCanvas < CANVAS ? (CANVAS - originalCanvas) / 2 : 0;
    setEditingId(t.id);
    setName(t.name || '');
    setOuterShape(cfg.shape?.type || 'circle');
    setOuterRadius(cfg.shape?.outerRadius || 270);
    setInnerRadius(cfg.shape?.innerRings?.[0]?.radius || Math.max(60, (cfg.shape?.outerRadius || 270) - 28));
    setInkColor(cfg.effects?.inkColor || '#123456');
    setNoiseAmount(cfg.effects?.noiseAmount ?? 0.18);
    setLogoTreatment(cfg.effects?.logoTreatment || 'ink');
    setStampOffsetX(cfg.shape?.offsetX ?? 0);
    setStampOffsetY(cfg.shape?.offsetY ?? 0);
    setMoveStampMode(false);
    setInlineEditId(null);
       setShapes((cfg.layers || []).filter((l: any) => l.type === 'shape').map((l: any) => ({
      id: l.id, shape: l.shape || 'shield', x: (l.x ?? 300) + legacyShift, y: (l.y ?? 300) + legacyShift, size: l.size ?? 100, width: l.width, height: l.height,
      fill: l.fill || '#1e3a5f', stroke: l.stroke, strokeWidth: l.strokeWidth ?? 0, rotation: l.rotation ?? 0, opacity: l.opacity ?? 1, zIndex: l.zIndex ?? 20, innerRatio: l.innerRatio, rx: l.rx,
      content: l.content ?? l.text, fontSize: l.fontSize ?? 22, fontWeight: l.fontWeight ?? 'bold',
       })));
       const loadedDate = (cfg.layers || []).find((l: any) => l.id === 'date');
       const loadedSerial = (cfg.layers || []).find((l: any) => l.id === 'serial');
       setSystemPositions({
         date: { x: (loadedDate?.x ?? 300) + legacyShift, y: (loadedDate?.y ?? 392) + legacyShift, fontSize: loadedDate?.fontSize ?? 12 },
         serial: { x: (loadedSerial?.x ?? 300) + legacyShift, y: (loadedSerial?.y ?? 430) + legacyShift, fontSize: loadedSerial?.fontSize ?? 11 },
       });
       const loadedContentLayers = (cfg.layers || []).filter((l: any) => l.type === 'text' || l.type === 'image').map((l: any) => ({
         id: l.id || uid(), type: l.type, name: l.name || l.type, content: l.content, assetId: l.assetId || '', url: l.url || '', x: (l.x ?? 300) + legacyShift, y: (l.y ?? 300) + legacyShift,
         width: l.width ?? 300, height: l.height ?? 40, fontSize: l.fontSize ?? 18, fontWeight: l.fontWeight || 'normal',
         letterSpacing: l.letterSpacing ?? 0, align: l.align || 'middle', rotation: l.rotation ?? 0, opacity: l.opacity ?? 1, zIndex: l.zIndex ?? 20,
       }));
       setContentLayers(loadedContentLayers);
       const loadedStampType = loadedContentLayers.find((l: any) => l.id === 'stamp-type')?.content;
       if (loadedStampType && STAMP_TYPES.includes(loadedStampType)) setStampType(loadedStampType);
       const loadedCenter = loadedContentLayers.find((l: any) => l.id === 'stamp-type')?.content;
       if (loadedCenter) setCenterText(loadedCenter);
       const loadedSub = loadedContentLayers.find((l: any) => l.id === 'department')?.content;
       if (loadedSub) setCenterSub(loadedSub);
      setCurvedLayers((cfg.layers || []).filter((l: any) => l.type === 'curved-text').map((l: any) => ({
        id: l.id || uid(), name: l.name || 'Circular text', content: l.content || '', x: (l.curve?.centerX ?? l.x ?? 300) + legacyShift, y: (l.curve?.centerY ?? l.y ?? 300) + legacyShift,
        radius: l.curve?.radius ?? 220, radiusY: l.curve?.radiusY, startAngle: l.curve?.startAngle ?? -60, endAngle: l.curve?.endAngle ?? 60, rotation: l.rotation ?? 0, fontSize: l.fontSize ?? 24,
        letterSpacing: l.letterSpacing ?? 2, fontWeight: l.fontWeight || 'bold', orientation: l.curve?.orientation || 'outward', separator: l.separator || '', separatorPlacement: l.separatorPlacement || 'gap', separatorAngle: l.separatorAngle ?? 180, separatorOffset: l.separatorOffset ?? 30, opacity: l.opacity ?? 1, zIndex: l.zIndex ?? 10,
      })));
      setSelectedShapeId(null);
      setSelectedContentId(null);
      setSelectedCurvedId(null);
      setSelectedSystemId(null);
      historyRef.current = [];
      historyIndexRef.current = 0;
      setHistoryIndex(0);
  };

  const updateShape = (id: string, patch: Partial<ShapeLayer>) =>
    setShapes(prev => prev.map(s => (s.id === id ? { ...s, ...patch } : s)));
  const updateContent = (id: string, patch: Partial<ContentLayer>) =>
    setContentLayers(prev => prev.map(l => (l.id === id ? { ...l, ...patch } : l)));
  const updateCurved = (id: string, patch: Partial<CurvedTextLayer>) => setCurvedLayers(prev => prev.map(l => l.id === id ? { ...l, ...patch } : l));
  const applyArcPreset = (id: string, preset: 'top' | 'bottom' | 'left' | 'right') => {
    const paths = {
      top: { startAngle: -60, endAngle: 60, orientation: 'outward' as const },
      bottom: { startAngle: 240, endAngle: 120, orientation: 'inward' as const },
      left: { startAngle: 210, endAngle: 330, orientation: 'outward' as const },
      right: { startAngle: 30, endAngle: 150, orientation: 'outward' as const },
    };
    updateCurved(id, paths[preset]);
  };
  const addCurvedText = (preset: 'top' | 'bottom' | 'left' | 'right' = 'top') => {
    const id = uid();
    const paths = { top: [-60, 60, 'outward'], bottom: [240, 120, 'inward'], left: [210, 330, 'outward'], right: [30, 150, 'outward'] } as const;
    const [startAngle, endAngle, orientation] = paths[preset];
    setCurvedLayers(prev => [...prev, { id, name: `Custom ${preset} arc`, content: 'CIRCULAR TEXT', x: CENTER, y: CENTER, radius: 190, radiusY: 160, startAngle, endAngle, rotation: 0, fontSize: 20, letterSpacing: 2, fontWeight: 'bold', orientation, separator: '', separatorPlacement: 'gap', separatorAngle: 180, separatorOffset: 30, opacity: 1, zIndex: 50 + prev.length }]);
    setSelectedCurvedId(id);
    setSelectedShapeId(null); setSelectedContentId(null); setSelectedSystemId(null);
  };

  const changeStampType = (next: string) => {
    setStampType(next);
    setCenterText(next);
    setContentLayers(prev => prev.map(layer => layer.id === 'stamp-type' ? { ...layer, content: next } : layer));
  };

  const addContent = (type: 'text' | 'image') => {
    const id = uid();
    const layer: ContentLayer = { id, type, name: type === 'text' ? 'Custom text' : 'Emblem / logo', content: type === 'text' ? 'CUSTOM TEXT' : undefined, assetId: '', x: CENTER, y: CENTER, width: type === 'text' ? 360 : 90, height: type === 'text' ? 40 : 90, fontSize: 18, fontWeight: 'bold', letterSpacing: 1, align: 'middle', rotation: 0, opacity: 1, zIndex: 50 + contentLayers.length };
    setContentLayers(prev => [...prev, layer]);
     setSelectedContentId(id);
     setSelectedShapeId(null); setSelectedCurvedId(null); setSelectedSystemId(null);
  };

  const addSeparator = () => {
    const id = uid();
    setContentLayers(prev => [...prev, { id, type: 'text', name: 'Independent separator', content: '★', x: CENTER, y: CENTER + 150, width: 40, height: 40, fontSize: 24, fontWeight: 'bold', letterSpacing: 0, align: 'middle', rotation: 0, opacity: 1, zIndex: 55 + prev.length }]);
    setSelectedContentId(id);
     setSelectedShapeId(null); setSelectedCurvedId(null); setSelectedSystemId(null);
  };

  const uploadAsset = async (file?: File) => {
    if (!file) return;
    try {
      const res = await stampEngineApi.uploadPlatformAsset(file, file.name.replace(/\.[^.]+$/, ''), 'LOGO');
      setAssets(prev => [res.data, ...prev]);
      const id = uid();
      setContentLayers(prev => [...prev, { id, type: 'image', name: file.name, assetId: res.data.id, url: res.data.url, x: CENTER, y: CENTER, width: 100, height: 100, fontSize: 12, fontWeight: 'normal', letterSpacing: 0, align: 'middle', rotation: 0, opacity: 1, zIndex: 50 + prev.length }]);
       setSelectedContentId(id);
       setSelectedShapeId(null); setSelectedCurvedId(null); setSelectedSystemId(null);
     } catch (err: any) {
       if (file.size <= 2 * 1024 * 1024 && ['image/png', 'image/svg+xml', 'image/webp'].includes(file.type)) {
         const url = await new Promise<string>((resolve, reject) => {
           const reader = new FileReader();
           reader.onload = () => resolve(String(reader.result));
           reader.onerror = reject;
           reader.readAsDataURL(file);
         });
         const id = uid();
         setContentLayers(prev => [...prev, { id, type: 'image', name: file.name, assetId: '', url, x: CENTER, y: CENTER, width: 100, height: 100, fontSize: 12, fontWeight: 'normal', letterSpacing: 0, align: 'middle', rotation: 0, opacity: 1, zIndex: 50 + prev.length }]);
         setSelectedContentId(id);
         setSelectedShapeId(null); setSelectedCurvedId(null); setSelectedSystemId(null);
         setMessage('Logo added to this draft. The server upload was unavailable, so it will be saved with the draft.');
       } else {
         setMessage(err?.response?.data?.message || err?.message || 'Could not upload emblem');
       }
     }
  };

  const getCoords = (e: { clientX: number; clientY: number }) => {
    const el = previewRef.current;
    if (!el) return { cx: 0, cy: 0 };
    const rect = el.getBoundingClientRect();
    return { cx: (e.clientX - rect.left) * (CANVAS / rect.width), cy: (e.clientY - rect.top) * (CANVAS / rect.height) };
  };
  const dragPos = useRef<{ id: string; startX: number; startY: number; x: number; y: number } | null>(null);
  const startStampDrag = (e: React.PointerEvent) => {
    const c = getCoords(e);
    stampDragRef.current = { startX: c.cx, startY: c.cy, ox: stampOffsetX, oy: stampOffsetY };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPreviewDown = (e: React.PointerEvent) => {
    if (busy) return;
    if (inlineEditId) {
      (document.activeElement as HTMLElement | null)?.blur();
      setInlineEditId(null);
    }
    if (moveStampMode || e.shiftKey) {
      e.preventDefault();
      startStampDrag(e);
      return;
    }
    const layer = selectedShapeId ? shapes.find(s => s.id === selectedShapeId) : selectedContentId ? contentLayers.find(l => l.id === selectedContentId) : selectedCurvedId ? curvedLayers.find(l => l.id === selectedCurvedId) : null;
    const systemLayer = selectedSystemId ? systemPositions[selectedSystemId] : null;
    if (!layer && !systemLayer) return;
    const c = getCoords(e);
    dragPos.current = { id: layer?.id || selectedSystemId || '', startX: c.cx, startY: c.cy, x: layer?.x ?? systemLayer!.x, y: layer?.y ?? systemLayer!.y };
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPreviewMove = (e: React.PointerEvent) => {
    const c = getCoords(e);
    if (stampDragRef.current) {
      const s = stampDragRef.current;
      const halfW = outerRadius;
      const halfH = outerShape === 'circle' ? outerRadius : outerRadius * 0.7;
      const maxX = Math.max(0, CENTER - halfW - 8);
      const maxY = Math.max(0, CENTER - halfH - 8);
      const clampOffset = (value: number, limit: number) => Math.max(-limit, Math.min(limit, Math.round(value)));
      setStampOffsetX(clampOffset(s.ox + c.cx - s.startX, maxX));
      setStampOffsetY(clampOffset(s.oy + c.cy - s.startY, maxY));
      return;
    }
    if (!dragPos.current) return;
    const dx = c.cx - dragPos.current.startX;
    const dy = c.cy - dragPos.current.startY;
    if (selectedShapeId) updateShape(dragPos.current.id, {
      x: Math.max(0, Math.min(CANVAS, dragPos.current.x + dx)),
      y: Math.max(0, Math.min(CANVAS, dragPos.current.y + dy)),
    });
    else if (selectedContentId) updateContent(dragPos.current.id, { x: Math.max(0, Math.min(CANVAS, dragPos.current.x + dx)), y: Math.max(0, Math.min(CANVAS, dragPos.current.y + dy)) });
    else if (selectedSystemId) setSystemPositions(prev => ({ ...prev, [selectedSystemId]: { ...prev[selectedSystemId], x: Math.max(0, Math.min(CANVAS, dragPos.current!.x + dx)), y: Math.max(0, Math.min(CANVAS, dragPos.current!.y + dy)) } }));
    else updateCurved(dragPos.current.id, { x: Math.max(0, Math.min(CANVAS, dragPos.current.x + dx)), y: Math.max(0, Math.min(CANVAS, dragPos.current.y + dy)) });
  };
  const onPreviewUp = () => { dragPos.current = null; stampDragRef.current = null; };

  const getItemBounds = (item: DesignerItem) => {
    if ('shape' in item) {
      const isCircle = item.shape === 'circle';
      return {
        x: item.x, y: item.y,
        width: isCircle ? item.size : (item.width ?? item.size),
        height: isCircle ? item.size : (item.height ?? item.size),
      };
    }
    if ('radius' in item) {
      const ry = item.radiusY ?? item.radius;
      return arcBounds(item.x, item.y, item.radius, ry, item.startAngle, item.endAngle, item.fontSize);
    }
    if (item.type === 'image') return { x: item.x, y: item.y, width: item.width, height: item.height };
    const width = Math.max(48, item.width, (item.content || item.name).length * item.fontSize * 0.62 + item.letterSpacing * 2);
    const height = Math.max(28, item.height, item.fontSize * 1.6);
    const offset = item.align === 'start' ? width / 2 : item.align === 'end' ? -width / 2 : 0;
    return { x: item.x + offset, y: item.y, width, height };
  };

  const getSystemBounds = (id: SystemLayerId) => {
    const position = systemPositions[id];
    const baseFontSize = id === 'date' ? 12 : 11;
    const scale = Math.max(0.35, position.fontSize / baseFontSize);
    return {
      x: position.x,
      y: position.y,
      width: (id === 'date' ? 210 : 150) * scale,
      height: (id === 'date' ? 44 : 24) * scale,
    };
  };

  const selectDesignerItem = (kind: 'shape' | 'content' | 'curved' | 'system', id: string) => {
    setSelectedShapeId(kind === 'shape' ? id : null);
    setSelectedContentId(kind === 'content' ? id : null);
    setSelectedCurvedId(kind === 'curved' ? id : null);
    setSelectedSystemId(kind === 'system' ? id as SystemLayerId : null);
  };

  const isEditableItem = (kind: 'shape' | 'content' | 'curved', item: DesignerItem) =>
    kind === 'curved' || (kind === 'content' && (item as ContentLayer).type === 'text') || (kind === 'shape' && (item as ShapeLayer).shape === 'textbox');

  const beginItemInteraction = (kind: 'shape' | 'content' | 'curved', item: DesignerItem, handle: ResizeHandle | null, e: React.PointerEvent) => {
    if (busy) return;
    e.preventDefault();
    e.stopPropagation();
    if (moveStampMode || e.shiftKey) {
      setInlineEditId(null);
      startStampDrag(e);
      return;
    }
    selectDesignerItem(kind, item.id);
    if (inlineEditId && inlineEditId !== item.id) setInlineEditId(null);
    if (!handle && isEditableItem(kind, item)) {
      const now = Date.now();
      const prev = lastPointerDownRef.current;
      if (prev && prev.id === item.id && now - prev.time < 350) {
        lastPointerDownRef.current = null;
        setInlineEditId(item.id);
        return;
      }
      lastPointerDownRef.current = { id: item.id, time: now };
    }
    const bounds = getItemBounds(item);
    interactionRef.current = { kind, id: item.id, handle, startX: e.clientX, startY: e.clientY, x: item.x, y: item.y, width: bounds.width, height: bounds.height, fontSize: 'fontSize' in item && typeof item.fontSize === 'number' ? item.fontSize : 18 };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const beginSystemInteraction = (id: SystemLayerId, handle: ResizeHandle | null, e: React.PointerEvent) => {
    if (busy) return;
    e.preventDefault();
    e.stopPropagation();
    if (moveStampMode || e.shiftKey) {
      setInlineEditId(null);
      startStampDrag(e);
      return;
    }
    if (inlineEditId) setInlineEditId(null);
    selectDesignerItem('system', id);
    const position = systemPositions[id];
    const bounds = getSystemBounds(id);
    interactionRef.current = { kind: 'system', id, handle, startX: e.clientX, startY: e.clientY, x: position.x, y: position.y, width: bounds.width, height: bounds.height, fontSize: position.fontSize };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const interaction = interactionRef.current;
      if (!interaction || !previewRef.current) return;
      const rect = previewRef.current.getBoundingClientRect();
      const dx = (e.clientX - interaction.startX) * CANVAS / rect.width;
      const dy = (e.clientY - interaction.startY) * CANVAS / rect.height;
      const clamp = (value: number) => Math.max(0, Math.min(CANVAS, Math.round(value)));
      const h = interaction.handle;
      if (!h) {
        const x = clamp(interaction.x + dx);
        const y = clamp(interaction.y + dy);
        if (interaction.kind === 'system') setSystemPositions(prev => ({ ...prev, [interaction.id as SystemLayerId]: { ...prev[interaction.id as SystemLayerId], x, y } }));
        else if (interaction.kind === 'shape') updateShape(interaction.id, { x, y });
        else if (interaction.kind === 'content') updateContent(interaction.id, { x, y });
        else updateCurved(interaction.id, { x, y });
        return;
      }
      const horizontal = h.includes('e') || h.includes('w');
      const vertical = h.includes('n') || h.includes('s');
      const nextWidth = Math.max(24, interaction.width + (h.includes('e') ? dx : h.includes('w') ? -dx : 0));
      const nextHeight = Math.max(24, interaction.height + (h.includes('s') ? dy : h.includes('n') ? -dy : 0));
      const ratioX = nextWidth / Math.max(1, interaction.width);
      const ratioY = nextHeight / Math.max(1, interaction.height);
      const scale = horizontal && vertical ? Math.max(ratioX, ratioY) : horizontal ? ratioX : ratioY;
      const centerX = clamp(interaction.x + (horizontal ? dx / 2 : 0));
      const centerY = clamp(interaction.y + (vertical ? dy / 2 : 0));
      if (interaction.kind === 'system') {
        setSystemPositions(prev => ({
          ...prev,
          [interaction.id as SystemLayerId]: {
            x: centerX,
            y: centerY,
            fontSize: Math.max(6, Math.round(interaction.fontSize * scale)),
          },
        }));
      } else if (interaction.kind === 'shape') {
        const shape = shapes.find(item => item.id === interaction.id);
        if (!shape) return;
        if (shape.shape === 'circle') {
          const nextSize = Math.round(horizontal && vertical ? Math.max(nextWidth, nextHeight) : horizontal ? nextWidth : nextHeight);
          updateShape(shape.id, { x: centerX, y: centerY, size: nextSize, width: nextSize, height: nextSize });
        } else {
          updateShape(shape.id, { x: centerX, y: centerY, width: Math.round(nextWidth), height: Math.round(nextHeight) });
        }
      } else if (interaction.kind === 'content') {
        const item = contentLayers.find(layer => layer.id === interaction.id);
        if (!item) return;
        const xShift = item.type === 'text'
          ? item.align === 'start' ? (h.includes('w') ? dx : 0)
            : item.align === 'end' ? (h.includes('e') ? dx : 0)
              : (horizontal ? dx / 2 : 0)
          : (horizontal ? dx / 2 : 0);
        updateContent(item.id, {
          x: clamp(interaction.x + xShift),
          y: centerY,
          width: Math.round(nextWidth),
          height: Math.round(nextHeight),
          ...(item.type === 'text' ? { fontSize: Math.max(6, Math.round(interaction.fontSize * scale)) } : {}),
        });
      } else {
        const curved = curvedLayers.find(layer => layer.id === interaction.id);
        if (!curved) return;
        const patch: Partial<CurvedTextLayer> = {};
        if (horizontal) patch.radius = Math.max(20, Math.round(curved.radius * ratioX));
        if (vertical) patch.radiusY = Math.max(20, Math.round((curved.radiusY ?? curved.radius) * ratioY));
        updateCurved(curved.id, patch);
      }
    };
    const end = () => { interactionRef.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [shapes, contentLayers, curvedLayers, systemPositions]);

  const handleStyles: Record<ResizeHandle, React.CSSProperties> = {
    n: { left: '50%', top: 0, cursor: 'ns-resize' }, ne: { right: 0, top: 0, cursor: 'nesw-resize' },
    e: { right: 0, top: '50%', cursor: 'ew-resize' }, se: { right: 0, bottom: 0, cursor: 'nwse-resize' },
    s: { left: '50%', bottom: 0, cursor: 'ns-resize' }, sw: { left: 0, bottom: 0, cursor: 'nesw-resize' },
    w: { left: 0, top: '50%', cursor: 'ew-resize' }, nw: { left: 0, top: 0, cursor: 'nwse-resize' },
  };
  const handles = Object.keys(handleStyles) as ResizeHandle[];

  const renderItemOverlay = (kind: 'shape' | 'content' | 'curved', item: DesignerItem) => {
    const bounds = getItemBounds(item);
    const selected = (kind === 'shape' && selectedShapeId === item.id) || (kind === 'content' && selectedContentId === item.id) || (kind === 'curved' && selectedCurvedId === item.id);
    const borderOnly = kind === 'shape' && (item as ShapeLayer).fill === 'none';
    return <div key={`${kind}-${item.id}`} className={`absolute border ${borderOnly ? 'pointer-events-none border-transparent' : selected ? 'border-violet-500' : 'border-transparent hover:border-violet-300'}`} style={{ left: `${((bounds.x - bounds.width / 2 + stampOffsetX) / CANVAS) * 100}%`, top: `${((bounds.y - bounds.height / 2 + stampOffsetY) / CANVAS) * 100}%`, width: `${(bounds.width / CANVAS) * 100}%`, height: `${(bounds.height / CANVAS) * 100}%`, touchAction: 'none', zIndex: selected ? 500 : Math.max(0, item.zIndex) }} onPointerDown={e => beginItemInteraction(kind, item, null, e)}>
      {borderOnly && <div className={`pointer-events-auto absolute inset-0 border-4 ${selected ? 'border-violet-500' : 'border-transparent hover:border-violet-300'}`} onPointerDown={e => beginItemInteraction(kind, item, null, e)} />}
      {selected && handles.map(handle => <span key={handle} onPointerDown={e => beginItemInteraction(kind, item, handle, e)} className="pointer-events-auto absolute block h-4 w-4 -translate-x-1/2 -translate-y-1/2 touch-none rounded-md border-2 border-violet-600 bg-white shadow-sm sm:h-3 sm:w-3 sm:rounded-sm" style={handleStyles[handle]} />)}
    </div>;
  };

  const renderSystemOverlay = (id: SystemLayerId) => {
    const bounds = getSystemBounds(id);
    const selected = selectedSystemId === id;
    return <div key={`system-${id}`} className={`absolute border cursor-move ${selected ? 'border-violet-500' : 'border-transparent hover:border-violet-300'}`} style={{ left: `${((bounds.x - bounds.width / 2 + stampOffsetX) / CANVAS) * 100}%`, top: `${((bounds.y - bounds.height / 2 + stampOffsetY) / CANVAS) * 100}%`, width: `${(bounds.width / CANVAS) * 100}%`, height: `${(bounds.height / CANVAS) * 100}%`, touchAction: 'none', zIndex: selected ? 500 : (id === 'date' ? 40 : 41) }} onPointerDown={e => beginSystemInteraction(id, null, e)}>
      {selected && handles.map(handle => <span key={handle} onPointerDown={e => beginSystemInteraction(id, handle, e)} className="absolute block h-4 w-4 -translate-x-1/2 -translate-y-1/2 touch-none rounded-md border-2 border-violet-600 bg-white shadow-sm sm:h-3 sm:w-3 sm:rounded-sm" style={handleStyles[handle]} />)}
    </div>;
  };

  const renderInlineEditor = () => {
    if (!inlineEditId) return null;
    const shape = shapes.find(s => s.id === inlineEditId);
    const content = shape ? null : contentLayers.find(l => l.id === inlineEditId);
    const curved = shape || content ? null : curvedLayers.find(l => l.id === inlineEditId);
    if (!shape && !content && !curved) return null;
    const item: DesignerItem = (shape || content || curved)!;
    const bounds = getItemBounds(item);
    const value = shape ? (shape.content || '') : content ? (content.content || '') : (curved!.content || '');
    const isBox = Boolean(shape && shape.shape === 'textbox');
    const fontSize = shape ? (shape.fontSize ?? 22) : content ? content.fontSize : curved!.fontSize;
    const fontFamily = content ? 'sans-serif' : curved ? 'serif' : 'sans-serif';
    const commit = (next: string) => {
      if (shape) updateShape(shape.id, { content: next });
      else if (content) updateContent(content.id, { content: next });
      else if (curved) updateCurved(curved.id, { content: next });
    };
    return (
      <textarea
        key={`inline-${inlineEditId}`}
        autoFocus
        value={value}
        onChange={e => commit(e.target.value)}
        onFocus={e => e.currentTarget.select()}
        onBlur={() => setInlineEditId(null)}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey && !isBox)) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        onPointerDown={e => e.stopPropagation()}
        className="absolute z-[1200] resize-none rounded border-2 border-violet-500 bg-white/95 p-1 text-gray-900 shadow-lg outline-none"
        style={{
          left: `${((bounds.x - bounds.width / 2 + stampOffsetX) / CANVAS) * 100}%`,
          top: `${((bounds.y - bounds.height / 2 + stampOffsetY) / CANVAS) * 100}%`,
          width: `${Math.max(8, (bounds.width / CANVAS) * 100)}%`,
          height: `${Math.max(5, (bounds.height / CANVAS) * 100)}%`,
          minWidth: 90,
          minHeight: 32,
          fontSize: `${Math.max(10, fontSize * zoom)}px`,
          fontFamily,
          fontWeight: 'bold',
          lineHeight: isBox ? 1.2 : 1.4,
          textAlign: shape || curved ? 'center' : 'left',
        }}
      />
    );
  };

  const addShape = (shape: ShapeKind) => {
    const id = uid();
    const isBox = shape === 'textbox';
    setShapes(prev => [...prev, {
      id, shape, x: CENTER, y: CENTER, size: isBox ? 100 : 110,
      width: isBox ? 300 : undefined, height: isBox ? 90 : undefined,
      fill: isBox ? 'none' : inkColor, stroke: isBox ? inkColor : undefined, strokeWidth: isBox ? 2 : 0,
      rotation: 0, opacity: 1, zIndex: 20 + prev.length,
      innerRatio: shape === 'star' || shape.startsWith('star') ? 0.5 : undefined,
      content: isBox ? 'Type here…' : undefined, fontSize: isBox ? 22 : undefined, fontWeight: isBox ? 'bold' : undefined, rx: isBox ? 6 : undefined,
    }]);
    setSelectedShapeId(id);
    setSelectedContentId(null);
    setSelectedCurvedId(null);
    setSelectedSystemId(null);
  };

  const save = async () => {
    if (!name.trim()) { setMessage('Give the stamp a name first.'); return; }
    setBusy(true);
    try {
      if (editingId) {
        await stampMarketplaceApi.adminPlatformUpdate(editingId, { name: name.trim(), configJson });
      } else {
        const res = await stampMarketplaceApi.adminPlatformCreate({ name: name.trim(), configJson });
        setEditingId(res.data?.id);
      }
       setMessage('Stamp draft saved. It is not available to schools until published.');
      void load();
    } catch (err: any) {
      const detail = err?.response?.data?.message || err?.message || 'Could not save stamp';
      setMessage(Array.isArray(detail) ? detail.join(', ') : String(detail));
    }
    finally { setBusy(false); }
  };

  const publish = async () => {
    if (!editingId) {
      setMessage('Save the stamp first, then publish.');
      return;
    }
    setPublishing(true);
    try {
      await stampMarketplaceApi.adminPublish(editingId, {
        name: name.trim(), description, category, minTier,
        tags: [category, 'advanced', 'platform'],
      });
      setMessage('Published to the Stamp Marketplace. STANDARD/PREMIUM schools can now install it.');
      setShowPublish(false);
    } catch (err: any) { setMessage(err?.response?.data?.message || 'Could not publish'); }
    finally { setPublishing(false); }
  };

  const hasSelection = Boolean(selectedShapeId || selectedContentId || selectedCurvedId || selectedSystemId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Advanced Stamp Designer</h1>
        <p className="text-sm text-gray-500 mt-1">Author a realistic, layer-based institutional stamp with the free-position shape tool, then publish it to STANDARD + PREMIUM schools via the Stamp Marketplace.</p>
      </div>

      {message && <div className="text-sm px-4 py-2 rounded-lg bg-blue-50 text-blue-800">{message}</div>}
      {renderMsg && <div className="text-sm px-4 py-2 rounded-lg bg-red-50 text-red-700">{renderMsg}</div>}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={undo} disabled={historyIndex <= 0} title="Undo (Ctrl+Z)" className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium hover:bg-gray-50 disabled:opacity-40">↶ Undo</button>
        <button type="button" onClick={redo} disabled={historyIndex >= historyRef.current.length - 1} title="Redo (Ctrl+Y)" className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium hover:bg-gray-50 disabled:opacity-40">↷ Redo</button>
        <span className="text-[11px] text-gray-400">Double-click text or a text box to edit · Shift+drag or Move stamp mode repositions the whole stamp</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr_280px] gap-6">
        {/* Left: template + stamp details */}
        <div className="order-2 lg:order-1 space-y-4 min-w-0">
          <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Save / load</h2>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Platform stamp name" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
            <button onClick={save} disabled={busy} className="w-full rounded-lg bg-violet-700 text-white py-2.5 font-semibold disabled:opacity-50">{busy ? 'Saving…' : 'Save Draft'}</button>
            <select onChange={e => { const t = templates.find(x => x.id === e.target.value); if (t) selectTemplate(t); }} value={editingId || ''} className="w-full border border-gray-300 rounded-lg px-2 py-2 text-sm">
              <option value="">— Load existing —</option>
              {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Outer shape</h2>
            <div className="grid grid-cols-3 gap-2">
              {(['circle', 'rectangle', 'oval'] as const).map(s => (
                <button key={s} onClick={() => setOuterShape(s)} className={`px-2 py-1.5 text-xs border rounded-lg capitalize ${outerShape === s ? 'bg-violet-50 border-violet-400 text-violet-700' : 'hover:bg-gray-50'}`}>{s}</button>
              ))}
            </div>
            <div className="rounded-lg bg-violet-50/70 border border-violet-100 p-2.5 space-y-2">
              <label className="flex items-center gap-2 text-xs font-medium text-violet-900">
                <input type="checkbox" checked={moveStampMode} onChange={e => setMoveStampMode(e.target.checked)} />
                Move whole stamp (or hold Shift and drag canvas)
              </label>
              <div className="grid grid-cols-2 gap-2 text-xs text-gray-600">
                <label>Offset X<input type="number" min={-300} max={300} value={stampOffsetX} onChange={e => setStampOffsetX(parseInt(e.target.value) || 0)} className="mt-1 w-full border rounded px-2 py-1" /></label>
                <label>Offset Y<input type="number" min={-300} max={300} value={stampOffsetY} onChange={e => setStampOffsetY(parseInt(e.target.value) || 0)} className="mt-1 w-full border rounded px-2 py-1" /></label>
              </div>
              <button type="button" onClick={() => { setStampOffsetX(0); setStampOffsetY(0); }} className="text-[10px] px-2 py-0.5 border rounded bg-white hover:bg-gray-50">Centre stamp</button>
            </div>
            <label className="block text-xs text-gray-600">Radius: {outerRadius}px<input className="w-full" type="range" min="140" max="380" value={outerRadius} onChange={e => setOuterRadius(Number(e.target.value))} /></label>
            {outerShape === 'circle' && <label className="block text-xs text-gray-600">Inner circle radius: {innerRadius}px<input className="w-full" type="range" min="30" max={Math.max(30, outerRadius - 4)} value={Math.min(innerRadius, outerRadius - 4)} onChange={e => setInnerRadius(Number(e.target.value))} /></label>}
            <label className="block text-xs text-gray-600">Ink colour<input type="color" value={inkColor} onChange={e => setInkColor(e.target.value)} className="mt-1 w-full h-8 rounded cursor-pointer" /></label>
            <label className="block text-xs text-gray-600">Border colour<input type="color" value={borderColor} onChange={e => setBorderColor(e.target.value)} className="mt-1 w-full h-8 rounded cursor-pointer" /></label>
            <label className="block text-xs text-gray-600">Border width: {borderWidth}<input className="w-full" type="range" min="2" max="12" value={borderWidth} onChange={e => setBorderWidth(Number(e.target.value))} /></label>
            <label className="block text-xs text-gray-600">Ink texture: {Math.round(noiseAmount * 100)}%<input className="w-full" type="range" min="0" max="1" step="0.05" value={noiseAmount} onChange={e => setNoiseAmount(Number(e.target.value))} /></label>
            <label className="flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" checked={logoTreatment === 'ink'} onChange={e => setLogoTreatment(e.target.checked ? 'ink' : 'original')} /> Convert uploaded logos to ink</label>
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Text</h2>
            <label className="block text-xs text-gray-600">Center<input value={centerText} onChange={e => setCenterText(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" /></label>
             <label className="block text-xs text-gray-600">Stamp type<select value={stampType} onChange={e => changeStampType(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm">{STAMP_TYPES.map(type => <option key={type}>{type}</option>)}</select></label>
            <label className="block text-xs text-gray-600">Center sub<input value={centerSub} onChange={e => setCenterSub(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" /></label>
          </section>
          <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
             <div className="flex items-center justify-between"><h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Circular text</h2><div className="flex flex-wrap gap-1"><button onClick={() => addCurvedText('top')} className="px-2 py-1 text-[11px] border rounded text-violet-700">+ Top</button><button onClick={() => addCurvedText('bottom')} className="px-2 py-1 text-[11px] border rounded text-violet-700">+ Bottom</button><button onClick={() => addCurvedText('left')} className="px-2 py-1 text-[11px] border rounded text-violet-700">+ Left</button><button onClick={() => addCurvedText('right')} className="px-2 py-1 text-[11px] border rounded text-violet-700">+ Right</button></div></div>
            <p className="text-[10px] text-gray-400">Select an arc to edit its path, radius, angle range, size, and exact center. Drag it on the preview to reposition it.</p>
             <div className="space-y-1">{curvedLayers.map(layer => <div key={layer.id} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer ${selectedCurvedId === layer.id ? 'bg-violet-50 ring-1 ring-violet-300' : 'hover:bg-gray-50'}`} onClick={() => { setSelectedCurvedId(layer.id); setSelectedShapeId(null); setSelectedContentId(null); setSelectedSystemId(null); }}><span className="flex-1 truncate">{layer.name}</span><button onClick={e => { e.stopPropagation(); setCurvedLayers(prev => prev.filter(x => x.id !== layer.id)); }} className="text-red-500">✕</button></div>)}</div>
             {curvedLayers.find(l => l.id === selectedCurvedId) && (() => { const sel = curvedLayers.find(l => l.id === selectedCurvedId)!; return <div className="border-t pt-2 space-y-2 text-xs text-gray-600"><label className="block">Name<input value={sel.name} onChange={e => updateCurved(sel.id, { name: e.target.value })} className="mt-1 w-full border rounded px-2 py-1.5" /></label><label className="block">Text<input value={sel.content} onChange={e => updateCurved(sel.id, { content: e.target.value })} className="mt-1 w-full border rounded px-2 py-1.5" /></label><div className="grid grid-cols-2 gap-2"><label>Center X<input type="number" value={sel.x} onChange={e => updateCurved(sel.id, { x: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Center Y<input type="number" value={sel.y} onChange={e => updateCurved(sel.id, { y: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Radius<input type="number" min={20} value={sel.radius} onChange={e => updateCurved(sel.id, { radius: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Font size<input type="number" min={6} value={sel.fontSize} onChange={e => updateCurved(sel.id, { fontSize: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Start angle<input type="number" value={sel.startAngle} onChange={e => updateCurved(sel.id, { startAngle: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>End angle<input type="number" value={sel.endAngle} onChange={e => updateCurved(sel.id, { endAngle: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Rotation°<input type="number" value={sel.rotation} onChange={e => updateCurved(sel.id, { rotation: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label></div><div className="grid grid-cols-2 gap-2"><label>Letter spacing<input type="number" value={sel.letterSpacing} onChange={e => updateCurved(sel.id, { letterSpacing: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Direction<select value={sel.orientation} onChange={e => updateCurved(sel.id, { orientation: e.target.value as CurvedTextLayer['orientation'] })} className="mt-1 w-full border rounded px-2 py-1"><option value="outward">Outward</option><option value="inward">Inward</option></select></label></div><div className="grid grid-cols-2 gap-2"><label>Separator<select value={SEPARATOR_OPTIONS.includes(sel.separator) ? sel.separator : ''} onChange={e => updateCurved(sel.id, { separator: e.target.value })} className="mt-1 w-full border rounded px-2 py-1.5">{SEPARATOR_OPTIONS.map((separator, index) => <option key={`${separator}-${index}`} value={separator}>{separator || 'None'}</option>)}</select></label><label>Custom separator<input value={SEPARATOR_OPTIONS.includes(sel.separator) ? '' : sel.separator} onChange={e => updateCurved(sel.id, { separator: e.target.value })} placeholder="Any symbol or text" className="mt-1 w-full border rounded px-2 py-1.5" /></label></div><div className="grid grid-cols-2 gap-2"><label>Placement<select value={sel.separatorPlacement} onChange={e => updateCurved(sel.id, { separatorPlacement: e.target.value as CurvedTextLayer['separatorPlacement'] })} className="mt-1 w-full border rounded px-2 py-1"><option value="gap">Gap center</option><option value="ends">Both arc ends</option><option value="custom">Custom angle</option></select></label><label>Custom angle<input type="number" value={sel.separatorAngle} disabled={sel.separatorPlacement !== 'custom'} onChange={e => updateCurved(sel.id, { separatorAngle: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1 disabled:bg-gray-100" /></label></div><label className="block">End offset: {sel.separatorOffset}°<input type="range" min="0" max="60" value={sel.separatorOffset} onChange={e => updateCurved(sel.id, { separatorOffset: Number(e.target.value) })} className="w-full" /></label></div>; })()}
          </section>

          {curvedLayers.find(l => l.id === selectedCurvedId) && (() => {
            const sel = curvedLayers.find(l => l.id === selectedCurvedId)!;
            return (
              <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
                <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Oval / arc shape</h2>
                <div className="grid grid-cols-2 gap-2 text-xs text-gray-600">
                  <label>Radius X<input type="number" min={20} value={sel.radius} onChange={e => updateCurved(sel.id, { radius: Math.max(20, Number(e.target.value) || 20) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                  <label>Radius Y<input type="number" min={20} value={sel.radiusY ?? sel.radius} onChange={e => updateCurved(sel.id, { radiusY: Math.max(20, Number(e.target.value) || 20) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => updateCurved(sel.id, { radiusY: sel.radius })} className="px-2 py-1 text-[11px] border rounded text-violet-700 hover:bg-violet-50">Make circular</button>
                  <button type="button" onClick={() => updateCurved(sel.id, { radiusY: Math.max(20, Math.round(sel.radius * 0.76)) })} className="px-2 py-1 text-[11px] border rounded text-violet-700 hover:bg-violet-50">Fit oval (0.76×Y)</button>
                </div>
                <p className="text-[10px] text-gray-400">Curved text now follows an ellipse so it stays inside oval stamps. Drag only the bounds, not the whole arc text box; horizontal and vertical handles adjust Radius X and Radius Y separately.</p>
              </section>
            );
          })()}

          <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Shape tool</h2>
            <select onChange={e => addShape(e.target.value as ShapeKind)} value="" className="w-full border border-gray-300 rounded-lg px-2 py-2 text-sm">
              <option value="">+ Add a secondary shape…</option>
              {SHAPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            {shapes.length === 0 && <p className="text-[11px] text-gray-400">Add shields, stars, hexagons, diamonds, boxes… then drag them on the canvas and recolor to the ink.</p>}
             <div className="space-y-1 max-h-40 overflow-y-auto">
                {shapes.map(s => (
                   <div key={s.id} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer ${selectedShapeId === s.id ? 'bg-violet-50 ring-1 ring-violet-300' : 'hover:bg-gray-50'}`} onClick={() => { setSelectedShapeId(s.id); setSelectedContentId(null); setSelectedCurvedId(null); setSelectedSystemId(null); }}>
                  <span className="flex-1 truncate text-gray-700">{s.shape}</span>
                  <span className="text-gray-400">z{s.zIndex}</span>
                  <button onClick={() => setShapes(prev => prev.filter(x => x.id !== s.id))} className="text-red-500 hover:text-red-700">✕</button>
                </div>
              ))}
            </div>
            {shapes.find(s => s.id === selectedShapeId) && (() => {
              const sel = shapes.find(s => s.id === selectedShapeId)!;
              return (
                <div className="space-y-2 text-xs text-gray-600 border-t pt-2">
                  <label className="block">Shape
                    <select value={sel.shape} onChange={e => updateShape(sel.id, { shape: e.target.value as ShapeKind })} className="mt-1 w-full border rounded-lg px-2 py-1.5">
                      {SHAPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  {sel.shape === 'textbox' && (
                    <label className="block">Text box content
                      <textarea value={sel.content || ''} onChange={e => updateShape(sel.id, { content: e.target.value })} rows={2} className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" placeholder="Type text here…" />
                    </label>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <label>Size<input type="number" min={20} max={400} value={sel.size} onChange={e => updateShape(sel.id, { size: parseInt(e.target.value) || 20 })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>Rotation°<input type="number" value={sel.rotation} onChange={e => updateShape(sel.id, { rotation: parseFloat(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>X<input type="number" value={sel.x} onChange={e => updateShape(sel.id, { x: parseInt(e.target.value) || 0 })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>Y<input type="number" value={sel.y} onChange={e => updateShape(sel.id, { y: parseInt(e.target.value) || 0 })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>Width<input type="number" min={10} value={sel.width ?? ''} placeholder="auto" onChange={e => updateShape(sel.id, { width: e.target.value ? parseInt(e.target.value) : undefined })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>Height<input type="number" min={10} value={sel.height ?? ''} placeholder="auto" onChange={e => updateShape(sel.id, { height: e.target.value ? parseInt(e.target.value) : undefined })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>Fill colour<input type="color" disabled={sel.fill === 'none'} value={sel.fill && sel.fill !== 'none' ? sel.fill : inkColor} onChange={e => updateShape(sel.id, { fill: e.target.value })} className="mt-1 w-full h-8 rounded cursor-pointer disabled:opacity-40" /></label>
                    <label>Outline colour<input type="color" value={sel.stroke || inkColor} onChange={e => updateShape(sel.id, { stroke: e.target.value, strokeWidth: sel.strokeWidth || 2 })} className="mt-1 w-full h-8 rounded cursor-pointer" /></label>
                    <label>Outline width<input type="number" min={0} max={12} step={0.5} value={sel.strokeWidth} onChange={e => updateShape(sel.id, { strokeWidth: parseFloat(e.target.value) || 0, stroke: sel.stroke || inkColor })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>Opacity<input type="number" min={0.1} max={1} step={0.05} value={sel.opacity} onChange={e => updateShape(sel.id, { opacity: parseFloat(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>Font size<input type="number" min={6} value={sel.fontSize ?? 22} onChange={e => updateShape(sel.id, { fontSize: parseInt(e.target.value) || 12 })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                    <label>Corner radius<input type="number" min={0} max={80} value={sel.rx ?? 0} onChange={e => updateShape(sel.id, { rx: parseInt(e.target.value) || 0 })} className="mt-1 w-full border rounded px-2 py-1" /></label>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={sel.fill === 'none'} onChange={e => updateShape(sel.id, { fill: e.target.checked ? 'none' : inkColor, strokeWidth: e.target.checked ? (sel.strokeWidth || 2) : sel.strokeWidth })} />
                    No fill (outline only — elements underneath stay clickable)
                  </label>
                  <p className="text-[10px] text-gray-400">Double-click a text box to edit its text inline. Drag to move; handles resize the box. Unfilled shapes only capture clicks on their border.</p>
                </div>
              );
            })()}
          </section>
          <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
             <div className="flex items-center justify-between"><h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Text & emblems</h2><div className="flex flex-wrap gap-1"><button onClick={() => addContent('text')} className="px-2 py-1 text-[11px] border rounded text-violet-700">+ Text</button><button onClick={addSeparator} className="px-2 py-1 text-[11px] border rounded text-violet-700">+ Separator</button><button onClick={() => addContent('image')} className="px-2 py-1 text-[11px] border rounded text-violet-700">+ Emblem</button></div></div>
            <input type="file" accept=".png,.svg,.webp" onChange={e => void uploadAsset(e.target.files?.[0])} className="block w-full text-[11px] text-gray-500" />
             <p className="text-[10px] text-gray-400">Add multiple logos or emblems and position each independently on the template.</p>
             <div className="space-y-1 max-h-36 overflow-y-auto">{contentLayers.map(layer => <div key={layer.id} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer ${selectedContentId === layer.id ? 'bg-violet-50 ring-1 ring-violet-300' : 'hover:bg-gray-50'}`} onClick={() => { setSelectedContentId(layer.id); setSelectedShapeId(null); setSelectedCurvedId(null); setSelectedSystemId(null); }}><span className="flex-1 truncate">{layer.name}</span><span className="text-gray-400">{layer.type}</span><button onClick={e => { e.stopPropagation(); setContentLayers(prev => prev.filter(x => x.id !== layer.id)); }} className="text-red-500">✕</button></div>)}</div>
             <div className="space-y-1 border-t pt-2"><p className="text-[10px] font-semibold text-gray-500 uppercase">System fields</p>{(['date', 'serial'] as SystemLayerId[]).map(id => <button key={id} onClick={() => { setSelectedSystemId(id); setSelectedContentId(null); setSelectedShapeId(null); setSelectedCurvedId(null); }} className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-left ${selectedSystemId === id ? 'bg-violet-50 ring-1 ring-violet-300' : 'hover:bg-gray-50'}`}><span className="flex-1">{id === 'date' ? 'Date / time' : 'Serial number'}</span><span className="text-gray-400">{Math.round(systemPositions[id].x)}, {Math.round(systemPositions[id].y)}</span></button>)}</div>
            {contentLayers.find(l => l.id === selectedContentId) && (() => { const sel = contentLayers.find(l => l.id === selectedContentId)!; return <div className="border-t pt-2 space-y-2 text-xs text-gray-600"><label className="block">Name<input value={sel.name} onChange={e => updateContent(sel.id, { name: e.target.value })} className="mt-1 w-full border rounded px-2 py-1.5" /></label>{sel.type === 'text' ? <label className="block">Text<input value={sel.content || ''} onChange={e => updateContent(sel.id, { content: e.target.value })} className="mt-1 w-full border rounded px-2 py-1.5" /></label> : <label className="block">Asset<select value={sel.assetId || ''} onChange={e => updateContent(sel.id, { assetId: e.target.value })} className="mt-1 w-full border rounded px-2 py-1.5"><option value="">Select uploaded emblem</option>{assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}<div className="grid grid-cols-2 gap-2"><label>X<input type="number" value={sel.x} onChange={e => updateContent(sel.id, { x: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Y<input type="number" value={sel.y} onChange={e => updateContent(sel.id, { y: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Width<input type="number" min={10} value={sel.width} onChange={e => updateContent(sel.id, { width: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Height<input type="number" min={10} value={sel.height} onChange={e => updateContent(sel.id, { height: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label></div>{sel.type === 'text' && <div className="grid grid-cols-2 gap-2"><label>Font size<input type="number" min={6} value={sel.fontSize} onChange={e => updateContent(sel.id, { fontSize: Number(e.target.value) })} className="mt-1 w-full border rounded px-2 py-1" /></label><label>Align<select value={sel.align} onChange={e => updateContent(sel.id, { align: e.target.value as ContentLayer['align'] })} className="mt-1 w-full border rounded px-2 py-1"><option value="start">Left</option><option value="middle">Center</option><option value="end">Right</option></select></label></div>}</div>; })()}
          </section>
        </div>

        {/* Center: live preview */}
        <div className="order-1 lg:order-2 bg-white rounded-xl border border-gray-200 p-3 sm:p-6 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Live preview</h2>
            <span className="text-[11px] text-gray-400">{Math.round(zoom * 100)}% · engine-rendered</span>
          </div>
          <div ref={previewWrapRef} className="overflow-auto max-h-[75vh] rounded-lg">
            <div className="mx-auto" style={{ width: `${CANVAS * zoom}px`, height: `${CANVAS * zoom}px` }}>
              <div
                ref={previewRef}
                className="rounded-lg select-none relative cursor-crosshair origin-top-left"
                style={{
                  width: CANVAS, height: CANVAS,
                  transform: `scale(${zoom})`,
                  touchAction: hasSelection ? 'none' : undefined,
                  backgroundImage: 'linear-gradient(45deg,#f0f0f0 25%,transparent 25%),linear-gradient(-45deg,#f0f0f0 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#f0f0f0 75%),linear-gradient(-45deg,transparent 75%,#f0f0f0 75%)',
                  backgroundSize: '16px 16px',
                  backgroundPosition: '0 0,0 8px,8px -8px,-8px 0',
                }}
                onPointerDown={onPreviewDown}
                onPointerMove={onPreviewMove}
                onPointerUp={onPreviewUp}
                onPointerCancel={onPreviewUp}
              >
                <div className="absolute inset-0 flex items-center justify-center [&>div]:h-full [&>div]:w-full [&>div>svg]:block [&>div>svg]:h-full [&>div>svg]:w-full">
                  <div dangerouslySetInnerHTML={{ __html: svg || '<span style="color:#9ca3af;font-size:13px">Rendering…</span>' }} />
                </div>
                <div className="absolute inset-0">
                  {[...curvedLayers].sort((a, b) => a.zIndex - b.zIndex).map(layer => renderItemOverlay('curved', layer))}
                  {[...shapes].sort((a, b) => a.zIndex - b.zIndex).map(layer => renderItemOverlay('shape', layer))}
                  {[...contentLayers].sort((a, b) => a.zIndex - b.zIndex).map(layer => renderItemOverlay('content', layer))}
                  {(['date', 'serial'] as SystemLayerId[]).map(renderSystemOverlay)}
                  {renderInlineEditor()}
                </div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 mt-3">
            <button onClick={() => { hasUserZoomed.current = true; setZoom(z => Math.max(0.35, z - 0.15)); }} className="px-2 py-1 text-xs border rounded hover:bg-gray-50">−</button>
            <button onClick={() => { hasUserZoomed.current = true; setZoom(z => Math.min(2, z + 0.15)); }} className="px-2 py-1 text-xs border rounded hover:bg-gray-50">＋</button>
             <span className="text-[11px] text-gray-400 ml-2">Tap to select · drag to move · handles resize · double-click text to edit · Shift+drag or Move stamp mode repositions whole stamp.</span>
          </div>
        </div>

        {/* Right: publish */}
        <div className="order-3 lg:order-3 space-y-4 min-w-0">
          <section className="bg-white rounded-xl border border-gray-200 p-4">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Publish to Marketplace</h2>
            <p className="text-[11px] text-gray-400 mt-1">Publishing makes this stamp available for STANDARD and PREMIUM schools to install into their own stamp libraries.</p>
            <button onClick={() => setShowPublish(v => !v)} className="mt-3 w-full rounded-lg bg-sky-600 text-white py-2.5 font-semibold">{showPublish ? 'Hide details' : 'Configure publish'}</button>
            {showPublish && (
              <div className="mt-3 space-y-3 text-xs text-gray-600">
                <label className="block">Description<textarea value={description} onChange={e => setDescription(e.target.value)} rows={2} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" /></label>
                <label className="block">Category
                  <select value={category} onChange={e => setCategory(e.target.value)} className="mt-1 w-full border rounded-lg px-2 py-1.5">
                    {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="block">Minimum tier
                  <select value={minTier} onChange={e => setMinTier(e.target.value)} className="mt-1 w-full border rounded-lg px-2 py-1.5">
                    {TIERS.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                <button onClick={() => void publish()} disabled={publishing} className="w-full rounded-lg bg-emerald-600 text-white py-2.5 font-semibold disabled:opacity-50">{publishing ? 'Publishing…' : 'Publish Stamp'}</button>
              </div>
            )}
          </section>
          <section className="bg-white rounded-xl border border-gray-200 p-4">
            <h2 className="font-semibold text-sm text-gray-700 uppercase tracking-wide">Saved platform stamps</h2>
            {listError && <p className="mt-2 text-[11px] text-red-600">{listError}</p>}
            <ul className="mt-2 divide-y divide-gray-100">
              {templates.length === 0 && <li className="py-2 text-xs text-gray-400">None yet. Save your first stamp above.</li>}
              {templates.map(t => (
                <li key={t.id} className="py-2 flex items-center gap-2 text-xs">
                  <span className={`flex-1 truncate ${editingId === t.id ? 'text-violet-700 font-medium' : 'text-gray-700'}`}>{t.name}</span><span className={`text-[10px] rounded px-1.5 py-0.5 ${t.status === 'PUBLISHED' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{t.status || 'DRAFT'}</span>
                  <span className="text-gray-400">v{t.version}</span>
                  <button onClick={() => selectTemplate(t)} className="text-violet-600 hover:underline">Edit</button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
