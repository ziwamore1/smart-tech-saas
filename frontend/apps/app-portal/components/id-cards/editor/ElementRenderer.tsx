'use client';

import { Circle, Group, Image as KonvaImage, Line, Rect, Text } from 'react-konva';
import { useEffect, useMemo, useState } from 'react';
import type { IdElement } from '@/lib/id-cards/types';
import { SAMPLE_CARD_DATA, isElementActive, resolveElementText, resolveImageSource, type StudentCardData } from '@/lib/id-cards/bindings';
import { fitTextFontSize } from '@/lib/id-cards/text-fit';

type ImageElementType = Extract<IdElement, { type: 'image' }>;
type QrElementType = Extract<IdElement, { type: 'qr' }>;
type BarcodeElementType = Extract<IdElement, { type: 'barcode' }>;

function ImageElement({ element, scale, data }: { element: ImageElementType; scale: number; data: StudentCardData }) {
  const [image, setImage] = useState<HTMLImageElement>();
  const src = resolveImageSource(element, data);
  useEffect(() => {
    setImage(undefined);
    if (!src) return;
    const next = new window.Image();
    next.crossOrigin = 'anonymous';
    next.onload = () => setImage(next);
    next.src = src;
    return () => {
      next.onload = null;
    };
  }, [src]);

  const x = element.x * scale;
  const y = element.y * scale;
  const w = element.width * scale;
  const h = element.height * scale;
  const radius = element.shape === 'circle' ? Math.min(w, h) / 2 : element.shape === 'rounded' ? Math.min(8, w * 0.12) : 0;

  if (image) {
    return (
      <KonvaImage
        image={image}
        x={x}
        y={y}
        width={w}
        height={h}
        cornerRadius={radius}
        stroke={element.borderColor}
        strokeWidth={element.borderWidth * scale}
      />
    );
  }

  const isSchoolLogo = element.binding === 'school.logo';
  const isMinistryLogo = element.binding === 'ministry.logo';
  const isLogo = isSchoolLogo || isMinistryLogo;
  const initials = isMinistryLogo
    ? 'GRZ'
    : isSchoolLogo
      ? (data.school?.name || 'School').split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word.charAt(0)).join('').toUpperCase()
      : '';
  return (
    <Group x={x} y={y} listening={false}>
      <Rect
        width={w}
        height={h}
        fill={isMinistryLogo ? '#fff8e7' : isSchoolLogo ? '#f4f8fc' : '#dbe7f2'}
        cornerRadius={radius}
        stroke={element.borderColor}
        strokeWidth={element.borderWidth * scale}
      />
      {isLogo ? (
        <Text width={w} height={h} text={initials} align="center" verticalAlign="middle" fontSize={Math.max(8, w * (isMinistryLogo ? 0.28 : 0.34))} fontStyle="bold" fill={isMinistryLogo ? '#8a6a18' : '#2b5b86'} fontFamily="Arial" />
      ) : (
        <>
          <Circle x={w / 2} y={h * 0.36} radius={Math.min(w, h) * 0.15} fill="#8fa8c1" />
          <Rect x={w * 0.2} y={h * 0.58} width={w * 0.6} height={h * 0.3} cornerRadius={Math.min(w, h) * 0.15} fill="#8fa8c1" />
        </>
      )}
    </Group>
  );
}

function QrElement({ element, scale }: { element: QrElementType; scale: number }) {
  const x = element.x * scale;
  const y = element.y * scale;
  const size = Math.min(element.width, element.height) * scale;
  const grid = 21;
  const cell = size / grid;
  const cells = useMemo(() => {
    const result: { cx: number; cy: number }[] = [];
    const isFinder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= grid - 7) || (r >= grid - 7 && c < 7);
    let seed = 29;
    for (let r = 0; r < grid; r += 1) {
      for (let c = 0; c < grid; c += 1) {
        if (isFinder(r, c)) continue;
        seed = (seed * 1103515245 + 12345) % 2147483648;
        if ((seed >> 8) & 1) result.push({ cx: c, cy: r });
      }
    }
    return result;
  }, []);

  const finder = (fx: number, fy: number, key: string) => (
    <Group key={key}>
      <Rect x={fx} y={fy} width={cell * 7} height={cell * 7} fill={element.background} stroke={element.foreground} strokeWidth={cell} />
      <Rect x={fx + cell * 2} y={fy + cell * 2} width={cell * 3} height={cell * 3} fill={element.foreground} />
    </Group>
  );

  return (
    <Group x={x} y={y} listening={false}>
      <Rect width={size} height={size} fill={element.background} />
      {cells.map((item, index) => (
        <Rect key={index} x={item.cx * cell} y={item.cy * cell} width={cell} height={cell} fill={element.foreground} />
      ))}
      {finder(0, 0, 'tl')}
      {finder(cell * 14, 0, 'tr')}
      {finder(0, cell * 14, 'bl')}
    </Group>
  );
}

function BarcodeElement({ element, scale, data }: { element: BarcodeElementType; scale: number; data: StudentCardData }) {
  const x = element.x * scale;
  const y = element.y * scale;
  const w = element.width * scale;
  const h = element.height * scale;
  const value = data.student?.idNumber || '';
  const modules = useMemo(() => {
    let seed = 17;
    for (const char of value || 'ID') seed = (seed * 31 + char.charCodeAt(0)) % 9973;
    return Array.from({ length: 61 }, (_, index) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      if (index === 0 || index === 60) return 1;
      return (seed >> 8) & 1;
    });
  }, [value]);
  const unit = w / modules.length;
  const barHeight = element.showText ? h * 0.72 : h;

  return (
    <Group x={x} y={y} listening={false}>
      <Rect width={w} height={h} fill="#ffffff" />
      {modules.map((bit, index) => (bit ? <Rect key={index} x={index * unit} y={0} width={unit * 0.72} height={barHeight} fill="#101820" /> : null))}
      {element.showText ? (
        <Text y={barHeight} width={w} height={h - barHeight} text={value} align="center" verticalAlign="middle" fontSize={Math.max(5, h * 0.18)} fill="#101820" fontFamily="Arial" />
      ) : null}
    </Group>
  );
}

export function ElementRenderer({ element, scale, data = SAMPLE_CARD_DATA }: { element: IdElement; scale: number; data?: StudentCardData }) {
  if (!isElementActive(element, data)) return null;

  if (element.type === 'text') {
    const content = resolveElementText(element, data);
    const fontSize = fitTextFontSize(content, element.width * scale, element.height * scale, element.fontSize * scale, element.fontWeight, element.fontFamily, 1.08);
    return (
      <Text
        x={element.x * scale}
        y={element.y * scale}
        width={element.width * scale}
        height={element.height * scale}
        rotation={element.rotation}
        listening={false}
        text={content}
        fontFamily={element.fontFamily}
        fontSize={fontSize}
        fontStyle={element.fontWeight >= 700 ? 'bold' : 'normal'}
        fill={element.color}
        align={element.align}
        verticalAlign="middle"
        wrap="word"
        lineHeight={1.08}
      />
    );
  }

  if (element.type === 'image') return <ImageElement element={element} scale={scale} data={data} />;

  if (element.type === 'shape') {
    if (element.shape === 'line') {
      return (
        <Line
          points={[element.x * scale, element.y * scale, (element.x + element.width) * scale, (element.y + element.height) * scale]}
          stroke={element.stroke}
          strokeWidth={element.strokeWidth * scale}
          lineCap="round"
          listening={false}
        />
      );
    }
    if (element.shape === 'circle') {
      return (
        <Circle
          x={(element.x + element.width / 2) * scale}
          y={(element.y + element.height / 2) * scale}
          radius={Math.min(element.width, element.height) * scale / 2}
          fill={element.fill}
          stroke={element.stroke}
          strokeWidth={element.strokeWidth * scale}
          listening={false}
        />
      );
    }
    return (
      <Rect
        x={element.x * scale}
        y={element.y * scale}
        width={element.width * scale}
        height={element.height * scale}
        rotation={element.rotation}
        fill={element.fill}
        stroke={element.stroke}
        strokeWidth={element.strokeWidth * scale}
        cornerRadius={element.shape === 'rounded' ? element.cornerRadius * scale : 0}
        listening={false}
      />
    );
  }

  if (element.type === 'qr') return <QrElement element={element} scale={scale} />;

  return <BarcodeElement element={element} scale={scale} data={data} />;
}
