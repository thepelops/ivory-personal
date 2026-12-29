import type { Note } from '../../types/note';

export const PAPER_SPACING = 28;
export const PAPER_RULE_LEFT = 32;
export const PAPER_RULE_RIGHT = 575;
export const PAPER_RULE_TOP = 28;
export const PAPER_RULE_BOTTOM = 818;
export const PAPER_ROWS = 28;

export const NOTEBOOK_FONT_SIZES = [13, 15, 16, 18, 20, 24, 28] as const;
export const DEFAULT_NOTEBOOK_FONT_SIZE = 16;

export const NOTEBOOK_INK_PRESETS: ReadonlyArray<{ color: string | null; label: string }> = [
  { color: null, label: 'Otomatik' },
  { color: '#23201D', label: 'Mürekkep Siyahı' },
  { color: '#1E3A5F', label: 'Lacivert' },
  { color: '#1E4D3B', label: 'Orman Yeşili' },
  { color: '#6B2D39', label: 'Bordo' },
  { color: '#5C4033', label: 'Sepya' },
  { color: '#ECE9E2', label: 'Açık Kâğıt' },
  { color: '#8CD9A1', label: 'Matrix' },
];

export const NOTEBOOK_HIGHLIGHT_PRESETS: ReadonlyArray<{ id: string; color: string; label: string }> = [
  { id: 'yellow', color: 'rgba(250, 204, 21, 0.36)', label: 'Sarı' },
  { id: 'mint', color: 'rgba(52, 211, 153, 0.30)', label: 'Nane' },
  { id: 'sky', color: 'rgba(96, 165, 250, 0.30)', label: 'Mavi' },
  { id: 'rose', color: 'rgba(251, 113, 133, 0.30)', label: 'Pembe' },
  { id: 'lavender', color: 'rgba(192, 132, 252, 0.30)', label: 'Lavanta' },
];

function parseHexRgb(color?: string | null): [number, number, number] | null {
  if (!color) return null;
  const trimmed = color.trim();
  const six = /^#([\da-f]{6})$/i.exec(trimmed);
  if (six) {
    const hex = six[1];
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  const three = /^#([\da-f]{3})$/i.exec(trimmed);
  if (three) {
    const h = three[1];
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  return null;
}

export function isDarkPaper(paperColor?: string): boolean {
  const rgb = parseHexRgb(paperColor);
  if (!rgb) return false;
  const [r, g, b] = rgb.map(channel => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance <= 0.38;
}

export function defaultNotebookInkColor(paperColor?: string): string {
  if (!isDarkPaper(paperColor)) return '#23201D';
  const rgb = parseHexRgb(paperColor);
  if (rgb && rgb[1] > rgb[0] + 4 && rgb[1] >= rgb[2]) {
    return '#D4EBD9';
  }
  return '#ECE9E2';
}

export function resolveNotebookInkColor(paperColor?: string, overrideColor?: string | null): string {
  if (overrideColor && /^#[\da-f]{3,8}$/i.test(overrideColor.trim())) {
    return overrideColor.trim();
  }
  return defaultNotebookInkColor(paperColor);
}

export interface NotebookPageMetrics {
  paper: NonNullable<Note['notebookPaper']>;
  left: number;
  top: number;
  width: number;
  height: number;
  baseFontSize: number;
  effectiveFontSize: number;
  lineHeight: number;
  rowSpan: 1 | 2;
  maxRows: number;
  clearance: number;
  indent: number;
  ruleSnap: boolean;
  ascent: number;
  descent: number;
  baselineInBox: number;
}

let metricContext: CanvasRenderingContext2D | null = null;

function measureFontVerticalMetrics(fontFamily: string, fontSize: number): { ascent: number; descent: number } {
  if (!metricContext && typeof document !== 'undefined') {
    metricContext = document.createElement('canvas').getContext('2d');
  }
  if (metricContext) {
    metricContext.font = `400 ${fontSize}px ${fontFamily}`;
    const m = metricContext.measureText('HğŞçÖüİıpgy');
    const ascent = m.fontBoundingBoxAscent;
    const descent = m.fontBoundingBoxDescent;
    if (Number.isFinite(ascent) && ascent > 0 && Number.isFinite(descent) && descent >= 0) {
      return { ascent, descent };
    }
  }
  return { ascent: fontSize * 0.80, descent: fontSize * 0.20 };
}

export function computeNotebookPageMetrics(
  paper: NonNullable<Note['notebookPaper']> = 'ruled',
  baseFontSize: number = DEFAULT_NOTEBOOK_FONT_SIZE,
  fontFamily: string = "'Plus Jakarta Sans', system-ui, sans-serif",
  fontScale: number = 1,
  side: 'single' | 'left' | 'right' = 'single',
): NotebookPageMetrics {
  const safeBase = Number.isFinite(baseFontSize) ? Math.min(36, Math.max(10, baseFontSize)) : DEFAULT_NOTEBOOK_FONT_SIZE;
  const safeScale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;

  if (paper === 'blank') {
    const effectiveFontSize = Math.min(48, Math.max(10, Math.round(safeBase * safeScale * 10) / 10));
    const lineHeight = Math.round(effectiveFontSize * 1.6);
    const maxRows = Math.max(1, Math.floor(754 / lineHeight));
    const { ascent, descent } = measureFontVerticalMetrics(fontFamily, effectiveFontSize);
    const baselineInBox = (lineHeight + ascent - descent) / 2;
    const blankLayout =
      side === 'left'
        ? { left: 36, width: 501 }
        : side === 'right'
          ? { left: 58, width: 501 }
          : { left: 44, width: 507 };
    return {
      paper,
      left: blankLayout.left,
      top: 44,
      width: blankLayout.width,
      height: maxRows * lineHeight,
      baseFontSize: safeBase,
      effectiveFontSize,
      lineHeight,
      rowSpan: 1,
      maxRows,
      clearance: 0,
      indent: 24,
      ruleSnap: false,
      ascent,
      descent,
      baselineInBox,
    };
  }

  const rowSpan: 1 | 2 = safeBase >= 22 ? 2 : 1;
  const lineHeight = PAPER_SPACING * rowSpan;
  const maxRows = PAPER_ROWS / rowSpan;
  const effectiveFontSize = Math.min(lineHeight - 4, Math.max(10, Math.round(safeBase * safeScale * 10) / 10));

  const baseLayout =
    paper === 'grid'
      ? { left: 36, width: 532, clearance: 3, indent: 28 }
      : paper === 'dots'
        ? { left: 40, width: 524, clearance: 3.5, indent: 28 }
        : { left: 36, width: 535, clearance: 2.5, indent: 28 };

  // Quiet editorial inner gutter safe zone on double-page hardcover spreads (inner 58px, outer 36px).
  const layout =
    side === 'left'
      ? { ...baseLayout, left: 36, width: 501 }
      : side === 'right'
        ? { ...baseLayout, left: 58, width: 501 }
        : baseLayout;

  const { ascent, descent } = measureFontVerticalMetrics(fontFamily, effectiveFontSize);
  const baselineInBox = (lineHeight + ascent - descent) / 2;
  const top = PAPER_RULE_TOP + lineHeight - layout.clearance - baselineInBox;

  return {
    paper,
    left: layout.left,
    top,
    width: layout.width,
    height: maxRows * lineHeight,
    baseFontSize: safeBase,
    effectiveFontSize,
    lineHeight,
    rowSpan,
    maxRows,
    clearance: layout.clearance,
    indent: layout.indent,
    ruleSnap: true,
    ascent,
    descent,
    baselineInBox,
  };
}
