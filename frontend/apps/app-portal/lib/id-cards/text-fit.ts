const fitCache = new Map<string, number>();
let measuringContext: CanvasRenderingContext2D | null | undefined;

function getContext(): CanvasRenderingContext2D | null {
  if (measuringContext !== undefined) return measuringContext;
  if (typeof document === 'undefined') {
    measuringContext = null;
    return null;
  }
  measuringContext = document.createElement('canvas').getContext('2d');
  return measuringContext;
}

function fontSpec(size: number, fontWeight: number, fontFamily: string): string {
  const family = fontFamily.includes(' ') ? `"${fontFamily}"` : fontFamily;
  return `${fontWeight} ${size}px ${family}, Arial, sans-serif`;
}

function wrappedLineCount(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): number {
  let lines = 0;
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines += 1;
      continue;
    }
    let line = '';
    for (let word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) {
        lines += 1;
        line = '';
      }
      while (ctx.measureText(word).width > maxWidth && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > maxWidth) cut -= 1;
        lines += 1;
        word = word.slice(cut);
      }
      line = word;
    }
    if (line) lines += 1;
  }
  return Math.max(1, lines);
}

export function fitTextFontSize(text: string, maxWidth: number, maxHeight: number, fontSize: number, fontWeight: number, fontFamily: string, lineHeight = 1.08): number {
  if (!text || maxWidth <= 0 || maxHeight <= 0 || fontSize <= 1) return fontSize;
  if (!text.includes('\n') && text.length * fontSize * 0.4 <= maxWidth && fontSize * lineHeight <= maxHeight) return fontSize;
  const ctx = getContext();
  if (!ctx) return fontSize;
  const key = `${text}|${maxWidth.toFixed(1)}|${maxHeight.toFixed(1)}|${fontSize.toFixed(2)}|${fontWeight}|${fontFamily}|${lineHeight}`;
  const cached = fitCache.get(key);
  if (cached !== undefined) return cached;

  const fits = (size: number) => {
    ctx.font = fontSpec(size, fontWeight, fontFamily);
    return wrappedLineCount(ctx, text, maxWidth) * size * lineHeight <= maxHeight + 0.2;
  };

  let result = fontSize;
  if (!fits(result)) {
    let low = 1;
    let high = fontSize;
    for (let index = 0; index < 12; index += 1) {
      const mid = (low + high) / 2;
      if (fits(mid)) low = mid;
      else high = mid;
    }
    result = low;
  }

  if (fitCache.size > 6000) fitCache.clear();
  fitCache.set(key, result);
  return result;
}
