import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import path from 'path';
import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, degrees, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import sharp from 'sharp';
import type { CardStudentData, IdCardElement } from './id-card-data';
import { applyCardSettings, isElementActive, resolveBinding, resolveElementText } from './id-card-data';
import type { IdCardDesign } from './id-card.types';

const MM_TO_PT = 72 / 25.4;
const A4: [number, number] = [595.28, 841.89];
const PAGE_MARGIN = 28;
const CARD_GAP = 12;

type RenderContext = {
  pdf: PDFDocument;
  fonts: { regular: PDFFont; bold: PDFFont };
  qrCache: Map<string, PDFImage>;
  imageCache: Map<string, PDFImage | null>;
};

function hexToRgb(value: string) {
  const normalized = (value || '#000000').trim().replace('#', '');
  const hex = normalized.length === 3 ? normalized.split('').map((char) => char + char).join('') : normalized.padEnd(6, '0').slice(0, 6);
  const parsed = Number.parseInt(hex, 16);
  if (Number.isNaN(parsed)) return rgb(0, 0, 0);
  return rgb(((parsed >> 16) & 255) / 255, ((parsed >> 8) & 255) / 255, (parsed & 255) / 255);
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const paragraphs = String(text || '').split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = '';
        let remainder = word;
        while (remainder && font.widthOfTextAtSize(remainder, size) > maxWidth) {
          let cut = remainder.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(remainder.slice(0, cut), size) > maxWidth) cut -= 1;
          lines.push(remainder.slice(0, cut));
          remainder = remainder.slice(cut);
        }
        current = remainder;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function localAssetCandidates(publicPath: string): string[] {
  const relative = publicPath.replace(/^\/+/, '');
  return [
    path.join(process.cwd(), 'assets', relative),
    path.resolve(__dirname, '..', '..', 'assets', relative),
    path.resolve(__dirname, '..', '..', '..', 'assets', relative),
    path.join(process.cwd(), relative),
  ];
}

async function loadImage(ctx: RenderContext, element: Extract<IdCardElement, { type: 'image' }>, data: CardStudentData): Promise<PDFImage | null> {
  let source = element.src || '';
  if (!source) {
    if (element.binding === 'student.photo') source = data.student.photo || '';
    else if (element.binding === 'school.logo') source = data.school.logo || '';
    else if (element.binding === 'ministry.logo') source = data.ministry.logo || '';
    else if (element.binding === 'headTeacher.signature') source = data.headTeacher?.signature || '';
  }
  if (!source) return null;
  if (ctx.imageCache.has(source)) return ctx.imageCache.get(source) || null;
  try {
    let buffer: Buffer;
    if (source.startsWith('data:')) {
      buffer = Buffer.from(source.split(',')[1] || '', 'base64');
    } else if (source.startsWith('/ministry/')) {
      const filename = localAssetCandidates(source).find((candidate) => existsSync(candidate));
      if (!filename) throw new Error('Asset missing');
      buffer = await readFile(filename);
    } else if (/^https?:\/\//i.test(source)) {
      const response = await fetch(source);
      if (!response.ok) throw new Error(`Image fetch failed: ${response.status}`);
      buffer = Buffer.from(await response.arrayBuffer());
    } else {
      buffer = await readFile(source);
    }
    const png = await sharp(buffer).resize({ width: 700, withoutEnlargement: true }).png().toBuffer();
    const embedded = await ctx.pdf.embedPng(png);
    ctx.imageCache.set(source, embedded);
    return embedded;
  } catch {
    ctx.imageCache.set(source, null);
    return null;
  }
}

async function getQr(ctx: RenderContext, value: string): Promise<PDFImage> {
  const key = value || 'https://smarttechsaas.com/verify/student/sample';
  const cached = ctx.qrCache.get(key);
  if (cached) return cached;
  const dataUrl = await QRCode.toDataURL(key, { margin: 0, width: 320 });
  const image = await ctx.pdf.embedPng(Buffer.from(dataUrl.split(',')[1] || '', 'base64'));
  ctx.qrCache.set(key, image);
  return image;
}

function drawTextElement(page: PDFPage, ctx: RenderContext, element: Extract<IdCardElement, { type: 'text' }>, data: CardStudentData, cardX: number, cardTop: number) {
  const content = resolveElementText(element, data).trim();
  if (!content) return;
  const font = element.fontWeight >= 700 ? ctx.fonts.bold : ctx.fonts.regular;
  let size = Math.max(1, element.fontSize * MM_TO_PT);
  const width = element.width * MM_TO_PT;
  const height = element.height * MM_TO_PT;
  const left = cardX + element.x * MM_TO_PT;
  const top = cardTop - element.y * MM_TO_PT;
  let lines = wrapText(content, font, size, Math.max(8, width));
  while (lines.length * size * 1.14 > height + 0.5 && size > 1.2) {
    size *= 0.9;
    lines = wrapText(content, font, size, Math.max(8, width));
  }
  const lineHeight = size * 1.14;
  const totalHeight = lines.length * lineHeight;
  const startY = top - Math.max(0, (height - totalHeight) / 2) - size * 0.86;
  const maxLines = Math.max(1, Math.floor(height / lineHeight));
  lines.slice(0, maxLines).forEach((line, index) => {
    const textWidth = font.widthOfTextAtSize(line, size);
    const x = element.align === 'center' ? left + (width - textWidth) / 2 : element.align === 'right' ? left + width - textWidth : left;
    page.drawText(line, {
      x,
      y: startY - index * lineHeight,
      size,
      font,
      color: hexToRgb(element.color),
      rotate: degrees(-element.rotation),
    });
  });
}

async function drawImageElement(page: PDFPage, ctx: RenderContext, element: Extract<IdCardElement, { type: 'image' }>, data: CardStudentData, cardX: number, cardTop: number) {
  const left = cardX + element.x * MM_TO_PT;
  const top = cardTop - element.y * MM_TO_PT;
  const width = element.width * MM_TO_PT;
  const height = element.height * MM_TO_PT;
  if (element.borderWidth > 0) {
    page.drawRectangle({
      x: left,
      y: top - height,
      width,
      height,
      borderColor: hexToRgb(element.borderColor),
      borderWidth: element.borderWidth * MM_TO_PT,
    });
  }
  const image = await loadImage(ctx, element, data);
  if (!image) return;
  const ratio = image.width / image.height;
  const boxRatio = width / height;
  let drawWidth = width;
  let drawHeight = height;
  let offsetX = 0;
  let offsetY = 0;
  if (ratio > boxRatio) {
    drawHeight = height;
    drawWidth = height * ratio;
    offsetX = (width - drawWidth) / 2;
  } else {
    drawWidth = width;
    drawHeight = width / ratio;
    offsetY = (height - drawHeight) / 2;
  }
  page.drawImage(image, {
    x: left + offsetX,
    y: top - height + offsetY,
    width: drawWidth,
    height: drawHeight,
  });
}

function barcodeModules(value: string, length = 61): number[] {
  let seed = 17;
  for (const char of value || 'ID') seed = (seed * 31 + char.charCodeAt(0)) % 9973;
  return Array.from({ length }, (_, index) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    if (index === 0 || index === length - 1) return 1;
    return (seed >> 8) & 1;
  });
}

function drawBarcodeElement(page: PDFPage, ctx: RenderContext, element: Extract<IdCardElement, { type: 'barcode' }>, data: CardStudentData, cardX: number, cardTop: number) {
  const value = data.student.idNumber || data.student.examNumber || '';
  const left = cardX + element.x * MM_TO_PT;
  const top = cardTop - element.y * MM_TO_PT;
  const width = element.width * MM_TO_PT;
  const height = element.height * MM_TO_PT;
  page.drawRectangle({ x: left, y: top - height, width, height, color: rgb(1, 1, 1) });
  const modules = barcodeModules(value);
  const unit = width / modules.length;
  const barHeight = element.showText ? height * 0.72 : height;
  modules.forEach((bit, index) => {
    if (!bit) return;
    page.drawRectangle({
      x: left + index * unit,
      y: top - barHeight,
      width: unit * 0.72,
      height: barHeight,
      color: rgb(0.06, 0.09, 0.12),
    });
  });
  if (element.showText && value) {
    const size = Math.max(4, Math.min(height * 0.2, 7));
    const textWidth = ctx.fonts.regular.widthOfTextAtSize(value, size);
    page.drawText(value, {
      x: left + (width - textWidth) / 2,
      y: top - height + Math.max(0, (height - barHeight - size) / 2),
      size,
      font: ctx.fonts.regular,
      color: rgb(0.06, 0.09, 0.12),
    });
  }
}

async function drawElement(page: PDFPage, ctx: RenderContext, element: IdCardElement, data: CardStudentData, cardX: number, cardTop: number) {
  if (!isElementActive(element, data)) return;
  const left = cardX + element.x * MM_TO_PT;
  const top = cardTop - element.y * MM_TO_PT;
  const width = element.width * MM_TO_PT;
  const height = element.height * MM_TO_PT;

  if (element.type === 'shape') {
    if (element.shape === 'line') {
      page.drawLine({
        start: { x: left, y: top },
        end: { x: left + width, y: top - height },
        thickness: Math.max(0.2, element.strokeWidth * MM_TO_PT),
        color: hexToRgb(element.stroke),
        lineCap: 1,
      });
      return;
    }
    if (element.shape === 'circle') {
      page.drawEllipse({
        x: left + width / 2,
        y: top - height / 2,
        xScale: width / 2,
        yScale: height / 2,
        color: hexToRgb(element.fill),
        borderColor: element.strokeWidth > 0 ? hexToRgb(element.stroke) : undefined,
        borderWidth: element.strokeWidth * MM_TO_PT,
      });
      return;
    }
    page.drawRectangle({
      x: left,
      y: top - height,
      width,
      height,
      color: hexToRgb(element.fill),
      borderColor: element.strokeWidth > 0 ? hexToRgb(element.stroke) : undefined,
      borderWidth: element.strokeWidth * MM_TO_PT,
      rotate: degrees(-element.rotation),
    });
    return;
  }

  if (element.type === 'text') {
    drawTextElement(page, ctx, element, data, cardX, cardTop);
    return;
  }

  if (element.type === 'image') {
    await drawImageElement(page, ctx, element, data, cardX, cardTop);
    return;
  }

  if (element.type === 'qr') {
    page.drawRectangle({ x: left, y: top - height, width, height, color: hexToRgb(element.background) });
    const qr = await getQr(ctx, resolveBinding('student.verificationUrl', data));
    const size = Math.min(width, height);
    page.drawImage(qr, { x: left + (width - size) / 2, y: top - height + (height - size) / 2, width: size, height: size });
    return;
  }

  drawBarcodeElement(page, ctx, element, data, cardX, cardTop);
}

export async function renderIdCardPdf(input: {
  design: IdCardDesign;
  students: CardStudentData[];
  layout: 'front-back' | 'front-only';
}): Promise<string> {
  const { design, students, layout } = input;
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ctx: RenderContext = { pdf, fonts: { regular, bold }, qrCache: new Map(), imageCache: new Map() };

  const cardWidth = design.card.widthMm * MM_TO_PT;
  const cardHeight = design.card.heightMm * MM_TO_PT;
  const usableWidth = A4[0] - PAGE_MARGIN * 2;
  const usableHeight = A4[1] - PAGE_MARGIN * 2;
  const columns = Math.max(1, Math.floor((usableWidth + CARD_GAP) / (cardWidth + CARD_GAP)));
  const rows = Math.max(1, Math.floor((usableHeight + CARD_GAP) / (cardHeight + CARD_GAP)));
  const perPage = columns * rows;

  const renderPage = async (chunk: CardStudentData[], side: 'front' | 'back') => {
    const page = pdf.addPage(A4);
    const elements = [...design[side].elements].sort((a, b) => a.zIndex - b.zIndex);
    for (const [index, rawData] of chunk.entries()) {
      const data = applyCardSettings(design.card.settings, rawData);
      const col = index % columns;
      const row = Math.floor(index / columns);
      const cardX = PAGE_MARGIN + col * (cardWidth + CARD_GAP);
      const cardTop = A4[1] - PAGE_MARGIN - row * (cardHeight + CARD_GAP);
      page.drawRectangle({
        x: cardX,
        y: cardTop - cardHeight,
        width: cardWidth,
        height: cardHeight,
        color: hexToRgb(design.card.background),
        borderColor: rgb(0.82, 0.85, 0.89),
        borderWidth: 0.5,
      });
      for (const element of elements) {
        await drawElement(page, ctx, element, data, cardX, cardTop);
      }
    }
  };

  const chunks: CardStudentData[][] = [];
  for (let index = 0; index < students.length; index += perPage) {
    chunks.push(students.slice(index, index + perPage));
  }
  for (const chunk of chunks) {
    await renderPage(chunk, 'front');
    if (layout === 'front-back') await renderPage(chunk, 'back');
  }
  if (chunks.length === 0) {
    pdf.addPage(A4);
  }
  return Buffer.from(await pdf.save()).toString('base64');
}
