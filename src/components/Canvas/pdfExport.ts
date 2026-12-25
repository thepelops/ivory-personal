import {
  BlendMode,
  LineCapStyle,
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import type { CanvasElement, Note } from '../../types/note';

type LocalPdfMeta = NonNullable<Note['localPdfs']>[number];
export type PdfExportPageLayout = { x: number; y: number; width: number; height: number };

const DEFAULT_PDF_SCALE = 1.2;
const DEFAULT_PDF_PAGE_GAP = 32;
const FALLBACK_TEXT_FONT_URL = '/pdfjs/standard_fonts/LiberationSans-Regular.ttf';

let cachedFontBytes: ArrayBuffer | null | undefined;

export function computePdfPageLayouts(pdf: LocalPdfMeta): {
  layouts: PdfExportPageLayout[];
  scale: number;
} {
  const pageCount = Math.max(0, pdf.pageCount);
  const dimensions = Array.from(
    { length: pageCount },
    (_, index) => pdf.pageDimensions?.[index] || { width: pdf.width, height: pdf.height },
  );
  const maxWidth = dimensions.reduce((max, page) => Math.max(max, page.width), pdf.width);
  const scale = pdf.scale || DEFAULT_PDF_SCALE;
  const pageGap = (DEFAULT_PDF_PAGE_GAP * scale) / DEFAULT_PDF_SCALE;
  let y = pdf.y;
  const layouts = dimensions.map(page => {
    const layout = {
      x: pdf.x + ((maxWidth - page.width) * scale) / 2,
      y,
      width: page.width * scale,
      height: page.height * scale,
    };
    y += layout.height + pageGap;
    return layout;
  });
  return { layouts, scale };
}

export function canvasToPdfPoint(
  canvasX: number,
  canvasY: number,
  layout: PdfExportPageLayout,
  scale: number,
  box: { x: number; y: number; width: number; height: number },
): { x: number; y: number; topY: number } {
  const localX = (canvasX - layout.x) / scale;
  const localTopY = (canvasY - layout.y) / scale;
  return {
    x: box.x + localX,
    y: box.y + box.height - localTopY,
    topY: localTopY,
  };
}

function parseColor(raw: string | undefined, fallbackHex = '#111115'): { color: RGB; alpha: number } {
  const input = (raw || '').trim();
  const hexMatch = input.match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (hexMatch) {
    let h = hexMatch[1];
    if (h.length === 3 || h.length === 4) {
      h = h.split('').map(c => c + c).join('');
    }
    const r = Number.parseInt(h.slice(0, 2), 16) / 255;
    const g = Number.parseInt(h.slice(2, 4), 16) / 255;
    const b = Number.parseInt(h.slice(4, 6), 16) / 255;
    const a = h.length === 8 ? Number.parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { color: rgb(r, g, b), alpha: a };
  }
  const rgbMatch = input.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgbMatch) {
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    return {
      color: rgb(
        clamp01(Number(rgbMatch[1]) / 255),
        clamp01(Number(rgbMatch[2]) / 255),
        clamp01(Number(rgbMatch[3]) / 255),
      ),
      alpha: rgbMatch[4] !== undefined ? clamp01(Number(rgbMatch[4])) : 1,
    };
  }
  if (fallbackHex !== raw) return parseColor(fallbackHex, '#000000');
  return { color: rgb(0, 0, 0), alpha: 1 };
}

function getEffectivePageBox(page: PDFPage): { x: number; y: number; width: number; height: number } {
  const crop = page.getCropBox();
  if (crop && crop.width > 0 && crop.height > 0) return crop;
  const media = page.getMediaBox();
  return media;
}

function num(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '0';
}

function buildSmoothSvgPath(
  points: NonNullable<CanvasElement['points']>,
  layout: PdfExportPageLayout,
  scale: number,
  boxWidth: number,
): string {
  const toLocal = (p: { x: number; y: number }) => ({
    x: (p.x - layout.x) / scale,
    y: (p.y - layout.y) / scale,
  });
  void boxWidth;
  if (points.length === 1) {
    const p = toLocal(points[0]);
    return `M ${num(p.x)} ${num(p.y)} L ${num(p.x + 0.01)} ${num(p.y)}`;
  }
  const first = toLocal(points[0]);
  if (points.length === 2) {
    const second = toLocal(points[1]);
    return `M ${num(first.x)} ${num(first.y)} L ${num(second.x)} ${num(second.y)}`;
  }
  const parts: string[] = [`M ${num(first.x)} ${num(first.y)}`];
  for (let i = 1; i < points.length - 1; i++) {
    const curr = toLocal(points[i]);
    const next = toLocal(points[i + 1]);
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    parts.push(`Q ${num(curr.x)} ${num(curr.y)} ${num(midX)} ${num(midY)}`);
  }
  const last = toLocal(points[points.length - 1]);
  parts.push(`L ${num(last.x)} ${num(last.y)}`);
  return parts.join(' ');
}

function elementCenter(el: CanvasElement): { x: number; y: number } {
  if (el.type === 'drawing' && el.points?.length) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }
  if (el.type === 'shape' && (el.shapeType === 'line' || el.shapeType === 'arrow')) {
    const ex = el.endX ?? el.x + (el.width || 100);
    const ey = el.endY ?? el.y;
    return { x: (el.x + ex) / 2, y: (el.y + ey) / 2 };
  }
  return {
    x: el.x + (el.width || 100) / 2,
    y: el.y + (el.height || 40) / 2,
  };
}

function resolvePageNumber(
  el: CanvasElement,
  pdf: LocalPdfMeta,
  layouts: PdfExportPageLayout[],
): number | null {
  if (el.type === 'pdfPage' || el.type === 'noteEmbed' || el.type === 'sticker' || el.type === 'image') {
    return null;
  }
  if (el.pdfPageRef) {
    const refId = el.pdfPageRef.id;
    const matchesPdf = !refId || refId === pdf.id || (pdf.contentHash && refId === pdf.contentHash);
    if (matchesPdf && el.pdfPageRef.page >= 1 && el.pdfPageRef.page <= layouts.length) {
      return el.pdfPageRef.page;
    }
  }
  const center = elementCenter(el);
  for (let i = 0; i < layouts.length; i++) {
    const l = layouts[i];
    if (center.x >= l.x - 24 && center.x <= l.x + l.width + 24 && center.y >= l.y - 24 && center.y <= l.y + l.height + 24) {
      return i + 1;
    }
  }
  return null;
}

function isLightColor(hex: string | undefined): boolean {
  const { color } = parseColor(hex, '#fff9c4');
  const luminance = 0.299 * color.red + 0.587 * color.green + 0.114 * color.blue;
  return luminance > 0.58;
}

function transliterateForWinAnsi(text: string): string {
  const map: Record<string, string> = {
    'ğ': 'g', 'Ğ': 'G',
    'ş': 's', 'Ş': 'S',
    'ı': 'i', 'İ': 'I',
    '₺': 'TL',
  };
  return Array.from(text)
    .map(ch => {
      if (map[ch]) return map[ch];
      const code = ch.charCodeAt(0);
      if (code === 0x0a || code === 0x0d || (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
        return ch;
      }
      return '';
    })
    .join('');
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const safeMax = Math.max(20, maxWidth);
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    if (!paragraph) {
      lines.push('');
      continue;
    }
    const words = paragraph.split(/(\s+)/);
    let current = '';
    for (const token of words) {
      const candidate = current + token;
      const width = font.widthOfTextAtSize(candidate, fontSize);
      if (current && width > safeMax) {
        lines.push(current.trimEnd());
        current = token.trimStart();
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current.trimEnd());
  }
  return lines;
}

async function loadUnicodeFont(pdfDoc: PDFDocument, customFontBytes?: ArrayBuffer | Uint8Array): Promise<{
  font: PDFFont;
  unicode: boolean;
}> {
  let bytes: ArrayBuffer | Uint8Array | null = customFontBytes ?? null;
  if (!bytes && cachedFontBytes !== undefined) {
    bytes = cachedFontBytes;
  }
  if (!bytes && typeof fetch === 'function' && typeof window !== 'undefined') {
    try {
      const response = await fetch(FALLBACK_TEXT_FONT_URL);
      if (response.ok) {
        cachedFontBytes = await response.arrayBuffer();
        bytes = cachedFontBytes;
      } else {
        cachedFontBytes = null;
      }
    } catch {
      cachedFontBytes = null;
    }
  }
  if (bytes) {
    try {
      const fontkitMod = await import('@pdf-lib/fontkit');
      const fontkit = (fontkitMod as unknown as { default?: Parameters<PDFDocument['registerFontkit']>[0] }).default ?? (fontkitMod as unknown as Parameters<PDFDocument['registerFontkit']>[0]);
      pdfDoc.registerFontkit(fontkit);
      const embedded = await pdfDoc.embedFont(bytes, { subset: true });
      return { font: embedded, unicode: true };
    } catch {
      /* Fall back to StandardFonts.Helvetica below. */
    }
  }
  const fallback = await pdfDoc.embedFont(StandardFonts.Helvetica);
  return { font: fallback, unicode: false };
}

function drawDrawing(
  page: PDFPage,
  el: CanvasElement,
  layout: PdfExportPageLayout,
  scale: number,
  box: { x: number; y: number; width: number; height: number },
) {
  if (!el.points?.length) return;
  const { color, alpha } = parseColor(el.color, '#111115');
  const rawWidth = el.strokeWidth || (el.isHighlighter ? 14 : 1.5);
  const borderWidth = Math.max(0.35, rawWidth / scale);
  const isHighlighter = Boolean(el.isHighlighter);
  const baseOpacity = isHighlighter ? 0.28 : el.penKind === 'pencil' ? 0.85 : 1;
  const borderOpacity = Math.max(0.05, Math.min(1, baseOpacity * alpha));
  const svgPath = buildSmoothSvgPath(el.points, layout, scale, box.width);

  page.drawSvgPath(svgPath, {
    x: box.x,
    y: box.y + box.height,
    borderColor: color,
    borderWidth,
    borderOpacity,
    borderLineCap: isHighlighter ? LineCapStyle.Butt : LineCapStyle.Round,
    blendMode: isHighlighter ? BlendMode.Multiply : BlendMode.Normal,
  });
}

function drawShape(
  page: PDFPage,
  el: CanvasElement,
  layout: PdfExportPageLayout,
  scale: number,
  box: { x: number; y: number; width: number; height: number },
) {
  const { color, alpha } = parseColor(el.color, '#111115');
  const thickness = Math.max(0.5, (el.strokeWidth || 2) / scale);
  const opacity = Math.max(0.05, Math.min(1, alpha));
  const shapeType = el.shapeType || 'rectangle';

  if (shapeType === 'line' || shapeType === 'arrow') {
    const start = canvasToPdfPoint(el.x, el.y, layout, scale, box);
    const end = canvasToPdfPoint(el.endX ?? el.x + (el.width || 100), el.endY ?? el.y, layout, scale, box);
    page.drawLine({
      start: { x: start.x, y: start.y },
      end: { x: end.x, y: end.y },
      thickness,
      color,
      opacity,
    });
    if (shapeType === 'arrow') {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        const angle = Math.atan2(dy, dx);
        const headLen = Math.max(6, thickness * 5);
        const spread = Math.PI / 6;
        page.drawLine({
          start: { x: end.x, y: end.y },
          end: {
            x: end.x - headLen * Math.cos(angle - spread),
            y: end.y - headLen * Math.sin(angle - spread),
          },
          thickness,
          color,
          opacity,
        });
        page.drawLine({
          start: { x: end.x, y: end.y },
          end: {
            x: end.x - headLen * Math.cos(angle + spread),
            y: end.y - headLen * Math.sin(angle + spread),
          },
          thickness,
          color,
          opacity,
        });
      }
    }
    return;
  }

  const widthPx = el.width || 100;
  const heightPx = el.height || 100;
  const topLeft = canvasToPdfPoint(el.x, el.y, layout, scale, box);
  const w = widthPx / scale;
  const h = heightPx / scale;

  if (shapeType === 'circle') {
    page.drawEllipse({
      x: topLeft.x + w / 2,
      y: topLeft.y - h / 2,
      xScale: Math.abs(w) / 2,
      yScale: Math.abs(h) / 2,
      borderColor: color,
      borderWidth: thickness,
      borderOpacity: opacity,
    });
    return;
  }

  page.drawRectangle({
    x: Math.min(topLeft.x, topLeft.x + w),
    y: Math.min(topLeft.y, topLeft.y - h),
    width: Math.abs(w),
    height: Math.abs(h),
    borderColor: color,
    borderWidth: thickness,
    borderOpacity: opacity,
  });
}

function drawTextOrSticky(
  page: PDFPage,
  el: CanvasElement,
  layout: PdfExportPageLayout,
  scale: number,
  box: { x: number; y: number; width: number; height: number },
  font: PDFFont,
  unicode: boolean,
) {
  const isSticky = el.type === 'sticky';
  const rawContent = el.content || '';
  if (!isSticky && !rawContent.trim()) return;

  const widthPt = Math.max(24, (el.width || (isSticky ? 200 : 220)) / scale);
  const padPt = 12 / scale;
  const fontSize = Math.max(6, (isSticky ? 14 : el.fontSize || 16) / scale);
  const lineHeight = fontSize * 1.4;
  const content = unicode ? rawContent : transliterateForWinAnsi(rawContent);
  const lines = content.trim() ? wrapTextLines(content, font, fontSize, widthPt - padPt * 2) : [];
  const textTopOffset = (isSticky ? 36 : 12) / scale;
  const minHeightPt = (el.height || (isSticky ? 160 : 0)) / scale;
  const heightPt = Math.max(minHeightPt, textTopOffset + lines.length * lineHeight + padPt);
  const topLeft = canvasToPdfPoint(el.x, el.y, layout, scale, box);

  if (isSticky) {
    const bg = parseColor(el.color, '#fef08a');
    page.drawRectangle({
      x: topLeft.x,
      y: topLeft.y - heightPt,
      width: widthPt,
      height: heightPt,
      color: bg.color,
      opacity: Math.max(0.85, bg.alpha),
      borderColor: rgb(0.25, 0.25, 0.25),
      borderWidth: 0.6,
      borderOpacity: 0.25,
    });
  }

  const textColor = isSticky
    ? (isLightColor(el.color) ? rgb(0.09, 0.09, 0.11) : rgb(0.97, 0.97, 0.98))
    : parseColor(el.color, '#111115').color;

  let baselineY = topLeft.y - textTopOffset - fontSize * 0.82;
  for (const line of lines) {
    if (line) {
      page.drawText(line, {
        x: topLeft.x + padPt,
        y: baselineY,
        size: fontSize,
        font,
        color: textColor,
      });
    }
    baselineY -= lineHeight;
  }
}

export interface ExportAnnotatedPdfOptions {
  baseBytes: ArrayBuffer | Uint8Array;
  pdf: LocalPdfMeta;
  elements: CanvasElement[];
  /** Optional custom TTF font bytes (useful for Node unit tests or overriding default font). */
  fontBytes?: ArrayBuffer | Uint8Array;
}

export interface ExportAnnotatedPdfResult {
  bytes: Uint8Array;
  annotationCount: number;
}

/**
 * Burns all PDF-bound canvas elements (drawings, highlighters, shapes, text, sticky notes)
 * directly onto a fresh copy of the clean base PDF bytes.
 */
export async function exportAnnotatedPdfBytes(
  options: ExportAnnotatedPdfOptions,
): Promise<ExportAnnotatedPdfResult> {
  const { baseBytes, pdf, elements, fontBytes } = options;
  const pdfDoc = await PDFDocument.load(baseBytes, { ignoreEncryption: false });
  const pages = pdfDoc.getPages();
  const { layouts, scale } = computePdfPageLayouts(pdf);

  // Sync effective page layout dimensions with actual PDF boxes when missing or mismatched.
  const hasText = elements.some(el => (el.type === 'text' || el.type === 'sticky') && (el.type === 'sticky' || (el.content || '').trim().length > 0));
  const textFont = hasText ? await loadUnicodeFont(pdfDoc, fontBytes) : null;

  let annotationCount = 0;
  for (const el of elements) {
    const pageNumber = resolvePageNumber(el, pdf, layouts);
    if (!pageNumber) continue;
    const page = pages[pageNumber - 1];
    const layout = layouts[pageNumber - 1];
    if (!page || !layout) continue;
    const box = getEffectivePageBox(page);

    if (el.type === 'drawing') {
      if (!el.points?.length) continue;
      drawDrawing(page, el, layout, scale, box);
      annotationCount++;
    } else if (el.type === 'shape') {
      drawShape(page, el, layout, scale, box);
      annotationCount++;
    } else if ((el.type === 'text' || el.type === 'sticky') && textFont) {
      drawTextOrSticky(page, el, layout, scale, box, textFont.font, textFont.unicode);
      annotationCount++;
    }
  }

  const savedBytes = await pdfDoc.save({ useObjectStreams: false });
  return { bytes: savedBytes, annotationCount };
}
