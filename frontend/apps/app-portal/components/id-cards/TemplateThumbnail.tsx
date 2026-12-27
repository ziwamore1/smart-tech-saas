'use client';

import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { IdCardDesign, IdElement } from '@/lib/id-cards/types';
import { SAMPLE_CARD_DATA, applyCardSettings, isElementActive, resolveElementText, resolveImageSource, type StudentCardData } from '@/lib/id-cards/bindings';
import { fitTextFontSize } from '@/lib/id-cards/text-fit';

function initialsFor(name?: string): string {
  const words = (name || 'School').split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((word) => word.charAt(0)).join('').toUpperCase() || 'S';
}

function BarcodeArt({ height, showText, value, textSize }: { height: number; showText: boolean; value: string; textSize: number }) {
  const modules = useMemo(() => {
    let seed = 17;
    for (const char of value || 'ID') seed = (seed * 31 + char.charCodeAt(0)) % 9973;
    return Array.from({ length: 61 }, (_, index) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      if (index === 0 || index === 60) return 1;
      return (seed >> 8) & 1;
    });
  }, [value]);
  const barHeight = showText ? height * 0.72 : height;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: '100%', height: '100%', background: '#ffffff' }}>
      <svg viewBox="0 0 61 10" preserveAspectRatio="none" style={{ width: '100%', height: barHeight, display: 'block' }}>
        {modules.map((bit, index) => (bit ? <rect key={index} x={index} y={0} width={0.72} height={10} fill="#101820" /> : null))}
      </svg>
      {showText ? (
        <span style={{ display: 'block', textAlign: 'center', fontSize: textSize, lineHeight: 1, letterSpacing: '0.04em', color: '#101820', fontFamily: 'Arial, sans-serif', fontWeight: 600, overflow: 'hidden', whiteSpace: 'nowrap' }}>
          {value}
        </span>
      ) : null}
    </div>
  );
}

function elementNode(element: IdElement, scale: number, cardHeight: number, data: StudentCardData, onStudentPhotoClick?: () => void) {
  if (!isElementActive(element, data)) return null;
  const canReplacePhoto = element.type === 'image' && element.binding === 'student.photo' && Boolean(onStudentPhotoClick);
  const box: CSSProperties = {
    position: 'absolute',
    left: element.x * scale,
    top: element.y * scale,
    width: element.width * scale,
    height: element.height * scale,
    transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
    transformOrigin: 'top left',
    zIndex: element.zIndex,
    pointerEvents: canReplacePhoto ? 'auto' : 'none',
  };

  if (element.type === 'shape') {
    if (element.shape === 'line') {
      return (
        <svg key={element.id} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', zIndex: element.zIndex, pointerEvents: 'none' }}>
          <line
            x1={element.x * scale}
            y1={element.y * scale}
            x2={(element.x + element.width) * scale}
            y2={(element.y + element.height) * scale}
            stroke={element.stroke}
            strokeWidth={Math.max(element.strokeWidth * scale, 0.6)}
            strokeLinecap="round"
          />
        </svg>
      );
    }
    if (element.shape === 'circle') {
      return (
        <div
          key={element.id}
          style={{
            ...box,
            borderRadius: '50%',
            background: element.fill,
            border: element.strokeWidth > 0 ? `${element.strokeWidth * scale}px solid ${element.stroke}` : undefined,
            boxSizing: 'border-box',
          }}
        />
      );
    }
    return (
      <div
        key={element.id}
        style={{
          ...box,
          background: element.fill,
          borderRadius: element.shape === 'rounded' ? element.cornerRadius * scale : 0,
          border: element.strokeWidth > 0 ? `${element.strokeWidth * scale}px solid ${element.stroke}` : undefined,
          boxSizing: 'border-box',
        }}
      />
    );
  }

  if (element.type === 'text') {
    const content = resolveElementText(element, data);
    const fittedSize = fitTextFontSize(content, element.width * scale, element.height * scale, element.fontSize * scale, element.fontWeight, element.fontFamily, 1.08);
    return (
      <div
        key={element.id}
        style={{
          ...box,
          display: 'flex',
          alignItems: 'center',
          justifyContent: element.align === 'center' ? 'center' : element.align === 'right' ? 'flex-end' : 'flex-start',
          textAlign: element.align,
          color: element.color,
          fontFamily: element.fontFamily,
          fontSize: fittedSize,
          fontWeight: element.fontWeight,
          lineHeight: 1.08,
          overflow: 'hidden',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {content}
      </div>
    );
  }

  if (element.type === 'image') {
    const src = resolveImageSource(element, data);
    const radius = element.shape === 'circle' ? '50%' : element.shape === 'rounded' ? Math.min(8, element.width * scale * 0.12) : 0;
    const frame: CSSProperties = {
      ...box,
      borderRadius: radius,
      overflow: 'hidden',
      border: element.borderWidth > 0 ? `${element.borderWidth * scale}px solid ${element.borderColor}` : undefined,
      boxSizing: 'border-box',
      background: element.binding === 'school.logo' ? '#f4f8fc' : element.binding === 'ministry.logo' ? '#ffffff' : '#dbe7f2',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    };
    if (src) {
      return (
        <div key={element.id} style={canReplacePhoto ? { ...frame, cursor: 'pointer' } : frame} onClick={canReplacePhoto ? (event) => { event.stopPropagation(); onStudentPhotoClick?.(); } : undefined} title={canReplacePhoto ? 'Click to replace this student photo' : undefined}>
          <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: element.binding === 'ministry.logo' ? 'contain' : 'cover', display: 'block' }} />
        </div>
      );
    }
    if (element.binding === 'school.logo' || element.binding === 'ministry.logo') {
      return (
          <div key={element.id} style={canReplacePhoto ? { ...frame, cursor: 'pointer' } : frame} onClick={canReplacePhoto ? (event) => { event.stopPropagation(); onStudentPhotoClick?.(); } : undefined} title={canReplacePhoto ? 'Click to replace this student photo' : undefined}>
          <span style={{ fontWeight: 800, fontSize: Math.max(6, element.width * scale * 0.3), color: element.binding === 'ministry.logo' ? '#8a6a18' : '#2b5b86', fontFamily: 'Arial, sans-serif', letterSpacing: '0.02em' }}>
            {element.binding === 'ministry.logo' ? 'GRZ' : initialsFor(data.school?.name)}
          </span>
        </div>
      );
    }
    return (
      <div key={element.id} style={canReplacePhoto ? { ...frame, cursor: 'pointer' } : frame} onClick={canReplacePhoto ? (event) => { event.stopPropagation(); onStudentPhotoClick?.(); } : undefined} title={canReplacePhoto ? 'Click to replace this student photo' : undefined}>
        <svg viewBox="0 0 64 64" style={{ width: '72%', height: '72%', display: 'block' }} aria-hidden="true">
          <circle cx="32" cy="23" r="12" fill="#8fa8c1" />
          <path d="M10 60c2-14 11-21 22-21s20 7 22 21z" fill="#8fa8c1" />
        </svg>
      </div>
    );
  }

  if (element.type === 'qr') {
    if (!data.student?.verificationUrl) {
      return <div key={element.id} style={{ ...box, display: 'grid', placeItems: 'center', background: element.background, color: element.foreground, fontSize: Math.max(7, element.width * scale * 0.12), fontWeight: 800, textAlign: 'center', padding: 4, boxSizing: 'border-box' }}>PREVIEW ONLY</div>;
    }
    return (
      <div key={element.id} style={{ ...box, background: element.background, color: element.foreground }}>
        <QRCodeSVG
          value={data.student?.verificationUrl || 'https://smarttechsaas.com/verify/student/sample'}
          fgColor={element.foreground}
          bgColor={element.background}
          style={{ width: '100%', height: '100%', display: 'block' }}
        />
      </div>
    );
  }

  return (
    <div key={element.id} style={box}>
      <BarcodeArt
        height={element.height * scale}
        showText={element.showText}
        value={data.student?.idNumber || 'STUDENT-ID'}
        textSize={Math.max(4.5, Math.min(element.height * scale * 0.2, cardHeight * 0.06))}
      />
    </div>
  );
}

export function TemplateThumbnail({
  design,
  data = SAMPLE_CARD_DATA,
  showToggle = true,
  className,
  onStudentPhotoClick,
}: {
  design: IdCardDesign;
  data?: StudentCardData;
  showToggle?: boolean;
  className?: string;
  onStudentPhotoClick?: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [side, setSide] = useState<'front' | 'back'>('front');

  useEffect(() => {
    const node = cardRef.current;
    if (!node) return;
    const update = () => setWidth(node.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const scale = width > 0 ? width / design.card.widthMm : 0;
  const height = cardHeightPx(design, scale);
  const portrait = design.card.orientation === 'portrait';
  const effectiveData = applyCardSettings(design.card.settings, data);
  const elements = [...design[side].elements].sort((a, b) => a.zIndex - b.zIndex);

  return (
    <div className={className} style={{ width: '100%', maxWidth: portrait ? 200 : undefined, margin: portrait ? '0 auto' : undefined, position: 'relative' }}>
      <div
        ref={cardRef}
        onClick={() => setSide((current) => (current === 'front' ? 'back' : 'front'))}
        style={{
          position: 'relative',
          width: '100%',
          height: height || undefined,
          aspectRatio: height ? undefined : `${design.card.widthMm} / ${design.card.heightMm}`,
          background: design.card.background,
          borderRadius: 7,
          overflow: 'hidden',
          isolation: 'isolate',
          boxShadow: '0 10px 24px rgba(16, 36, 62, 0.2)',
          border: '1px solid rgba(15, 35, 60, 0.12)',
          cursor: 'pointer',
        }}
      >
         {scale > 0 ? elements.map((element) => elementNode(element, scale, height || 0, effectiveData, onStudentPhotoClick)) : null}
      </div>
       {showToggle ? (
        <button
          type="button"
           onClick={(event) => {
            event.stopPropagation();
            setSide((current) => (current === 'front' ? 'back' : 'front'));
          }}
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            zIndex: 60,
            border: '1px solid rgba(15, 35, 60, 0.16)',
            background: 'rgba(255, 255, 255, 0.94)',
            borderRadius: 999,
            padding: '4px 9px',
            fontSize: 11,
            fontWeight: 700,
            color: '#274460',
            cursor: 'pointer',
            boxShadow: '0 2px 8px rgba(15, 35, 60, 0.18)',
          }}
        >
          {side === 'front' ? 'Front' : 'Back'}
        </button>
      ) : null}
    </div>
  );
}

function cardHeightPx(design: IdCardDesign, scale: number): number {
  return design.card.heightMm * scale;
}
