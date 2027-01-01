import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { NotebookHistory, owningPage, equalElement, PAGE_HEIGHT as NOTEBOOK_PAGE_HEIGHT, PAGE_WIDTH as NOTEBOOK_PAGE_WIDTH, PAGE_GUTTER as NOTEBOOK_PAGE_GUTTER, type PageRegion } from '../Notebook/notebookModel';
import type { CanvasElement, Note } from '../../types/note';
import { Type, Trash2, ZoomIn, ZoomOut, MousePointer2, Palette, X, GripVertical } from 'lucide-react';
import { elementBounds, selectionBounds, moveElement, scaleElement, hitTestElement, splitDrawingByEraser, pointInPolygon, renderScene, screenPoint, pointerSample, pointerSamples, predictedPointerSamples, isPenEraser, isWidePalmContact, applyPressureCurve, drawPredictedStrokeTail, drawLaserTrail, recognizeFreehandShape, LASER_TTL_MS, textLayout, stickyTextColor, type LaserPoint, type Point, type Bounds, type Viewport, type PressureCurve, type StrokePoint } from './canvasScene';
import { deleteLocalPdf, prepareLocalPdf, saveLocalPdf } from './pdfStore';
import { PdfRenderClient } from './pdfClient';
import { PdfWorkspaceRuntime } from './pdfWorkspace';
import { computePdfRenderPlan, computeVisiblePageCrop, PDF_QUALITY_CHANGED_EVENT, readPdfQualityPreference, type PdfQualityMode } from './pdfQuality';
import { LiveInkRenderer } from './canvasScene';
import { recognizeStrokesToText } from '../../utils/inkRecognition';
import { NotebookBinding } from '../Notebook/NotebookBinding';
import { loadSharedPaperTexture, getSharedPaperTexture, isDarkColor } from '../Notebook/notebookPaperRenderer';
import { NotebookPageEditor, type ActiveFormatState, type NotebookPageEditorHandle } from '../Notebook/NotebookPageEditor';
import { DEFAULT_NOTEBOOK_FONT_SIZE } from '../Notebook/notebookTypography';
import { PAGE_TURN_MAX_WIDTH } from '../Notebook/pageTurnTexture';
import { resolveNotebookFont } from '../../utils/fonts';
import { CanvasToolbar, type CanvasBarMenu, type NotebookToolbarNav } from './CanvasToolbar';
import { CanvasPopovers, type CanvasTool, type EraserMode, type PenKind, type StylusButtons } from './CanvasPopovers';
import { FloatingFastToolbar } from './FloatingFastToolbar';

const EMPTY_PAGE_MAP: ReadonlyMap<number, Note> = new Map();
const NOOP = () => {};

export interface CanvasHandle {
  finish: () => void;
  snapshot: (region: PageRegion, width?: number) => HTMLCanvasElement | null;
  prepareImages: (elements: CanvasElement[], signal: AbortSignal) => Promise<{ images: ReadonlyMap<string, CanvasImageSource>; release: () => void }>;
  getViewport?: () => Viewport;
  goToPdfPage?: (page: number, fit?: 'page' | 'width') => void;
  fitPdfWidth?: () => void;
  fitPdfPage?: () => void;
}
interface InfiniteCanvasProps {
  notebookOverlay?: React.ReactNode;
  notebookRegions?: PageRegion[];
  notebookPagesMap?: ReadonlyMap<number, Note>;
  notebookDrawnPages?: ReadonlySet<number>;
  notebookLatestTextsRef?: React.RefObject<Map<number, { content?: string; richContent?: string }>>;
  notebookFontVersion?: number;
  notebookPendingFocus?: { pageNumber: number; edge: 'start' | 'end'; token: number } | null;
  onClearNotebookPendingFocus?: () => void;
  onNotebookPageTextChange?: (pageNumber: number, content: string, richContent: string) => void;
  onNotebookOverflowToNextPage?: (fromPageNumber: number, overflowHtml: string, moveFocus: boolean) => void;
  onNotebookNavigatePage?: (targetPageNumber: number, edge: 'start' | 'end') => void;
  onUpdateNotebookFontSize?: (size: number) => void;
  onUpdateNotebookTextColor?: (color: string | null) => void;
  sessionId?: string;
  interactionDisabled?: boolean;
  controllerRef?: React.RefObject<CanvasHandle | null>;
  onAppendNotebookElements?: (pageNumber: number, elements: CanvasElement[]) => void;

  /** Dedicated PDF Study Studio mode options (optional, backwards-compatible). */
  pdfStudyMode?: boolean;
  pdfMode?: 'reading' | 'study';
  pdfPageLayout?: 'single' | 'spread';
  controlledPdfPage?: number;
  onActivePdfPageChange?: (page: number) => void;
  pdfReadingFilter?: 'none' | 'sepia' | 'dark';
  onReadingSwipePage?: (delta: -1 | 1) => void;
  /** When true, blocks all pan & zoom changes while keeping drawing/annotations active. */
  viewportLocked?: boolean;

  /** Immersive architectural rail callbacks (standalone canvas). */
  onBack?: () => void;
  onToggleNav?: () => void;
  title?: string;
  onChangeTitle?: (value: string) => void;
  notebookToolbarNav?: NotebookToolbarNav;

  note: Note;
  onUpdateElements: (elements: CanvasElement[]) => void;
  onUpdateViewport: (viewport: Viewport) => void;
  onViewportTransform?: (viewport: Viewport) => void;
  onUpdatePaper: (paper: NonNullable<Note['canvasPaper']>) => void;
  onUpdateCanvasColors: (backgroundColor: string | null, ruleColor: string | null) => void;
  onUpdateLocalPdfs: (pdfs: NonNullable<Note['localPdfs']>) => void;
  onProvideHeaderControls?: (controls: React.ReactNode | null) => void;
}
type StylusStrokeState = {
  emaPressure: number;
  lastTime: number;
  lastClient: Point;
  firstRawPressure: number;
  hasRealPressure: boolean;
  velocityEma: number;
};
type Gesture = {
  kind: 'draw' | 'shape' | 'pan' | 'pinch' | 'drag' | 'resize' | 'lasso' | 'box' | 'erase' | 'laser';
  pointerId: number; pointerType: string; start: Point; last: Point; before: CanvasElement[]; viewport: Viewport;
  ids: string[]; bounds?: Bounds; draft?: CanvasElement; points?: Point[]; started: number; parent?: CanvasElement; parentLayout?: ReturnType<typeof textLayout>;
  pinch?: { distance: number; world: Point }; moved: boolean; ruler?: boolean;
  stylus?: StylusStrokeState;
};
const TOOL_SHORTCUTS: Partial<Record<CanvasTool, string>> = { select: 'v', pen: 'p', highlighter: 'h', laser: 'q', eraser: 'e', text: 't', rect: 'r', circle: 'o', line: 'l', arrow: 'a' };
const COLOR_HISTORY_LIMIT = 12;
const NOTEBOOK_SPREAD_WIDTH = NOTEBOOK_PAGE_WIDTH * 2 + NOTEBOOK_PAGE_GUTTER;
function notebookFitViewport(rootWidth: number, rootHeight: number, visibleCount: number): Viewport {
  const bookWidth = visibleCount === 1 ? NOTEBOOK_PAGE_WIDTH : NOTEBOOK_SPREAD_WIDTH;
  const isCompact = rootWidth <= 640;
  // Account for the 2-row responsive toolbar on phones so the Wire-O spiral stays completely clear.
  const horizontalMargin = isCompact ? 16 : 56;
  const topInset = isCompact ? 96 : 78;
  const bottomInset = isCompact ? 58 : 38;
  const scale = Math.min((rootWidth - horizontalMargin) / bookWidth, (rootHeight - (topInset + bottomInset)) / NOTEBOOK_PAGE_HEIGHT, 1);
  const zoom = Math.max(0.08, scale);
  const panX = (rootWidth - bookWidth * zoom) / 2;
  const panY = topInset + Math.max(0, (rootHeight - topInset - bottomInset - NOTEBOOK_PAGE_HEIGHT * zoom) / 2);
  return { zoom, panX, panY };
}
const TOOL_SHORTCUTS_KEY = 'ivory-canvas-tool-shortcuts';
const STYLUS_BUTTONS_KEY = 'ivory-canvas-stylus-buttons';
const DEFAULT_PRESET_SLOTS: Array<string | null> = ['#E5E7EB', '#3B82F6', '#EF4444'];
const MAX_PRESET_SLOTS = 8;
const PRESET_SLOTS_STORAGE_KEY = 'ivory-canvas-preset-slots';
function loadPresetSlots(): Array<string | null> {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESET_SLOTS_STORAGE_KEY) || 'null');
    if (Array.isArray(raw) && raw.length >= 1 && raw.length <= MAX_PRESET_SLOTS) {
      return raw.map(item => (item === null ? null : typeof item === 'string' && /^#[\da-f]{6}$/i.test(item) ? item.toUpperCase() : null));
    }
  } catch { /* fallback to defaults */ }
  return [...DEFAULT_PRESET_SLOTS];
}
function savePresetSlots(slots: Array<string | null>): void {
  try {
    localStorage.setItem(PRESET_SLOTS_STORAGE_KEY, JSON.stringify(slots.slice(0, MAX_PRESET_SLOTS)));
  } catch { /* keep session slots */ }
}
function readToolShortcuts(): Partial<Record<CanvasTool, string>> {
  try {
    const saved = JSON.parse(localStorage.getItem(TOOL_SHORTCUTS_KEY) || 'null') as Record<string, unknown> | null;
    if (!saved || typeof saved !== 'object') return TOOL_SHORTCUTS;
    const result = { ...TOOL_SHORTCUTS };
    for (const tool of [...Object.keys(TOOL_SHORTCUTS), 'sticky'] as CanvasTool[]) {
      const key = saved[tool];
      if (typeof key === 'string' && /^[a-z0-9]$/i.test(key)) result[tool] = key.toLowerCase();
    }
    return result;
  } catch { return TOOL_SHORTCUTS; }
}
function readStylusButtons(): StylusButtons {
  try {
    const saved = JSON.parse(localStorage.getItem(STYLUS_BUTTONS_KEY) || 'null') as Partial<StylusButtons> | null;
    const allowed: CanvasTool[] = ['select', 'pen', 'highlighter', 'laser', 'eraser'];
    return { side: allowed.includes(saved?.side as CanvasTool) ? saved!.side! : 'eraser', eraser: allowed.includes(saved?.eraser as CanvasTool) ? saved!.eraser! : 'eraser' };
  } catch { return { side: 'eraser', eraser: 'eraser' }; }
}
function readPressureCurve(): PressureCurve {
  const value = readCanvasPreference<string>('pressure-curve', 'balanced');
  return value === 'soft' || value === 'balanced' || value === 'firm' ? value : 'balanced';
}
const DEFAULT_PEN_WIDTHS: Record<PenKind, number> = {
  fineliner: 1.2,
  ballpoint: 1.5,
  pencil: 1.8,
  fountain: 2.0,
  brush: 3.2,
};
function readPenWidthsByKind(): Record<PenKind, number> {
  try {
    const saved = JSON.parse(localStorage.getItem('ivory-canvas-pen-widths') || 'null') as Partial<Record<PenKind, unknown>> | null;
    if (!saved || typeof saved !== 'object') return { ...DEFAULT_PEN_WIDTHS };
    const result = { ...DEFAULT_PEN_WIDTHS };
    (Object.keys(DEFAULT_PEN_WIDTHS) as PenKind[]).forEach(kind => {
      const value = saved[kind];
      if (typeof value === 'number' && Number.isFinite(value)) {
        result[kind] = Math.min(16, Math.max(0.5, value));
      }
    });
    return result;
  } catch {
    return { ...DEFAULT_PEN_WIDTHS };
  }
}
function hsvToHex(h: number, s: number, v: number) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${f(5)}${f(3)}${f(1)}`.toUpperCase();
}
function hexToHue(hex: string) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  if (!delta) return 0;
  if (max === r) return ((g - b) / delta % 6) * 60;
  if (max === g) return ((b - r) / delta + 2) * 60;
  return ((r - g) / delta + 4) * 60;
}
function hexToHsv(hex: string) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  return { hue: (hexToHue(hex) + 360) % 360, saturation: max ? delta / max : 0, value: max };
}
const PDF_SCALE = 1.2, PDF_PAGE_GAP = 32, PDF_DOCUMENT_GAP = 80, PDF_CACHE_SIZE = 10;
const pdfKey = (id: string, page: number) => 'pdf:' + id + ':' + page;
type LocalCanvasPdf = NonNullable<Note['localPdfs']>[number];
type PdfPageLayout = { x: number; y: number; width: number; height: number };
const pdfLayoutCache = new WeakMap<LocalCanvasPdf, PdfPageLayout[]>();
function pdfPageLayouts(pdf: LocalCanvasPdf): PdfPageLayout[] {
  const cached = pdfLayoutCache.get(pdf);
  if (cached) return cached;
  const dimensions = Array.from({ length: Math.max(0, pdf.pageCount) }, (_, index) => pdf.pageDimensions?.[index] || { width: pdf.width, height: pdf.height });
  const maxWidth = dimensions.reduce((max, page) => Math.max(max, page.width), pdf.width);
  const scale = pdf.scale || PDF_SCALE;
  const pageGap = PDF_PAGE_GAP * scale / PDF_SCALE;
  let y = pdf.y;
  const layouts = dimensions.map(page => {
    const layout = { x: pdf.x + (maxWidth - page.width) * scale / 2, y, width: page.width * scale, height: page.height * scale };
    y += layout.height + pageGap;
    return layout;
  });
  pdfLayoutCache.set(pdf, layouts);
  return layouts;
}
function pdfDocumentBottom(pdf: LocalCanvasPdf) {
  const layouts = pdfPageLayouts(pdf);
  const last = layouts[layouts.length - 1];
  return last ? last.y + last.height : pdf.y;
}
function pageIndexAtY(layouts: PdfPageLayout[], y: number) {
  let low = 0, high = layouts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (layouts[middle].y <= y) low = middle + 1; else high = middle;
  }
  return Math.max(0, low - 1);
}
function transformElementBetweenPdfPages(element: CanvasElement, before: PdfPageLayout, after: PdfPageLayout): CanvasElement {
  const scaleX = after.width / before.width, scaleY = after.height / before.height;
  const transform = (point: { x: number; y: number }) => ({ ...point, x: after.x + (point.x - before.x) * scaleX, y: after.y + (point.y - before.y) * scaleY });
  return {
    ...element,
    ...transform(element),
    width: element.width === undefined ? undefined : element.width * scaleX,
    height: element.height === undefined ? undefined : element.height * scaleY,
    fontSize: element.fontSize === undefined ? undefined : element.fontSize * scaleY,
    strokeWidth: element.strokeWidth === undefined ? undefined : element.strokeWidth * (scaleX + scaleY) / 2,
    endX: element.endX === undefined ? undefined : after.x + (element.endX - before.x) * scaleX,
    endY: element.endY === undefined ? undefined : after.y + ((element.endY ?? element.y) - before.y) * scaleY,
    points: element.points?.map(transform),
  };
}
const PDF_SPREAD_GAP = 24;
function spreadRightVisualLayout(layouts: PdfPageLayout[], leftPage: number): PdfPageLayout | null {
  const left = layouts[leftPage - 1];
  const right = layouts[leftPage];
  if (!left || !right) return null;
  return {
    x: left.x + left.width + PDF_SPREAD_GAP,
    y: left.y + (left.height - right.height) / 2,
    width: right.width,
    height: right.height,
  };
}
function visiblePdfPages(pdfs: NonNullable<Note['localPdfs']>, viewport: Viewport, width: number, height: number, bookPage?: { id: string; page: number; spread?: boolean } | null) {
  const bounds = { left: -viewport.panX / viewport.zoom, top: -viewport.panY / viewport.zoom, right: (width - viewport.panX) / viewport.zoom, bottom: (height - viewport.panY) / viewport.zoom };
  const output: CanvasElement[] = [];
  for (const pdf of pdfs) {
    if (bookPage && pdf.id !== bookPage.id) continue;
    const layouts = pdfPageLayouts(pdf);
    if (bookPage) {
      const layout = layouts[bookPage.page - 1];
      if (layout) output.push({ id: pdfKey(pdf.id, bookPage.page), type: 'pdfPage', pdfAssetId: pdf.id, pdfPageNumber: bookPage.page, ...layout });
      if (bookPage.spread && bookPage.page < pdf.pageCount) {
        const rightLayout = spreadRightVisualLayout(layouts, bookPage.page);
        if (rightLayout) output.push({ id: pdfKey(pdf.id, bookPage.page + 1), type: 'pdfPage', pdfAssetId: pdf.id, pdfPageNumber: bookPage.page + 1, ...rightLayout });
      }
      continue;
    }
    let page = Math.max(0, pageIndexAtY(layouts, bounds.top) - 1);
    while (page < layouts.length && layouts[page].y <= bounds.bottom) {
      const layout = layouts[page];
      if (layout.y + layout.height >= bounds.top) output.push({ id: pdfKey(pdf.id, page + 1), type: 'pdfPage', pdfAssetId: pdf.id, pdfPageNumber: page + 1, ...layout });
      page++;
    }
  }
  const center = (bounds.top + bounds.bottom) / 2;
  return output.sort((a, b) => Math.abs((a.y + (a.height || 0) / 2) - center) - Math.abs((b.y + (b.height || 0) / 2) - center)).slice(0, PDF_CACHE_SIZE);
}
const newCanvasId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
function readCanvasPreference<T>(key: string, fallback: T): T {
  try { const value = JSON.parse(localStorage.getItem(`ivory-canvas-${key}`) || 'null'); return typeof value === typeof fallback ? value : fallback; } catch { return fallback; }
}
const CANVAS_MIN_ZOOM = 0.1;
const CANVAS_MAX_ZOOM = 4.0;
const validViewport = (v?: Viewport): Viewport => ({ zoom: Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, Number.isFinite(v?.zoom) ? v!.zoom : 1)), panX: Number.isFinite(v?.panX) ? v!.panX : 0, panY: Number.isFinite(v?.panY) ? v!.panY : 0 });
const editable = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest('input, textarea, [contenteditable="true"], [role="textbox"]');
const notifyError = (error: unknown) => window.dispatchEvent(new CustomEvent('ivory:storage-issue', { detail: { message: error instanceof Error ? error.message : 'Tuval işlemi tamamlanamadı.' } }));

async function prepareCanvasImage(file: File): Promise<{ data: string; width: number; height: number }> {
  const sourceUrl = URL.createObjectURL(file);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const image = new Image();
    image.src = sourceUrl;
    await image.decode();
    const ratio = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * ratio));
    const height = Math.max(1, Math.round(image.naturalHeight * ratio));
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Görsel işlenemedi.');
    context.drawImage(image, 0, 0, width, height);
    let blob = await new Promise<Blob | null>((resolve) => canvas!.toBlob(resolve, 'image/webp', 0.82));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise<Blob | null>((resolve) => canvas!.toBlob(resolve, 'image/jpeg', 0.78));
    if (!blob) throw new Error('Görsel sıkıştırılamadı.');
    if (blob.size > 900_000) {
      blob = await new Promise<Blob | null>((resolve) => canvas!.toBlob(resolve, blob!.type, 0.58));
    }
    if (!blob || blob.size > 900_000) throw new Error('Sıkıştırılmış görsel 900 KB sınırını aşıyor. Daha küçük bir görsel seç.');
    return { data: await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Görsel okunamadı.'));
      reader.readAsDataURL(blob!);
    }), width, height };
  } finally {
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    URL.revokeObjectURL(sourceUrl);
  }
}



/** A keyed workspace prevents pending gestures/imports from crossing note boundaries. */
export const InfiniteCanvas: React.FC<InfiniteCanvasProps> = props => <CanvasWorkspace key={props.note.id} {...props} />;

const CanvasWorkspace: React.FC<InfiniteCanvasProps> = ({
  note,
  onUpdateElements,
  onUpdateViewport,
  onViewportTransform,
  onUpdatePaper,
  onUpdateCanvasColors,
  onUpdateLocalPdfs,
  onProvideHeaderControls,
  notebookRegions,
  notebookPagesMap,
  notebookDrawnPages,
  notebookLatestTextsRef,
  notebookFontVersion,
  notebookPendingFocus,
  onClearNotebookPendingFocus,
  onNotebookPageTextChange,
  onNotebookOverflowToNextPage,
  onNotebookNavigatePage,
  onUpdateNotebookFontSize,
  onUpdateNotebookTextColor,
  sessionId,
  interactionDisabled,
  controllerRef,
  onAppendNotebookElements,
  notebookOverlay,
  pdfStudyMode = false,
  pdfMode = 'study',
  pdfPageLayout = 'single',
  controlledPdfPage,
  onActivePdfPageChange,
  pdfReadingFilter,
  onReadingSwipePage,
  viewportLocked = false,
  onBack,
  onToggleNav,
  title,
  onChangeTitle,
  notebookToolbarNav,
}) => {
  const isPdfReadingMode = pdfStudyMode && pdfMode === 'reading';
  const onReadingSwipePageRef = useRef(onReadingSwipePage);
  onReadingSwipePageRef.current = onReadingSwipePage;
  const readingSwipeRef = useRef<{ startX: number; startY: number; startTime: number; basePanX: number; basePanY: number; fitsHoriz: boolean; minPanX: number; maxPanX: number; axisLocked: 'none' | 'x' | 'y'; edgeOverscroll: number } | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [railHidden, setRailHidden] = useState(false);
  const viewportLockedRef = useRef(viewportLocked);
  viewportLockedRef.current = viewportLocked;
  const [elements, setElements] = useState<CanvasElement[]>(note.canvasElements || []);
  const elementsRef = useRef(elements);
  const emittedRef = useRef(note.canvasElements);
  const [history, setHistory] = useState<CanvasElement[][]>([elements]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const historyRef = useRef({ entries: [elements], index: 0 });
  const notebookHistoryRef = useRef(new NotebookHistory());
  const sessionRef = useRef(sessionId);

  const updateCallbacksRef = useRef({ onUpdateElements, onUpdateViewport, onUpdatePaper, onUpdateCanvasColors, onUpdateLocalPdfs });
  const onViewportTransformRef = useRef(onViewportTransform);
  onViewportTransformRef.current = onViewportTransform;
  const [viewport, setViewport] = useState(() => validViewport(note.canvasViewport));
  const [canvasWidth, setCanvasWidth] = useState(0);
  const lastPdfFittedWidthRef = useRef<number>(0);
  const lastNotebookFittedWidthRef = useRef<number>(0);
  const lastNotebookVisibleCountRef = useRef<number>(note.notebookVisiblePageCount || 2);
  const viewportRef = useRef(viewport), savedViewportRef = useRef(note.canvasViewport);
  const zoom = viewport.zoom, pan = { x: viewport.panX, y: viewport.panY };
  const [stylusOnlyDraw, setStylusOnlyDraw] = useState(() => readCanvasPreference('stylus-only', false));
  const [pressureCurve, setPressureCurve] = useState<PressureCurve>(readPressureCurve);
  const [tool, setTool] = useState<CanvasTool>(() => (note.kind === 'notebook' ? 'write' : pdfStudyMode && readCanvasPreference('stylus-only', false) ? 'pen' : 'select'));
  const toolRef = useRef(tool); toolRef.current = tool;
  const previousToolRef = useRef<CanvasTool>(note.kind === 'notebook' ? 'write' : 'select');
  const [eraserMode, setEraserMode] = useState<EraserMode>(() => {
    const saved = readCanvasPreference<string>('eraser-mode', 'partial');
    return saved === 'object' ? 'object' : 'partial';
  });
  const eraserModeRef = useRef<EraserMode>(eraserMode);
  eraserModeRef.current = eraserMode;
  const [eraserSize, setEraserSize] = useState<number>(() => {
    const saved = readCanvasPreference<number>('eraser-size', 16);
    return Number.isFinite(saved) ? Math.min(64, Math.max(4, saved)) : 16;
  });
  const eraserSizeRef = useRef<number>(eraserSize);
  eraserSizeRef.current = eraserSize;
  const eraserCursorRef = useRef<Point | null>(null);
  const eraseWorkingRef = useRef<CanvasElement[] | null>(null);
  const eraseDirtyRef = useRef(false);
  const selectToolWithToggle = useCallback((nextTool: CanvasTool) => {
    const current = toolRef.current;
    if (nextTool === 'laser') {
      if (current === 'laser') {
        const restore = previousToolRef.current && previousToolRef.current !== 'laser' ? previousToolRef.current : 'select';
        setTool(restore);
      } else {
        previousToolRef.current = current;
        setTool('laser');
      }
      return;
    }
    previousToolRef.current = nextTool;
    setTool(nextTool);
  }, []);
  const pageEditorRef = useRef<NotebookPageEditorHandle | null>(null);
  const pageTextLayerRef = useRef<HTMLDivElement | null>(null);
  const [activeTextFormat, setActiveTextFormat] = useState<ActiveFormatState>({
    bold: false, italic: false, underline: false, strike: false, highlight: false, bullet: false, todo: false, hasSelection: false,
  });
  const [penKind, setPenKind] = useState<PenKind>(() => readCanvasPreference('pen-kind', 'fineliner'));
  const penKindRef = useRef(penKind);
  penKindRef.current = penKind;
  const [penWidthsByKind, setPenWidthsByKind] = useState<Record<PenKind, number>>(readPenWidthsByKind);
  const [savedColors, setSavedColors] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem('ivory-canvas-saved-colors') || '[]'); return Array.isArray(v) ? v.filter(c => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c)).slice(0, 16) : []; } catch { return []; } });
  const [pdfBusy, setPdfBusy] = useState(false);
  const [visibilityTick, setVisibilityTick] = useState(0);
  const [pdfMessage, setPdfMessage] = useState('');
  const [activePdf, setActivePdf] = useState<string | null>(note.localPdfs?.[0]?.id || null);
  const [activePdfPage, setActivePdfPage] = useState(() => Math.max(1, controlledPdfPage || note.pdfLastPage || 1));
  const activePdfViewRef = useRef({ id: activePdf, page: activePdfPage }); activePdfViewRef.current = { id: activePdf, page: activePdfPage };
  const pdfInitialFitDoneRef = useRef<string | null>(null);
  const prevPdfLayoutRef = useRef<'single' | 'spread'>(pdfPageLayout);
  const predictedPointsRef = useRef<StrokePoint[]>([]);
  const laserTrailRef = useRef<LaserPoint[]>([]);
  const laserStrokeIdRef = useRef(0);
  const bookMode = true;
  const [pdfArrange, setPdfArrange] = useState<{ pdfId: string; page: number } | null>(null);
  const [pdfPositionPreview, setPdfPositionPreview] = useState<{ pdfId: string; x: number; y: number } | null>(null);
  const [rulerEnabled, setRulerEnabled] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const pdfRuntimeRef = useRef<PdfWorkspaceRuntime | null>(null);
  const pdfImportClientRef = useRef<PdfRenderClient | null>(null);
  const latestNoteRef = useRef(note); latestNoteRef.current = note;
  const pdfDimensionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pdfQuality, setPdfQuality] = useState<PdfQualityMode>(readPdfQualityPreference);
  const pageInkIndexRef = useRef<{ elements: CanvasElement[]; byPage: Map<number, CanvasElement[]>; unpaged: CanvasElement[] } | null>(null);
  const getPageInkIndex = (source: CanvasElement[]) => {
    const cached = pageInkIndexRef.current;
    if (cached && cached.elements === source) return cached;
    if (cached && source.length === cached.elements.length + 1 && cached.elements.every((el, idx) => el === source[idx])) {
      const added = source[source.length - 1];
      const byPage = new Map(cached.byPage);
      let unpaged = cached.unpaged;
      const pageNum = added.pdfPageRef?.page;
      if (pageNum) {
        const bucket = byPage.get(pageNum);
        byPage.set(pageNum, bucket ? [...bucket, added] : [added]);
      } else {
        unpaged = [...unpaged, added];
      }
      const next = { elements: source, byPage, unpaged };
      pageInkIndexRef.current = next;
      return next;
    }
    const byPage = new Map<number, CanvasElement[]>();
    const unpaged: CanvasElement[] = [];
    for (let i = 0; i < source.length; i++) {
      const el = source[i];
      const pageNum = el.pdfPageRef?.page;
      if (pageNum) {
        let bucket = byPage.get(pageNum);
        if (!bucket) { bucket = []; byPage.set(pageNum, bucket); }
        bucket.push(el);
      } else {
        unpaged.push(el);
      }
    }
    const next = { elements: source, byPage, unpaged };
    pageInkIndexRef.current = next;
    return next;
  };
  const getVisiblePdfElements = (source: CanvasElement[], leftPage: number, rightPage: number | null) => {
    const index = getPageInkIndex(source);
    const leftBucket = index.byPage.get(leftPage) || [];
    const rightBucket = rightPage ? (index.byPage.get(rightPage) || []) : [];
    if (!index.unpaged.length && !rightBucket.length) return leftBucket;
    if (!index.unpaged.length && !leftBucket.length) return rightBucket;
    return [...index.unpaged, ...leftBucket, ...rightBucket];
  };
  useEffect(() => {
    const onQualityChange = (event: Event) => {
      const next = (event as CustomEvent<{ mode?: PdfQualityMode }>).detail?.mode;
      setPdfQuality(next || readPdfQualityPreference());
    };
    window.addEventListener(PDF_QUALITY_CHANGED_EVENT, onQualityChange);
    return () => window.removeEventListener(PDF_QUALITY_CHANGED_EVENT, onQualityChange);
  }, []);
  const layerKeysRef = useRef({ background: '', pdf: '' });
  const contentCacheRef = useRef<{ elements: CanvasElement[]; key: string; texture: CanvasImageSource | null; imageVersion: number } | null>(null);
  const imageVersionRef = useRef(0);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveInkRef = useRef(new LiveInkRenderer());
  const pdfVersionRef = useRef(0);
  const [pdfStateTick, setPdfStateTick] = useState(0);
  const [selectedStickyColor, setSelectedStickyColor] = useState(() => readCanvasPreference('sticky-color', '#FEF08A'));
  const [stickyPaletteId, setStickyPaletteId] = useState<string | null>(null);
  const [paperTexture, setPaperTexture] = useState<CanvasImageSource | null>(() => getSharedPaperTexture());
  const [selectedPenColor, setSelectedPenColor] = useState(() => readCanvasPreference('pen-color', '#272320'));
  const [penWidth, setPenWidth] = useState(() => {
    const initialKind = readCanvasPreference<PenKind>('pen-kind', 'fineliner');
    const widths = readPenWidthsByKind();
    return widths[initialKind] ?? DEFAULT_PEN_WIDTHS.fineliner;
  });
  const [highlighterWidth, setHighlighterWidth] = useState(() => Math.min(32, Math.max(4, readCanvasPreference('highlighter-width', 14))));
  const handleSelectPenKind = useCallback((kind: PenKind) => {
    setPenKind(kind);
    setPenWidth(penWidthsByKind[kind] ?? DEFAULT_PEN_WIDTHS[kind]);
    previousToolRef.current = 'pen';
    setTool('pen');
  }, [penWidthsByKind]);
  const handleChangePenWidth = useCallback((width: number) => {
    const clamped = Math.min(16, Math.max(0.5, width));
    setPenWidth(clamped);
    setPenWidthsByKind(prev => ({ ...prev, [penKindRef.current]: clamped }));
  }, []);
  const [penPressure, setPenPressure] = useState(() => readCanvasPreference('pen-pressure', true));
  const [toolShortcuts, setToolShortcuts] = useState(readToolShortcuts);
  const [stylusButtons, setStylusButtons] = useState(readStylusButtons);
  const [strokeSmoothing, setStrokeSmoothing] = useState(() => Math.min(2, Math.max(0, readCanvasPreference('stroke-smoothing', 1))));
  const [fingerPanEnabled, setFingerPanEnabled] = useState(() => readCanvasPreference('finger-pan', true));
  const [shapeAssistEnabled, setShapeAssistEnabled] = useState(() => readCanvasPreference('shape-assist', false));
  const [canvasGridOpacity, setCanvasGridOpacity] = useState(() => {
    const saved = readCanvasPreference('grid-opacity', 0.34);
    return Number.isFinite(saved) ? Math.min(1, Math.max(0.08, saved)) : 0.34;
  });
  useEffect(() => {
    const syncCanvasPrefs = () => {
      const savedOpacity = readCanvasPreference('grid-opacity', 0.34);
      setCanvasGridOpacity(Number.isFinite(savedOpacity) ? Math.min(1, Math.max(0.08, savedOpacity)) : 0.34);
      setStylusOnlyDraw(readCanvasPreference('stylus-only', false));
      setFingerPanEnabled(readCanvasPreference('finger-pan', true));
      setShapeAssistEnabled(readCanvasPreference('shape-assist', false));
      setPenPressure(readCanvasPreference('pen-pressure', true));
      const nextEraserMode = readCanvasPreference<string>('eraser-mode', 'partial');
      setEraserMode(nextEraserMode === 'object' ? 'object' : 'partial');
      const nextEraserSize = readCanvasPreference<number>('eraser-size', 16);
      setEraserSize(Number.isFinite(nextEraserSize) ? Math.min(64, Math.max(4, nextEraserSize)) : 16);
    };
    window.addEventListener('ivory:canvas-prefs-changed', syncCanvasPrefs);
    const syncThemeColors = () => {
      syncContainerMetrics();
      layerKeysRef.current = { background: '', pdf: '' };
      contentCacheRef.current = null;
      requestDraw();
    };
    window.addEventListener('ivory:theme-mode-changed', syncThemeColors);
    return () => {
      window.removeEventListener('ivory:canvas-prefs-changed', syncCanvasPrefs);
      window.removeEventListener('ivory:theme-mode-changed', syncThemeColors);
    };
  }, []);
  const [showPenSettings, setShowPenSettings] = useState(false);
  const [openDockMenu, setOpenDockMenu] = useState<CanvasBarMenu>(null);
  const [showCanvasAppearance, setShowCanvasAppearance] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [presetSlots, setPresetSlots] = useState<Array<string | null>>(loadPresetSlots);
  const [editingPresetSlotIndex, setEditingPresetSlotIndex] = useState<number | null>(null);
  const presetPickerOpenedInTickRef = useRef(false);
  const [recentColors, setRecentColors] = useState<string[]>(() => {
    try { const colors = JSON.parse(localStorage.getItem('ivory-canvas-recent-colors') || '[]'); return Array.isArray(colors) ? colors.filter(c => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c)).slice(0, COLOR_HISTORY_LIMIT) : []; } catch { return []; }
  });
  const [colorPickerPosition, setColorPickerPosition] = useState({ left: 12, top: 72 });
  const colorPickerButtonRef = useRef<HTMLButtonElement | null>(null);
  const stickyPaletteButtonRef = useRef<HTMLButtonElement | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false), [lassoMode, setLassoMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingRef = useRef<{ id: string; before: CanvasElement[] } | null>(null);
  const editingFieldRef = useRef<HTMLTextAreaElement | null>(null);
  const keyboardRestoreRef = useRef<Viewport | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null), backgroundCanvasRef = useRef<HTMLCanvasElement | null>(null), pdfCanvasRef = useRef<HTMLCanvasElement | null>(null), canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bindingRearRef = useRef<SVGSVGElement | null>(null), bindingFrontRef = useRef<HTMLElement | SVGSVGElement | null>(null);
  const setBindingRear = useCallback((node: SVGSVGElement | null) => { bindingRearRef.current = node; }, []);
  const setBindingFront = useCallback((node: HTMLElement | SVGSVGElement | null) => { bindingFrontRef.current = node; }, []);
  const stickyDragRef = useRef<{ id: string; startX: number; startY: number; button: HTMLButtonElement; element: CanvasElement } | null>(null);
  const stickyResizeRef = useRef<{ id: string; startX: number; startY: number; width: number; height: number; zoom: number; button: HTMLButtonElement; before: CanvasElement[]; moved: boolean } | null>(null);
  const pdfLongPressRef = useRef<{ timer: number; pointerId: number; x: number; y: number } | null>(null);
  const pdfMoveRef = useRef<{ pointerId: number; pdfId: string; startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const pdfMoveCleanupRef = useRef<(() => void) | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const imagesRef = useRef(new Map<string, CanvasImageSource>());
  const notebookImageOwnersRef = useRef(new Map<string, number>());
  const imageLoadsRef = useRef(new Set<string>());
  const aliveRef = useRef(false);
  const gestureRef = useRef<Gesture | null>(null), touchesRef = useRef(new Map<number, Point>());
  const capturedRef = useRef(new Set<number>());
  const spaceRef = useRef(false);
  const penActiveAtRef = useRef(0);
  const stylusDetectedRef = useRef(false);
  const stylusOnlyManualRef = useRef(false);
  const containerRectRef = useRef<{ left: number; top: number; width: number; height: number }>({ left: 0, top: 0, width: 0, height: 0 });
  const themeColorsRef = useRef<{ text: string; bg: string; border: string }>({ text: '#f2eee7', bg: '#09090b', border: 'rgba(255, 255, 255, 0.10)' });
  const lastDomViewportRef = useRef<{ panX: number; panY: number; zoom: number } | null>(null);
  const activePdfKeyRef = useRef<string | null>(null);
  const lastActivePdfStatusRef = useRef<string | null>(null);
  const frameRef = useRef<number | null>(null);
  const actionsRef = useRef({ draw: () => {}, cancel: () => {}, finishEditing: () => {}, move: (_event: PointerEvent) => {}, finish: (_event: PointerEvent) => {} });

  const syncContainerRect = useCallback(() => {
    const root = containerRef.current;
    if (!root) return;
    const r = root.getBoundingClientRect();
    containerRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
  }, []);

  const syncContainerMetrics = useCallback(() => {
    const root = containerRef.current;
    if (!root) return;
    const r = root.getBoundingClientRect();
    containerRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
    const style = getComputedStyle(root);
    themeColorsRef.current = {
      text: style.getPropertyValue('--text-primary').trim() || '#f2eee7',
      bg: style.getPropertyValue('--bg-main').trim() || style.backgroundColor || '#09090b',
      border: style.getPropertyValue('--border-subtle').trim() || 'rgba(255, 255, 255, 0.10)',
    };
  }, []);

  const requestDraw = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => { frameRef.current = null; if (aliveRef.current) actionsRef.current.draw(); });
  }, []);

  const publishHistory = () => {
    if (notebookRegions) {
      if (toolRef.current === 'write' && pageEditorRef.current) {
        const textUndo = pageEditorRef.current.canUndo();
        const textRedo = pageEditorRef.current.canRedo();
        if (textUndo || textRedo) {
          setHistory(Array.from({ length: 1 + Number(textUndo) + Number(textRedo) }, () => elementsRef.current));
          setHistoryIndex(Number(textUndo));
          return;
        }
      }
      const available = notebookHistoryRef.current.availability(notebookHistoryRef.current.active);
      setHistory(Array.from({ length: 1 + Number(available.undo) + Number(available.redo) }, () => elementsRef.current));
      setHistoryIndex(Number(available.undo)); return;
    }
    setHistory(historyRef.current.entries); setHistoryIndex(historyRef.current.index);
  };
  const record = (next: CanvasElement[], before?: CanvasElement[]) => {
    if (notebookRegions) { notebookHistoryRef.current.record(before || elementsRef.current, next, notebookRegions); publishHistory(); return; }
    const h = historyRef.current;
    if (before && h.entries[h.index] !== before) h.entries[h.index] = before;
    const maxEntries = pdfStudyMode && next.length > 1000 ? 20 : 30;
    h.entries = [...h.entries.slice(0, h.index + 1), next].slice(-maxEntries);
    h.index = h.entries.length - 1; publishHistory();
  };
  const updateAndSaveElements = (next: CanvasElement[], recordHistory = true) => {
    if (!aliveRef.current || next === elementsRef.current) return;
    const before = elementsRef.current;
    if (notebookRegions) next = next.map(el => el.notebookPageNumber ? el : { ...el, notebookPageNumber: owningPage(el, notebookRegions), notebookClip: true });
    elementsRef.current = next; emittedRef.current = next; setElements(next);
    if (recordHistory) record(next, before);
    updateCallbacksRef.current.onUpdateElements(next); requestDraw();
  };
  const previewElements = (next: CanvasElement[]) => { elementsRef.current = next; setElements(next); requestDraw(); };
  const saveViewport = (nextPan: typeof pan, nextZoom: number) => {
    const next = validViewport({ zoom: nextZoom, panX: nextPan.x, panY: nextPan.y });
    const prev = savedViewportRef.current;
    if (prev && Math.abs(prev.panX - next.panX) < 0.5 && Math.abs(prev.panY - next.panY) < 0.5 && Math.abs(prev.zoom - next.zoom) < 0.002) {
      return;
    }
    savedViewportRef.current = next;
    updateCallbacksRef.current.onUpdateViewport(next);
  };
  const applyViewportTransform = (nextPan: typeof pan, nextZoom: number) => {
    viewportRef.current = validViewport({ zoom: nextZoom, panX: nextPan.x, panY: nextPan.y }); requestDraw();
  };
  const publishViewport = (save = true) => {
    const v = viewportRef.current; setViewport({ ...v });
    if (save) saveViewport({ x: v.panX, y: v.panY }, v.zoom);
  };
  const screenToCanvas = (clientX: number, clientY: number) => {
    const rect = containerRectRef.current.width > 0 ? containerRectRef.current : (containerRef.current?.getBoundingClientRect() || { left: 0, top: 0 });
    return screenPoint({ x: clientX, y: clientY }, rect, viewportRef.current);
  };
  const activeSpreadInfo = useMemo(() => {
    if (!pdfStudyMode || pdfPageLayout !== 'spread' || !activePdf) return null;
    const pdf = note.localPdfs?.find(item => item.id === activePdf);
    if (!pdf || activePdfPage >= pdf.pageCount) return null;
    const layouts = pdfPageLayouts(pdf);
    const left = layouts[activePdfPage - 1];
    const rightCanonical = layouts[activePdfPage];
    const rightVisual = spreadRightVisualLayout(layouts, activePdfPage);
    if (!left || !rightCanonical || !rightVisual) return null;
    return {
      pdf,
      leftPage: activePdfPage,
      rightPage: activePdfPage + 1,
      left,
      rightCanonical,
      rightVisual,
      dx: rightVisual.x - rightCanonical.x,
      dy: rightVisual.y - rightCanonical.y,
    };
  }, [pdfStudyMode, pdfPageLayout, activePdf, note.localPdfs, activePdfPage]);
  const getActiveSpreadInfo = useCallback(() => activeSpreadInfo, [activeSpreadInfo]);
  const toVisualEl = useCallback((el: CanvasElement): CanvasElement => {
    return activeSpreadInfo && el.pdfPageRef?.page === activeSpreadInfo.rightPage ? moveElement(el, activeSpreadInfo.dx, activeSpreadInfo.dy) : el;
  }, [activeSpreadInfo]);
  const toCanonicalEl = useCallback((el: CanvasElement): CanvasElement => {
    return activeSpreadInfo && el.pdfPageRef?.page === activeSpreadInfo.rightPage ? moveElement(el, -activeSpreadInfo.dx, -activeSpreadInfo.dy) : el;
  }, [activeSpreadInfo]);
  const visualElements = useMemo(
    () => (pdfStudyMode && pdfPageLayout === 'spread' && activeSpreadInfo ? elements.map(toVisualEl) : elements),
    [pdfStudyMode, pdfPageLayout, activeSpreadInfo, elements, toVisualEl],
  );
  const selectedBounds = selectionBounds(visualElements, selectedIds);
  const selectedSticky = selectedIds.length === 1 ? visualElements.find(el => el.id === selectedIds[0] && el.type === 'sticky') : undefined;
  const activeStickyPicker = stickyPaletteId ? elements.find(el => el.id === stickyPaletteId && el.type === 'sticky') : undefined;
  const pickerColor = activeStickyPicker?.color || (tool === 'sticky' ? selectedStickyColor : tool === 'write' && note.kind === 'notebook' ? note.notebookTextColor || selectedPenColor : selectedPenColor);
  const stickyUiLeft = selectedSticky ? Math.max(6, Math.min(canvasWidth - 142, (selectedSticky.x + (selectedSticky.width || 200)) * zoom + pan.x - 138)) : 0;
  const stickyUiTop = selectedSticky ? Math.max(8, selectedSticky.y * zoom + pan.y - 18) : 0;
  const stickyResizeLeft = selectedSticky ? (selectedSticky.x + (selectedSticky.width || 200)) * zoom + pan.x - 15 : 0;
  const stickyResizeTop = selectedSticky ? (selectedSticky.y + (selectedSticky.height || 160)) * zoom + pan.y - 15 : 0;
  const resetPinchPreview = useCallback(() => {
    for (const layer of [backgroundCanvasRef.current, pdfCanvasRef.current, canvasRef.current]) {
      if (layer && layer.style.transform) {
        layer.style.transform = '';
        layer.style.transformOrigin = '';
      }
    }
  }, []);
  const syncDomViewport = useCallback((v: Viewport) => {
    const lastDom = lastDomViewportRef.current;
    if (!lastDom || lastDom.panX !== v.panX || lastDom.panY !== v.panY || lastDom.zoom !== v.zoom) {
      lastDomViewportRef.current = { panX: v.panX, panY: v.panY, zoom: v.zoom };
      for (const binding of [bindingRearRef.current, bindingFrontRef.current]) if (binding) {
        binding.style.left = `${v.panX}px`; binding.style.top = `${v.panY - 27 * v.zoom}px`;
        binding.style.width = `${NOTEBOOK_PAGE_WIDTH * v.zoom}px`; binding.style.height = `${53 * v.zoom}px`;
        binding.style.visibility = 'visible';
      }
      if (pageTextLayerRef.current) {
        pageTextLayerRef.current.style.transform = `translate3d(${v.panX}px, ${v.panY}px, 0) scale(${v.zoom})`;
        pageTextLayerRef.current.style.visibility = 'visible';
      }
      onViewportTransformRef.current?.(v);
    }
  }, []);
  const releasePointers = () => {
    const root = containerRef.current;
    for (const id of capturedRef.current) { try { if (root?.hasPointerCapture(id)) root.releasePointerCapture(id); } catch { /* Pointer may already be released by the OS. */ } }
    capturedRef.current.clear(); touchesRef.current.clear();
    if (pageTextLayerRef.current) delete pageTextLayerRef.current.dataset.pinchActive;
  };
  const cancelGesture = () => {
    const g = gestureRef.current; gestureRef.current = null; predictedPointsRef.current = []; resetPinchPreview(); releasePointers(); spaceRef.current = false;
    liveInkRef.current.reset(liveCanvasRef.current);
    if (g?.draft?.notebookPageNumber) pageEditorRef.current?.setDrawingActive(g.draft.notebookPageNumber, false, false);
    if (g && g.kind !== 'laser') { eraseWorkingRef.current = null; eraseDirtyRef.current = false; previewElements(g.before); viewportRef.current = g.viewport; publishViewport(false); }
    requestDraw();
  };
  const finishEditing = () => {
    const editing = editingRef.current; editingRef.current = null; setEditingId(null);
    if (keyboardRestoreRef.current) { viewportRef.current = keyboardRestoreRef.current; keyboardRestoreRef.current = null; publishViewport(false); }
    if (editing && editing.before !== elementsRef.current) record(elementsRef.current, editing.before);
    requestDraw();
  };
  const startEditing = (el: CanvasElement) => {
    if (el.type !== 'text' && el.type !== 'sticky') return;
    finishEditing(); editingRef.current = { id: el.id, before: elementsRef.current }; setEditingId(el.id); setSelectedIds([el.id]);
  };
  const handleUndo = () => {
    if (note.kind === 'notebook' && toolRef.current === 'write' && pageEditorRef.current?.undo()) {
      publishHistory();
      return;
    }
    cancelGesture(); finishEditing();
    if (notebookRegions) { const next = notebookHistoryRef.current.move(elementsRef.current, notebookRegions, -1); if (next) { elementsRef.current = next; emittedRef.current = next; setElements(next); updateCallbacksRef.current.onUpdateElements(next); } publishHistory(); requestDraw(); return; }
    const h = historyRef.current;
    if (h.index <= 0) return;
    h.index--; const next = h.entries[h.index]; elementsRef.current = next; emittedRef.current = next; setElements(next); publishHistory(); updateCallbacksRef.current.onUpdateElements(next); requestDraw();
  };
  const handleRedo = () => {
    if (note.kind === 'notebook' && toolRef.current === 'write' && pageEditorRef.current?.redo()) {
      publishHistory();
      return;
    }
    cancelGesture(); finishEditing();
    if (notebookRegions) { const next = notebookHistoryRef.current.move(elementsRef.current, notebookRegions, 1); if (next) { elementsRef.current = next; emittedRef.current = next; setElements(next); updateCallbacksRef.current.onUpdateElements(next); } publishHistory(); requestDraw(); return; }
    const h = historyRef.current;
    if (h.index >= h.entries.length - 1) return;
    h.index++; const next = h.entries[h.index]; elementsRef.current = next; emittedRef.current = next; setElements(next); publishHistory(); updateCallbacksRef.current.onUpdateElements(next); requestDraw();
  };
  const chooseColor = (color: string, sticky = false, remember = true) => {
    if (!sticky && note.kind === 'notebook' && toolRef.current === 'write') {
      pageEditorRef.current?.applyFormat('color', color);
      if (remember) {
        const next = [color.toUpperCase(), ...recentColors.filter(c => c.toUpperCase() !== color.toUpperCase())].slice(0, COLOR_HISTORY_LIMIT);
        setRecentColors(next);
        try { localStorage.setItem('ivory-canvas-recent-colors', JSON.stringify(next)); } catch { /* Session preferences still work. */ }
      }
      return;
    }
    if (sticky) setSelectedStickyColor(color); else setSelectedPenColor(color);
    if (tool === 'select' && selectedIds.length) updateAndSaveElements(elementsRef.current.map(el => selectedIds.includes(el.id) && (sticky ? el.type === 'sticky' : el.type === 'drawing' || el.type === 'shape' || el.type === 'text') ? { ...el, color } : el));
    if (remember) {
      const next = [color.toUpperCase(), ...recentColors.filter(c => c.toUpperCase() !== color.toUpperCase())].slice(0, COLOR_HISTORY_LIMIT);
      setRecentColors(next);
      try { localStorage.setItem('ivory-canvas-recent-colors', JSON.stringify(next)); } catch { /* Session preferences still work. */ }
    }
  };
  const removeRecentColor = (color: string) => {
    const next = recentColors.filter(saved => saved.toUpperCase() !== color.toUpperCase()); setRecentColors(next);
    try { localStorage.setItem('ivory-canvas-recent-colors', JSON.stringify(next)); } catch { /* Keep this session's palette. */ }
  };
  const updateToolShortcut = (toolKey: CanvasTool, value: string) => {
    const key = value.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-1);
    const next = { ...toolShortcuts };
    if (!key) delete next[toolKey]; else {
      for (const [otherTool, assigned] of Object.entries(next)) if (assigned === key && otherTool !== toolKey) delete next[otherTool as CanvasTool];
      next[toolKey] = key;
    }
    setToolShortcuts(next);
    try { localStorage.setItem(TOOL_SHORTCUTS_KEY, JSON.stringify(next)); } catch { /* Keep the current session mapping. */ }
  };
  const updateStylusButton = (button: keyof StylusButtons, value: CanvasTool) => {
    const next = { ...stylusButtons, [button]: value }; setStylusButtons(next);
    try { localStorage.setItem(STYLUS_BUTTONS_KEY, JSON.stringify(next)); } catch { /* Keep the current session mapping. */ }
  };
  const saveCurrentColor = () => {
    const color = (tool === 'sticky' ? selectedStickyColor : selectedPenColor).toUpperCase();
    const next = [color, ...savedColors.filter(saved => saved.toUpperCase() !== color)].slice(0, 16);
    setSavedColors(next);
    try { localStorage.setItem('ivory-canvas-saved-colors', JSON.stringify(next)); } catch { /* Keep favorites for this session. */ }
  };
  const setStickyPaperColor = (id: string, color: string, remember = true) => {
    setSelectedStickyColor(color);
    const next = elementsRef.current.map(el => el.id === id && el.type === 'sticky' ? { ...el, color } : el);
    updateAndSaveElements(next);
    if (remember) {
      const recent = [color.toUpperCase(), ...recentColors.filter(saved => saved.toUpperCase() !== color.toUpperCase())].slice(0, COLOR_HISTORY_LIMIT);
      setRecentColors(recent);
      try { localStorage.setItem('ivory-canvas-recent-colors', JSON.stringify(recent)); } catch { /* Session preferences still work. */ }
    }
  };
  const choosePickerColor = (color: string, remember = true) => activeStickyPicker
    ? setStickyPaperColor(activeStickyPicker.id, color, remember)
    : chooseColor(color, tool === 'sticky', remember);
  const toggleFavoriteColor = (color: string) => {
    const exists = savedColors.some(saved => saved.toUpperCase() === color.toUpperCase());
    const next = exists ? savedColors.filter(saved => saved.toUpperCase() !== color.toUpperCase()) : [color.toUpperCase(), ...savedColors].slice(0, 16);
    setSavedColors(next);
    try { localStorage.setItem('ivory-canvas-saved-colors', JSON.stringify(next)); } catch { /* Keep favorites for this session. */ }
  };
  const removeSavedColor = (color: string) => {
    const next = savedColors.filter(saved => saved.toUpperCase() !== color.toUpperCase());
    setSavedColors(next);
    try { localStorage.setItem('ivory-canvas-saved-colors', JSON.stringify(next)); } catch { /* Keep favorites for this session. */ }
  };
  const handleSelectPresetSlot = (index: number) => {
    const slot = presetSlots[index];
    const currentInk = (tool === 'sticky' ? selectedStickyColor : selectedPenColor).toUpperCase();
    if (slot && slot.toUpperCase() !== currentInk) {
      chooseColor(slot, tool === 'sticky');
      setEditingPresetSlotIndex(null);
      setShowColorPicker(false);
    } else {
      presetPickerOpenedInTickRef.current = true;
      queueMicrotask(() => { presetPickerOpenedInTickRef.current = false; });
      setEditingPresetSlotIndex(index);
      setStickyPaletteId(null);
      setOpenDockMenu(null);
      setShowColorPicker(true);
    }
  };
  const handleAddPresetSlot = () => {
    if (presetSlots.length >= MAX_PRESET_SLOTS) return;
    const next = [...presetSlots, null];
    setPresetSlots(next);
    savePresetSlots(next);
    presetPickerOpenedInTickRef.current = true;
    queueMicrotask(() => { presetPickerOpenedInTickRef.current = false; });
    setEditingPresetSlotIndex(next.length - 1);
    setStickyPaletteId(null);
    setOpenDockMenu(null);
    setShowColorPicker(true);
  };
  const handleEditPresetSlotColor = (index: number, color: string) => {
    const normalized = color.toUpperCase();
    setPresetSlots(prev => {
      if (index < 0 || index >= prev.length) return prev;
      const next = prev.slice();
      next[index] = normalized;
      savePresetSlots(next);
      return next;
    });
    chooseColor(normalized, tool === 'sticky');
  };
  const handleRemovePresetSlot = (index: number) => {
    setPresetSlots(prev => {
      if (prev.length <= 1 || index < 0 || index >= prev.length) return prev;
      const next = prev.filter((_, idx) => idx !== index);
      savePresetSlots(next);
      return next;
    });
    setEditingPresetSlotIndex(curr => {
      if (curr === null) return null;
      if (curr === index) {
        setShowColorPicker(false);
        return null;
      }
      return curr > index ? curr - 1 : curr;
    });
  };
  const reorderSelection = (front: boolean) => {
    const current = elementsRef.current, chosen = current.filter(el => selectedIds.includes(el.id)), rest = current.filter(el => !selectedIds.includes(el.id));
    if (chosen.length) updateAndSaveElements(front ? [...rest, ...chosen] : [...chosen, ...rest]);
  };
  const moveCanvasGroup = (items: CanvasElement[], ids: string[], dx: number, dy: number) => items.map(el => ids.includes(el.id) || (el.parentId && ids.includes(el.parentId)) ? moveElement(el, dx, dy) : el);
  const alignSelection = (axis: 'x' | 'y') => {
    const current = elementsRef.current, byId = new Map(current.map(el => [el.id, el]));
    const owner = (el: CanvasElement) => {
      let root = selectedIds.includes(el.id) ? el : undefined, parentId = el.parentId;
      const visited = new Set<string>([el.id]);
      while (parentId && !visited.has(parentId)) {
        visited.add(parentId); const parent = byId.get(parentId); if (!parent) break;
        if (selectedIds.includes(parent.id)) root = parent;
        parentId = parent.parentId;
      }
      return root;
    };
    const roots = current.filter(el => owner(el)?.id === el.id); if (!roots.length) return;
    const anchor = elementBounds(roots[0]);
    updateAndSaveElements(current.map(el => {
      const root = owner(el); if (!root) return el;
      const bounds = elementBounds(root);
      return moveElement(el, axis === 'x' ? anchor.left - bounds.left : 0, axis === 'y' ? anchor.top - bounds.top : 0);
    }));
  };
  const rotateSelection = (degrees: number) => updateAndSaveElements(elementsRef.current.map(el => selectedIds.includes(el.id) ? { ...el, rotation: ((el.rotation || 0) + degrees + 360) % 360 } : el));
  const resizeSelectedText = (delta: number) => updateAndSaveElements(elementsRef.current.map(el => selectedIds.includes(el.id) && el.type === 'text' ? { ...el, fontSize: Math.min(72, Math.max(10, (el.fontSize || 16) + delta)) } : el));
  const startStickyResize = (event: React.PointerEvent<HTMLButtonElement>, el: CanvasElement) => {
    event.preventDefault(); event.stopPropagation();
    stickyResizeRef.current = { id: el.id, startX: event.clientX, startY: event.clientY, width: el.width || 200, height: el.height || 160, zoom: viewportRef.current.zoom, button: event.currentTarget, before: elementsRef.current, moved: false };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ }
  };
  const moveStickyResize = (event: React.PointerEvent<HTMLButtonElement>) => {
    const resize = stickyResizeRef.current;
    if (!resize || !resize.button.hasPointerCapture(event.pointerId)) return;
    const dx = (event.clientX - resize.startX) / resize.zoom, dy = (event.clientY - resize.startY) / resize.zoom;
    resize.moved ||= Math.abs(dx) + Math.abs(dy) > 2;
    if (!resize.moved) return;
    const width = Math.min(480, Math.max(150, resize.width + dx)), height = Math.min(420, Math.max(120, resize.height + dy));
    previewElements(resize.before.map(el => el.id === resize.id ? { ...el, width, height } : el));
  };
  const finishStickyResize = (_event: React.PointerEvent<HTMLButtonElement>) => {
    const resize = stickyResizeRef.current;
    if (!resize) return;
    stickyResizeRef.current = null;
    const finalElements = elementsRef.current;
    if (resize.moved) {
      elementsRef.current = resize.before;
      updateAndSaveElements(finalElements);
    } else previewElements(resize.before);
  };
  const startStickyMove = (event: React.PointerEvent<HTMLButtonElement>, el: CanvasElement) => {
    event.preventDefault(); event.stopPropagation();
    stickyDragRef.current = { id: el.id, startX: event.clientX, startY: event.clientY, button: event.currentTarget, element: el };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ }
  };
  const moveStickyFromHandle = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = stickyDragRef.current;
    if (!drag || !drag.button.hasPointerCapture(event.pointerId)) return;
    drag.button.style.transform = `translate(${event.clientX - drag.startX}px, ${event.clientY - drag.startY}px)`;
  };
  const finishStickyMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = stickyDragRef.current;
    if (!drag) return;
    stickyDragRef.current = null;
    drag.button.style.transform = '';
    const dx = (event.clientX - drag.startX) / viewportRef.current.zoom, dy = (event.clientY - drag.startY) / viewportRef.current.zoom;
    if (Math.abs(dx) + Math.abs(dy) > 3) updateAndSaveElements(moveCanvasGroup(elementsRef.current, [drag.id], dx, dy));
  };
  const pdfPageBox = useCallback((pdf: LocalCanvasPdf, page: number) => {
    const layouts = pdfPageLayouts(pdf);
    const left = layouts[page - 1] || { x: pdf.x, y: pdf.y, width: pdf.width * PDF_SCALE, height: pdf.height * PDF_SCALE };
    if (pdfStudyMode && pdfPageLayout === 'spread' && page < pdf.pageCount) {
      const right = spreadRightVisualLayout(layouts, page);
      if (right) {
        const top = Math.min(left.y, right.y);
        const bottom = Math.max(left.y + left.height, right.y + right.height);
        return { x: left.x, y: top, width: right.x + right.width - left.x, height: bottom - top };
      }
    }
    return left;
  }, [pdfStudyMode, pdfPageLayout]);

  const zoomAroundCenter = useCallback((nextZoom: number) => {
    if (viewportLockedRef.current) return;
    cancelGesture(); const root = containerRef.current; if (!root) return;
    const v = viewportRef.current, x = root.clientWidth / 2, y = root.clientHeight / 2;
    const pdf = note.localPdfs?.find(item => item.id === activePdf);
    if (pdf) {
      const box = pdfPageBox(pdf, activePdfPage), worldX = box.x + (box.width || 612) / 2, worldY = box.y + (box.height || 792) / 2;
      applyViewportTransform({ x: x - worldX * nextZoom, y: y - worldY * nextZoom }, nextZoom);
    } else applyViewportTransform({ x: x - (x - v.panX) / v.zoom * nextZoom, y: y - (y - v.panY) / v.zoom * nextZoom }, nextZoom);
    publishViewport();
  }, [note.localPdfs, activePdf, activePdfPage, pdfPageBox]);
  const fitPdfWidth = useCallback(() => {
    cancelGesture();
    const root = containerRef.current;
    const pdf = note.localPdfs?.find(item => item.id === activePdf) || note.localPdfs?.[0];
    if (!root || !pdf || root.clientWidth < 40) return;
    const page = Math.max(1, Math.min(pdf.pageCount, activePdfViewRef.current.page || 1));
    const box = pdfPageBox(pdf, page);
    const boxW = box.width || 612, boxH = box.height || 792;
    const horizontalPadding = root.clientWidth < 640 ? 16 : 48;
    const nextZoom = Math.min(2.5, Math.max(0.15, (root.clientWidth - horizontalPadding) / boxW));
    const topClearance = isPdfReadingMode ? 18 : pdfStudyMode ? 56 : 28;
    const bottomClearance = isPdfReadingMode ? 62 : pdfStudyMode ? 66 : 24;
    const availH = Math.max(120, root.clientHeight - topClearance - bottomClearance);
    const scaledH = boxH * nextZoom;
    const targetY = scaledH <= availH ? topClearance + (availH - scaledH) / 2 : topClearance;
    applyViewportTransform({
      x: (root.clientWidth - boxW * nextZoom) / 2 - box.x * nextZoom,
      y: targetY - box.y * nextZoom,
    }, nextZoom);
    activePdfViewRef.current = { id: pdf.id, page };
    publishViewport();
    setActivePdf(pdf.id);
    setActivePdfPage(page);
  }, [note.localPdfs, activePdf, pdfStudyMode, pdfPageBox]);

  const goToPdfPage = useCallback((pdfId: string, pageNumber: number, fitPage = false, fitMode?: 'page' | 'width', persist = true) => {
    const pdf = note.localPdfs?.find(item => item.id === pdfId), root = containerRef.current;
    if (!pdf || !root || root.clientWidth < 60 || root.clientHeight < 60) return;
    const page = Math.max(1, Math.min(pdf.pageCount, pageNumber));
    const box = pdfPageBox(pdf, page);
    // Keep the current scale while paging through one PDF. Re-fitting every
    // differently sized page makes the canvas grid appear to jump/zoom.
    const samePdf = activePdfViewRef.current.id === pdfId;
    const isDesktopFinePointer = root.clientWidth >= 960 && (typeof window === 'undefined' || !window.matchMedia('(pointer: coarse)').matches);
    const topClearance = isPdfReadingMode ? 18 : pdfStudyMode ? (isDesktopFinePointer ? 58 : 54) : 28;
    const bottomClearance = isPdfReadingMode ? 62 : pdfStudyMode ? 66 : 24;
    const availH = Math.max(120, root.clientHeight - topClearance - bottomClearance);
    const horizontalPadding = root.clientWidth < 640 ? 16 : isDesktopFinePointer ? 96 : 36;
    const boxW = box.width || 612, boxH = box.height || 792;
    let nextZoom: number;
    if (fitMode === 'width') {
      nextZoom = Math.min(CANVAS_MAX_ZOOM, Math.max(0.15, (root.clientWidth - horizontalPadding) / boxW));
    } else if (samePdf && !fitPage && fitMode !== 'page') {
      nextZoom = viewportRef.current.zoom;
    } else {
      nextZoom = Math.min(1.5, Math.max(CANVAS_MIN_ZOOM, Math.min(availH / boxH, (root.clientWidth - horizontalPadding) / boxW)));
    }
    const scaledW = boxW * nextZoom, scaledH = boxH * nextZoom;
    const targetY = scaledH <= availH ? topClearance + (availH - scaledH) / 2 : topClearance;
    applyViewportTransform({ x: (root.clientWidth - scaledW) / 2 - box.x * nextZoom, y: targetY - box.y * nextZoom }, nextZoom);
    activePdfViewRef.current = { id: pdf.id, page };
    publishViewport(persist); setActivePdf(pdf.id); setActivePdfPage(page);
    if (persist) onActivePdfPageChange?.(page);
  }, [note.localPdfs, pdfStudyMode, isPdfReadingMode, onActivePdfPageChange, pdfPageBox]);
  const removePdf = async (pdfId: string) => {
    if (!window.confirm('Bu PDF’yi bu cihazdan ve bu nottan kaldırılsın mı? Üzerindeki çizimler notta kalır.')) return;
    pdfRuntimeRef.current?.remove(pdfId);
    try { await deleteLocalPdf(pdfId); } catch { /* The note reference can still be removed if storage was cleared. */ }
    onUpdateLocalPdfs((note.localPdfs || []).filter(item => item.id !== pdfId));
    if (activePdf === pdfId) { setActivePdf(null); setActivePdfPage(1); }
    requestDraw();
  };
  const handleAddSticker = (emoji: string) => {
    const root = containerRef.current; if (!root) return;
    const r = root.getBoundingClientRect(), p = screenToCanvas(r.left + r.width / 2, r.top + r.height / 2);
    updateAndSaveElements([...elementsRef.current, { id: newCanvasId('sticker'), type: 'sticker', content: emoji, x: p.x - 24, y: p.y - 24, width: 48, height: 48 }]);
  };
  const addNoteEmbedAtCenter = (embeddedTitle = 'Canlı Not', embeddedContent = 'Tuvale iliştirilmiş not kartı.') => {
    const root = containerRef.current; if (!root) return;
    finishEditing();
    const rect = root.getBoundingClientRect(), point = screenToCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const el: CanvasElement = {
      id: newCanvasId('noteEmbed'),
      type: 'noteEmbed',
      x: point.x - 110,
      y: point.y - 75,
      width: 220,
      height: 150,
      embeddedNoteTitle: embeddedTitle,
      content: embeddedContent,
    };
    updateAndSaveElements([...elementsRef.current, el]);
    setTool('select');
    setSelectedIds([el.id]);
  };

  const handleConvertInkToText = () => {
    const selectedDrawings = elementsRef.current.filter(el => selectedIds.includes(el.id) && el.type === 'drawing');
    if (selectedDrawings.length === 0) return;
    const recognizedText = recognizeStrokesToText(selectedDrawings);
    const b = selectionBounds(elementsRef.current, selectedDrawings.map(e => e.id));
    const targetX = b ? b.left : selectedDrawings[0].x;
    const targetY = b ? b.top : selectedDrawings[0].y;
    const remaining = elementsRef.current.filter(el => !selectedIds.includes(el.id));
    const convertedSticky: CanvasElement = {
      id: newCanvasId('sticky'),
      type: 'sticky',
      x: targetX,
      y: targetY,
      width: 200,
      height: 140,
      content: recognizedText,
      color: '#FEF08A',
    };
    updateAndSaveElements([...remaining, convertedSticky]);
    setSelectedIds([convertedSticky.id]);
  };

  const addTextAtCenter = (sticky: boolean) => {
    const root = containerRef.current; if (!root) return;
    finishEditing();
    const rect = root.getBoundingClientRect(), point = screenToCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (note.kind === 'notebook') {
      const visibleCount = note.notebookVisiblePageCount || 2;
      if (visibleCount === 1) { point.x = NOTEBOOK_PAGE_WIDTH / 2; point.y = NOTEBOOK_PAGE_HEIGHT / 2; }
      else if (point.x < NOTEBOOK_PAGE_WIDTH + NOTEBOOK_PAGE_GUTTER / 2) { point.x = NOTEBOOK_PAGE_WIDTH / 2; point.y = NOTEBOOK_PAGE_HEIGHT / 2; }
      else { point.x = NOTEBOOK_PAGE_WIDTH + NOTEBOOK_PAGE_GUTTER + NOTEBOOK_PAGE_WIDTH / 2; point.y = NOTEBOOK_PAGE_HEIGHT / 2; }
    }
    const el: CanvasElement = { id: newCanvasId(sticky ? 'sticky' : 'text'), type: sticky ? 'sticky' : 'text', x: point.x - (sticky ? 100 : 110), y: point.y - (sticky ? 80 : 30), width: sticky ? 200 : 220, height: sticky ? 160 : undefined, content: '', color: sticky ? selectedStickyColor : selectedPenColor, fontSize: 16, fontFamily: !sticky && note.kind === 'notebook' ? resolveNotebookFont(note).family : undefined, pdfPageRef: pdfPageAt(point) };
    updateAndSaveElements([...elementsRef.current, el]); setTool('select'); setSelectedIds([el.id]); startEditing(el);
  };
  const fitToView = useCallback(() => {
    cancelGesture();
    const root = containerRef.current;
    if (!root) return;
    if (note.kind === 'notebook') {
      const next = notebookFitViewport(root.clientWidth, root.clientHeight, note.notebookVisiblePageCount || 2);
      applyViewportTransform({ x: next.panX, y: next.panY }, next.zoom);
      publishViewport();
      return;
    }
    const selectedPdf = note.localPdfs?.find(pdf => pdf.id === activePdf);
    if (selectedPdf) {
      goToPdfPage(selectedPdf.id, activePdfPage, true);
      return;
    }
    const bounds = selectionBounds(elementsRef.current, elementsRef.current.map(el => el.id));
    if (!bounds) {
      applyViewportTransform({ x: 0, y: 0 }, 1);
      publishViewport();
      return;
    }
    const bw = Math.max(1, bounds.right - bounds.left);
    const bh = Math.max(1, bounds.bottom - bounds.top);
    const nextZoom = Math.min(2.5, Math.max(0.08, Math.min((root.clientWidth - 80) / bw, (root.clientHeight - 120) / bh, 1.2)));
    const cx = (bounds.left + bounds.right) / 2;
    const cy = (bounds.top + bounds.bottom) / 2;
    applyViewportTransform({ x: root.clientWidth / 2 - cx * nextZoom, y: root.clientHeight / 2 - cy * nextZoom }, nextZoom);
    publishViewport();
  }, [note.kind, note.notebookVisiblePageCount, note.localPdfs, activePdf, activePdfPage, goToPdfPage]);

  const localImageWarning = 'Bu görsel yalnızca bu cihazda saklanacak. Bulut eşitlemesine veya çevrimiçi yedeğe gönderilmez; başka cihazlarda görünmez ve tarayıcı verilerini temizlerseniz kaybolabilir. Devam edilsin mi?';
  const chooseImageFiles = () => { if (window.confirm(localImageWarning)) imageInputRef.current?.click(); };
  const insertImageFiles = async (files: FileList | File[], clientX?: number, clientY?: number, confirmed = false) => {
    const images = Array.from(files).filter(file => file.type.startsWith('image/')).slice(0, 5);
    if (!images.length || (!confirmed && !window.confirm(localImageWarning))) return;
    const root = containerRef.current; if (!root) return;
    const r = root.getBoundingClientRect(), p = screenToCanvas(clientX ?? r.left + r.width / 2, clientY ?? r.top + r.height / 2);
    const region = notebookRegions?.find(r => r.pageNumber === owningPage({ id: '', type: 'image', x: p.x, y: p.y }, notebookRegions));
    const appendNotebook = onAppendNotebookElements;
    const startingSession = sessionId;
    const prepared = await Promise.allSettled(images.map(prepareCanvasImage));
    if (!aliveRef.current && !region) return;
    const additions: CanvasElement[] = [];
    prepared.forEach((result, i) => {
      if (result.status === 'rejected') { notifyError(result.reason); return; }
      const image = result.value, width = Math.min(image.width, 600), height = image.height * width / image.width;
      additions.push({ id: newCanvasId('image'), type: 'image', imageData: image.data, x: p.x - width / 2 + i * 24, y: p.y - height / 2 + i * 24, width, height });
    });
    if (region && appendNotebook) {
      const local = additions.map(el => ({ ...moveElement(el, -region.x, 0), notebookPageNumber: region.pageNumber, notebookClip: true }));
      // An asynchronous import stays attached to its original page, even after navigation.
      if (!aliveRef.current || sessionRef.current !== startingSession) { appendNotebook(region.pageNumber, local); return; }
      additions.forEach(el => { el.notebookPageNumber = region.pageNumber; el.notebookClip = true; });
    }
    // Cancel uncommitted previews first, then append to the latest committed scene.
    cancelGesture(); finishEditing();
    if (additions.length) { updateAndSaveElements([...elementsRef.current, ...additions]); setSelectedIds(additions.map(el => el.id)); setTool('select'); }
  };
  const getPdfRuntime = useCallback(() => {
    if (!pdfRuntimeRef.current) pdfRuntimeRef.current = new PdfWorkspaceRuntime(() => {
      if (!aliveRef.current) return;
      const runtime = pdfRuntimeRef.current; if (!runtime) return;
      for (const [key, source] of imagesRef.current) {
        if (key.startsWith('pdf:')) {
          const live = runtime.bitmaps.get(key);
          if (!live || live.width <= 0 || live.height <= 0) imagesRef.current.delete(key);
        } else if (key.startsWith('pdf-preview:')) {
          const live = runtime.previews.get(key.slice('pdf-preview:'.length));
          if (!live || live.width <= 0 || live.height <= 0) imagesRef.current.delete(key);
        } else if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap && (source.width <= 0 || source.height <= 0)) {
          imagesRef.current.delete(key);
        }
      }
      for (const [key, bitmap] of runtime.bitmaps) if (bitmap.width > 0 && bitmap.height > 0) imagesRef.current.set(key, bitmap);
      for (const [key, bitmap] of runtime.previews) if (bitmap.width > 0 && bitmap.height > 0) imagesRef.current.set(`pdf-preview:${key}`, bitmap);
      const root = containerRef.current;
      if (root) {
        root.dataset.pdfCacheBytes = String(runtime.cacheBytes);
        root.dataset.pdfCachePages = String(runtime.bitmaps.size);
        root.dataset.pdfTileCount = String(runtime.tiles.size);
        root.dataset.pdfTileBytes = String(runtime.tileCacheBytes);
        root.dataset.pdfPreviewPages = String(runtime.diagnostics.previewStarts);
        root.dataset.pdfActiveRenders = String(runtime.activeRenders);
        root.dataset.pdfMaxConcurrent = String(runtime.diagnostics.maxConcurrentRenders);
        root.dataset.pdfRenderStarts = String(runtime.diagnostics.renderStarts);
        root.dataset.pdfRawFallback = String(runtime.isRawFallbackActive);
      }
      if (root) root.dataset.pdfPreviewWriteFailures = String(runtime.diagnostics.previewWriteFailures);
      pdfVersionRef.current++;
      const curKey = activePdfKeyRef.current;
      const nextStatus = curKey ? (runtime.bitmaps.has(curKey) ? 'ready' : runtime.previews.has(curKey) ? 'refining' : runtime.states.get(curKey) || 'opening') : null;
      if (nextStatus !== lastActivePdfStatusRef.current) {
        lastActivePdfStatusRef.current = nextStatus;
        setPdfStateTick(value => value + 1);
      }
      requestDraw();
    }, (id, sizes) => {
      const apply = () => {
        pdfDimensionTimerRef.current = null;
        if (!aliveRef.current) return;
        if (gestureRef.current || editingRef.current || pdfMoveRef.current) {
          if (pdfDimensionTimerRef.current) clearTimeout(pdfDimensionTimerRef.current);
          pdfDimensionTimerRef.current = setTimeout(apply, 100);
          return;
        }
        const current = latestNoteRef.current.localPdfs || [], pdf = current.find(pdf => pdf.id === id);
        if (!pdf || pdf.pageDimensions?.length === pdf.pageCount) return;
        const nextPdf = { ...pdf, pageDimensions: sizes }, before = pdfPageLayouts(pdf), after = pdfPageLayouts(nextPdf);
        const remap = (el: CanvasElement) => {
          const ref = el.pdfPageRef;
          if (!ref || (ref.id !== pdf.id && ref.id !== pdf.contentHash) || !before[ref.page - 1] || !after[ref.page - 1]) return el;
          return transformElementBetweenPdfPages(el, before[ref.page - 1], after[ref.page - 1]);
        };
        const nextElements = elementsRef.current.map(remap);
        historyRef.current.entries = historyRef.current.entries.map(entry => entry.map(remap)); publishHistory();
        updateAndSaveElements(nextElements, false);
        updateCallbacksRef.current.onUpdateLocalPdfs(current.map(item => item.id === id ? nextPdf : item));
        const active = activePdfViewRef.current, v = viewportRef.current;
        if (active.id === id && before[active.page - 1] && after[active.page - 1]) {
          const a = before[active.page - 1], b = after[active.page - 1];
          applyViewportTransform({ x: v.panX + (a.x - b.x) * v.zoom, y: v.panY + (a.y - b.y) * v.zoom }, v.zoom); publishViewport();
        }
        requestDraw();
      };
      if (pdfDimensionTimerRef.current) clearTimeout(pdfDimensionTimerRef.current);
      pdfDimensionTimerRef.current = setTimeout(apply, 0);
    }, () => !!gestureRef.current || !!editingRef.current || !!pdfMoveRef.current);
    return pdfRuntimeRef.current;
  }, [requestDraw]);
  const insertPdfFile = async (file?: File) => {
    if (!file || pdfBusy) return;
    const importingNoteId = note.id;
    const importingViewport = { ...viewportRef.current };
    const importingSession = sessionId;
    setPdfBusy(true); setPdfMessage('PDF güvenli biçimde bu cihaza kaydediliyor…');
    let client: PdfRenderClient | null = null, id: string | null = null, keepStoredId = false;
    try {
      const prepared = await prepareLocalPdf(file);
      if (!aliveRef.current || latestNoteRef.current.id !== importingNoteId) return;
      const hashMatch = (latestNoteRef.current.localPdfs || []).find(pdf => pdf.contentHash === prepared.contentHash);
      let local = await saveLocalPdf(prepared, hashMatch?.id); id = local.id; keepStoredId = !!hashMatch;
      if (!aliveRef.current || latestNoteRef.current.id !== importingNoteId) { if (!keepStoredId) await deleteLocalPdf(local.id); return; }
      setPdfMessage('PDF güvenli biçimde kaydedildi; sayfalar worker’da hazırlanıyor…');
      client = new PdfRenderClient(local.id);
      pdfImportClientRef.current = client;
      const opened = await client.open(prepared.bytes.slice(0));
      if (!aliveRef.current || latestNoteRef.current.id !== importingNoteId) { client.close(); if (!keepStoredId) await deleteLocalPdf(local.id); return; }
      const root = containerRef.current; if (!root) throw new Error('Tuval açılamadı.');
      const first = opened.dimensions[0];
      if (!first || opened.pageCount < 1) throw new Error('PDF sayfa ölçüleri okunamadı.');
      const currentPdfs = latestNoteRef.current.localPdfs || [];
      const legacyMatch = hashMatch || currentPdfs.find(pdf => !pdf.contentHash && pdf.name === prepared.name && pdf.pageCount === opened.pageCount &&
        Math.abs((pdf.pageDimensions?.[0]?.width ?? pdf.width) - first.width) < 1 && Math.abs((pdf.pageDimensions?.[0]?.height ?? pdf.height) - first.height) < 1);
      if (legacyMatch && legacyMatch.id !== local.id) {
        await saveLocalPdf(prepared, legacyMatch.id);
        await deleteLocalPdf(local.id);
        local = { ...prepared, id: legacyMatch.id }; id = local.id; keepStoredId = true;
      }
      const pageDimensions = legacyMatch?.pageDimensions?.length === opened.pageCount ? legacyMatch.pageDimensions : opened.dimensions;
      const maxPageWidth = pageDimensions.reduce((max, page) => Math.max(max, page.width), 0);
      const scale = legacyMatch?.scale || PDF_SCALE;
      const width = Math.max(240, maxPageWidth * scale), height = Math.max(320, first.height * scale);
      const current = importingViewport, worldCenterX = (root.clientWidth / 2 - current.panX) / current.zoom;
      const latestPdfs = latestNoteRef.current.localPdfs || [];
      const previousBottoms = latestPdfs.filter(pdf => pdf.id !== legacyMatch?.id).map(pdf => pdfDocumentBottom(pdf) + PDF_DOCUMENT_GAP);
      const worldTop = previousBottoms.reduce((top, bottom) => Math.max(top, bottom), (36 - current.panY) / current.zoom);
      const metadata: LocalCanvasPdf = { id: local.id, name: legacyMatch?.name || local.name, pageCount: opened.pageCount, addedAt: legacyMatch?.addedAt || local.addedAt, width: Math.max(maxPageWidth, 240 / scale), height: first.height, pageDimensions, contentHash: prepared.contentHash, scale,
        x: legacyMatch?.x ?? worldCenterX - width / 2, y: legacyMatch?.y ?? worldTop };
      if (!aliveRef.current || latestNoteRef.current.id !== importingNoteId) { client.close(); if (!keepStoredId) await deleteLocalPdf(local.id); return; }
      getPdfRuntime().attach(metadata.id, client);
      const latestForSave = latestNoteRef.current.localPdfs || [];
      const pdfs = legacyMatch ? latestForSave.map(pdf => pdf.id === legacyMatch.id ? metadata : pdf) : [...latestForSave, metadata];
      updateCallbacksRef.current.onUpdateLocalPdfs(pdfs);
      if (sessionRef.current !== importingSession) { setPdfMessage(''); return; }
      setActivePdf(local.id); setActivePdfPage(1); setPdfMessage('İlk sayfa hazırlanıyor…');
      const descriptorX = metadata.x, descriptorY = metadata.y;
      const nextZoom = Math.min(1, Math.max(0.08, Math.min((root.clientHeight - 80) / height, (root.clientWidth - 48) / width)));
      applyViewportTransform({ x: (root.clientWidth - width * nextZoom) / 2 - descriptorX * nextZoom, y: 28 - descriptorY * nextZoom }, nextZoom);
      publishViewport();
      const renderScale = Math.min(3.5, Math.max(1.5, (window.devicePixelRatio || 1) * nextZoom));
      getPdfRuntime().setView(metadata, 1, renderScale, pdfPageLayout === 'spread');
      await getPdfRuntime().request(metadata, 1, renderScale);
      if (!aliveRef.current || latestNoteRef.current.id !== importingNoteId) return;
      setPdfMessage('');
      requestDraw();
    } catch (error) {
      if (client) client.close();
      if (id && !keepStoredId) { try { await deleteLocalPdf(id); } catch { /* Ignore a cleanup failure after the original error. */ } }
      const message = error instanceof Error ? error.message : 'PDF açılamadı.';
      if (aliveRef.current && latestNoteRef.current.id === importingNoteId) setPdfMessage(/password|passwordexception|parola/i.test(message) ? 'Bu PDF parola korumalı. Açmak için parolasız bir kopyasını içe aktarın.' : message);
    } finally { if (pdfImportClientRef.current === client) pdfImportClientRef.current = null; if (aliveRef.current && latestNoteRef.current.id === importingNoteId) setPdfBusy(false); }
  };
  const pageDescriptor = (pdf: LocalCanvasPdf, page: number): CanvasElement => {
    const layout = pdfPageLayouts(pdf)[page - 1];
    return { id: pdfKey(pdf.id, page), type: 'pdfPage', pdfAssetId: pdf.id, pdfPageNumber: page, ...(layout || { x: pdf.x, y: pdf.y, width: pdf.width * PDF_SCALE, height: pdf.height * PDF_SCALE }) };
  };
  const pdfPageAt = (point: Point) => {
    const spread = getActiveSpreadInfo();
    if (spread) {
      const id = spread.pdf.contentHash || spread.pdf.id;
      if (point.x >= spread.left.x && point.x <= spread.left.x + spread.left.width && point.y >= spread.left.y && point.y <= spread.left.y + spread.left.height) {
        return { id, page: spread.leftPage };
      }
      if (point.x >= spread.rightVisual.x && point.x <= spread.rightVisual.x + spread.rightVisual.width && point.y >= spread.rightVisual.y && point.y <= spread.rightVisual.y + spread.rightVisual.height) {
        return { id, page: spread.rightPage };
      }
    }
    for (const pdf of note.localPdfs || []) {
      const layouts = pdfPageLayouts(pdf);
      let page = pageIndexAtY(layouts, point.y);
      for (; page < layouts.length && layouts[page].y <= point.y; page++) {
        const layout = layouts[page];
        if (point.y > layout.y + layout.height) continue;
        if (point.x >= layout.x && point.x <= layout.x + layout.width) return { id: pdf.contentHash || pdf.id, page: page + 1 };
      }
    }
    return undefined;
  };
  const renderPdfPage = useCallback((pdf: LocalCanvasPdf, page: number, scale = 1) => getPdfRuntime().request(pdf, page, scale), [getPdfRuntime]);
  const shapeDraft = (g: Gesture, p: Point, shift: boolean): CanvasElement => {
    const start = g.start; let dx = p.x - start.x, dy = p.y - start.y;
    const shape = g.draft!.shapeType;
    if (shift && (shape === 'line' || shape === 'arrow')) { const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * Math.PI / 12, distance = Math.hypot(dx, dy); dx = Math.cos(angle) * distance; dy = Math.sin(angle) * distance; }
    else if (shift) { const side = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * side; dy = Math.sign(dy || 1) * side; }
    if (shape === 'line' || shape === 'arrow') return { ...g.draft!, x: start.x, y: start.y, endX: start.x + dx, endY: start.y + dy };
    return { ...g.draft!, x: Math.min(start.x, start.x + dx), y: Math.min(start.y, start.y + dy), width: Math.max(1, Math.abs(dx)), height: Math.max(1, Math.abs(dy)) };
  };
  const erase = (p: Point) => {
    const current = eraseWorkingRef.current ?? elementsRef.current;
    const zoomSafe = Math.max(0.08, viewportRef.current.zoom);
    const radius = eraserSizeRef.current / zoomSafe;
    const mode = eraserModeRef.current;
    const spreadInfo = pdfStudyMode && activePdf ? getActiveSpreadInfo() : null;
    const visibleSet = pdfStudyMode && activePdf
      ? new Set(getVisiblePdfElements(current, activePdfPage, spreadInfo?.rightPage ?? null).map(el => el.id))
      : null;

    let changed = false;
    const next: CanvasElement[] = [];

    for (let i = 0; i < current.length; i++) {
      const el = current[i];
      if (el.type === 'sticky' || (visibleSet && !visibleSet.has(el.id))) {
        next.push(el);
        continue;
      }
      const visualEl = spreadInfo && el.pdfPageRef?.page === spreadInfo.rightPage
        ? moveElement(el, spreadInfo.dx, spreadInfo.dy)
        : el;

      if (mode === 'partial' && el.type === 'drawing') {
        const fragments = splitDrawingByEraser(visualEl, p, radius, () => newCanvasId('draw'));
        if (fragments === null) {
          next.push(el);
        } else {
          changed = true;
          for (const frag of fragments) {
            next.push(spreadInfo && el.pdfPageRef?.page === spreadInfo.rightPage
              ? moveElement(frag, -spreadInfo.dx, -spreadInfo.dy)
              : frag);
          }
        }
        continue;
      }

      if (hitTestElement(visualEl, p, radius)) {
        changed = true;
      } else {
        next.push(el);
      }
    }

    if (changed) {
      eraseWorkingRef.current = next;
      elementsRef.current = next;
      eraseDirtyRef.current = true;
      requestDraw();
    }
  };
  const capture = (id: number) => { try { containerRef.current?.setPointerCapture(id); capturedRef.current.add(id); } catch { /* Window fallback handles devices without capture. */ } };
  const clearPdfLongPress = () => { const press = pdfLongPressRef.current; if (press) window.clearTimeout(press.timer); pdfLongPressRef.current = null; };
  const arrangePdfAt = (point: Point) => {
    const page = pdfPageAt(point); if (!page) return false;
    const pdf = note.localPdfs?.find(item => item.id === page.id || item.contentHash === page.id);
    if (!pdf) return false;
    cancelGesture(); setPdfPositionPreview(null); setPdfArrange({ pdfId: pdf.id, page: page.page }); return true;
  };
  const movePdf = (pdfId: string, dx: number, dy: number) => {
    const pdf = note.localPdfs?.find(item => item.id === pdfId); if (!pdf) return;
    onUpdateLocalPdfs((note.localPdfs || []).map(item => item.id === pdfId ? { ...item, x: item.x + dx, y: item.y + dy } : item));
    updateAndSaveElements(elementsRef.current.map(el => el.pdfPageRef && (el.pdfPageRef.id === pdfId || el.pdfPageRef.id === pdf.contentHash) ? moveElement(el, dx, dy) : el));
  };
  const startPdfMove = (event: React.PointerEvent<HTMLButtonElement>, pdf: LocalCanvasPdf) => {
    event.preventDefault(); event.stopPropagation();
    pdfMoveCleanupRef.current?.();
    const drag = { pointerId: event.pointerId, pdfId: pdf.id, startX: event.clientX, startY: event.clientY,
      originX: pdfPositionPreview?.x ?? pdf.x, originY: pdfPositionPreview?.y ?? pdf.y, moved: false };
    pdfMoveRef.current = drag;
    const move = (native: PointerEvent) => {
      if (native.pointerId !== drag.pointerId) return;
      const dx = (native.clientX - drag.startX) / viewportRef.current.zoom, dy = (native.clientY - drag.startY) / viewportRef.current.zoom;
      drag.moved ||= Math.hypot(dx, dy) > 2;
      setPdfPositionPreview({ pdfId: drag.pdfId, x: drag.originX + dx, y: drag.originY + dy });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', finish);
      if (pdfMoveCleanupRef.current === cleanup) pdfMoveCleanupRef.current = null;
      if (pdfMoveRef.current === drag) pdfMoveRef.current = null;
    };
    const finish = (native: PointerEvent) => {
      if (native.pointerId !== drag.pointerId) return;
      cleanup();
      if (!aliveRef.current) return;
      const dx = (native.clientX - drag.startX) / viewportRef.current.zoom, dy = (native.clientY - drag.startY) / viewportRef.current.zoom;
      if (native.type === 'pointerup' && drag.moved) movePdf(drag.pdfId, dx, dy); else setPdfPositionPreview(null);
    };
    pdfMoveCleanupRef.current = cleanup;
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', finish); window.addEventListener('pointercancel', finish);
  };
  const resizePdf = (pdfId: string, factor: number) => {
    const pdf = note.localPdfs?.find(item => item.id === pdfId); if (!pdf) return;
    const oldScale = pdf.scale || PDF_SCALE, nextScale = Math.max(0.5, Math.min(2.4, oldScale * factor)); if (nextScale === oldScale) return;
    const oldLayouts = pdfPageLayouts(pdf), nextPdf = { ...pdf, scale: nextScale }, nextLayouts = pdfPageLayouts(nextPdf);
    const sx = nextScale / oldScale;
    const nextElements = elementsRef.current.map(el => {
      if (!el.pdfPageRef || (el.pdfPageRef.id !== pdfId && el.pdfPageRef.id !== pdf.contentHash)) return el;
      const index = el.pdfPageRef.page - 1, a = oldLayouts[index], b = nextLayouts[index]; if (!a || !b) return el;
      return scaleElement(el, { left: a.x, top: a.y, right: a.x + a.width, bottom: a.y + a.height }, sx, sx);
    });
    onUpdateLocalPdfs((note.localPdfs || []).map(item => item.id === pdfId ? nextPdf : item)); updateAndSaveElements(nextElements); requestDraw();
  };
  const isPalmTouch = (event: PointerEvent) =>
    event.pointerType === 'touch' &&
    (isWidePalmContact(event) || (event.width || 0) > 58 || (event.height || 0) > 58 || ((event.width || 0) * (event.height || 0) > 2800));

  const pointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    pdfRuntimeRef.current?.notifyInteraction();
    if (interactionDisabled) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-canvas-ui]')) return;
    const isNotebookTextTarget =
      note.kind === 'notebook' &&
      tool === 'write' &&
      !!target.closest('.notebook-page-sheet-hit, .notebook-page-editor');
    const isTextTarget = editable(target) || (tool === 'write' && !!target.closest('.notebook-page-sheet-hit'));
    if (isTextTarget && !(isNotebookTextTarget && event.pointerType === 'touch')) return;
    if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1) return;
    if (gestureRef.current?.pointerType === 'pen' && event.pointerType !== 'pen') return;
    if (isNotebookTextTarget && event.pointerType === 'touch' && touchesRef.current.size === 0) {
      // Track the first touch for potential 2-finger pinch without hijacking single-finger editing/taps.
      touchesRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      return;
    }
    const nowMs = Date.now();
    const penRecent = penActiveAtRef.current > 0 && nowMs - penActiveAtRef.current < 300;
    const isDrawingTool = tool === 'pen' || tool === 'highlighter' || tool === 'eraser' || tool === 'laser' || tool === 'rect' || tool === 'circle' || tool === 'line' || tool === 'arrow';
    const isPalm = isPalmTouch(event.nativeEvent);
    if (event.pointerType === 'pen') {
      stylusDetectedRef.current = true;
      const existing = gestureRef.current;
      // Retroactively cancel & revert any newly-started touch draw/erase stroke (< 140ms) when pen lands.
      if (existing) {
        if (existing.pointerType === 'touch' && event.timeStamp - existing.started < 140 && existing.kind !== 'laser') {
          previewElements(existing.before);
        }
        cancelGesture();
      }
      penActiveAtRef.current = nowMs;
    }
    predictedPointsRef.current = [];
    const client = { x: event.clientX, y: event.clientY }, p = screenToCanvas(event.clientX, event.clientY);
    if (event.pointerType === 'touch' && touchesRef.current.size >= 1 && !touchesRef.current.has(event.pointerId)) {
      // Second touch landing anywhere starts pinch-zoom immediately (including over notebook text layer).
      touchesRef.current.set(event.pointerId, client);
      if (viewportLockedRef.current) {
        releasePointers();
        return;
      }
      event.preventDefault();
      if (pageTextLayerRef.current) pageTextLayerRef.current.dataset.pinchActive = 'true';
      for (const id of touchesRef.current.keys()) capture(id);
      const points = [...touchesRef.current.values()].slice(0, 2), a = points[0], b = points[1];
      if (!a || !b) return;
      const existing = gestureRef.current;
      if (existing?.draft?.notebookPageNumber) {
        pageEditorRef.current?.setDrawingActive(existing.draft.notebookPageNumber, false, false);
      }
      if (existing && existing.kind !== 'pan' && existing.kind !== 'pinch' && existing.kind !== 'laser') previewElements(existing.before);
      const center = screenToCanvas((a.x + b.x) / 2, (a.y + b.y) / 2);
      gestureRef.current = { kind: 'pinch', pointerId: event.pointerId, pointerType: 'touch', start: p, last: p, before: elementsRef.current, viewport: { ...viewportRef.current }, ids: [], started: event.timeStamp, moved: false, pinch: { distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), world: center } };
      requestDraw(); return;
    }
    event.preventDefault(); containerRef.current?.focus({ preventScroll: true }); finishEditing();
    const pdfHit = pdfPageAt(p);
    if (pdfHit && !pdfStudyMode) {
      clearPdfLongPress();
      const timer = window.setTimeout(() => { pdfLongPressRef.current = null; arrangePdfAt(screenToCanvas(client.x, client.y)); }, 560);
      pdfLongPressRef.current = { timer, pointerId: event.pointerId, x: client.x, y: client.y };
    }
    if (event.pointerType === 'touch') {
      touchesRef.current.set(event.pointerId, client); capture(event.pointerId);
      // Single-finger palm rejection & brief post-pen cooldown only block drawing initiation; pointer stays tracked in touchesRef for 2-finger pinch.
      if (isPalm && (isDrawingTool || stylusOnlyDraw || stylusDetectedRef.current || penRecent)) return;
      if (penRecent && isDrawingTool) return;
    } else { if (gestureRef.current) return; capture(event.pointerId); }
    setShowColorPicker(false); setEditingPresetSlotIndex(null); setOpenDockMenu(null);
    const penSideButton = event.pointerType === 'pen' && (event.button === 2 || (event.buttons & 2) !== 0);
    const penEraserButton = event.pointerType === 'pen' && (event.button === 5 || (event.buttons & 32) !== 0 || (isPenEraser(event.nativeEvent) && !penSideButton));
    const inputTool = event.pointerType === 'pen' ? (penEraserButton ? stylusButtons.eraser : penSideButton ? stylusButtons.side : tool) : tool;
    const stickyLayer = [...elementsRef.current].reverse().map(toVisualEl).find(el => el.type === 'sticky' && p.x >= el.x && p.x <= el.x + (el.width || 200) && p.y >= el.y && p.y <= el.y + textLayout(el).height);
    const effectiveStylusOnly = stylusOnlyDraw || (stylusDetectedRef.current && !stylusOnlyManualRef.current);
    const touchBlockedByStylusOnly = effectiveStylusOnly && event.pointerType === 'touch';
    if (note.kind === 'notebook' && inputTool !== 'select' && !touchBlockedByStylusOnly) {
      const onePage = note.notebookVisiblePageCount === 1;
      const inside = p.y >= 0 && p.y <= NOTEBOOK_PAGE_HEIGHT && (onePage
        ? p.x >= 0 && p.x <= NOTEBOOK_PAGE_WIDTH
        : (p.x >= 0 && p.x <= NOTEBOOK_PAGE_WIDTH) || (p.x >= NOTEBOOK_PAGE_WIDTH + NOTEBOOK_PAGE_GUTTER && p.x <= NOTEBOOK_SPREAD_WIDTH));
      if (!inside) {
        if (event.pointerType !== 'touch') releasePointers();
        return;
      }
    }
    if (notebookRegions) {
      const hitPage = notebookRegions.find(r => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height);
      if (hitPage) { notebookHistoryRef.current.active = hitPage.pageNumber; publishHistory(); }
    }
    const g: Gesture = { kind: 'pan', pointerId: event.pointerId, pointerType: event.pointerType, start: p, last: p, before: elementsRef.current, viewport: { ...viewportRef.current }, ids: [], started: event.timeStamp, moved: false };
    if (isPdfReadingMode) {
      g.kind = 'pan'; g.start = client; g.last = client;
      const rootEl = containerRef.current;
      const pdfObj = note.localPdfs?.find(item => item.id === activePdf) || note.localPdfs?.[0];
      if (rootEl && pdfObj && event.pointerType !== 'pen') {
        const box = pdfPageBox(pdfObj, activePdfPage);
        const z = viewportRef.current.zoom;
        const scaledW = (box.width || 612) * z;
        const fitsHoriz = scaledW <= rootEl.clientWidth + 16;
        const minPanX = fitsHoriz ? (rootEl.clientWidth - scaledW) / 2 - box.x * z : rootEl.clientWidth - (box.x + (box.width || 612)) * z - 16;
        const maxPanX = fitsHoriz ? (rootEl.clientWidth - scaledW) / 2 - box.x * z : -box.x * z + 16;
        readingSwipeRef.current = {
          startX: event.clientX,
          startY: event.clientY,
          startTime: performance.now(),
          basePanX: viewportRef.current.panX,
          basePanY: viewportRef.current.panY,
          fitsHoriz,
          minPanX,
          maxPanX,
          axisLocked: 'none',
          edgeOverscroll: 0,
        };
      } else {
        readingSwipeRef.current = null;
      }
    } else if (target.closest('[data-canvas-resize]')) {
      g.kind = 'resize'; g.ids = selectedIds; g.bounds = selectionBounds(g.before, g.ids) || undefined;
    } else if (target.closest('[data-canvas-move]')) { g.kind = 'drag'; g.ids = selectedIds; }
    else if (touchBlockedByStylusOnly) {
      // Palm Rejection / Stylus-Only mode: 1-finger touch ALWAYS pans smoothly, never creates ink/shapes/eraser strokes.
      g.kind = 'pan'; g.start = client; g.last = client;
    }
    else if (penEraserButton && inputTool === 'eraser') { g.kind = 'erase'; eraseWorkingRef.current = g.before; eraseDirtyRef.current = false; pdfRuntimeRef.current?.notifyInkInteraction(); erase(p); }
    else if (event.button === 1 || spaceRef.current || (event.pointerType === 'touch' && fingerPanEnabled && inputTool === 'select' && !lassoMode && !multiSelectMode)) { g.start = client; g.last = client; }
    else if (inputTool === 'laser') {
      g.kind = 'laser';
      laserStrokeIdRef.current++;
      laserTrailRef.current.push({ x: p.x, y: p.y, t: performance.now(), strokeId: laserStrokeIdRef.current });
    }
    else if (inputTool === 'eraser') { g.kind = 'erase'; eraseWorkingRef.current = g.before; eraseDirtyRef.current = false; pdfRuntimeRef.current?.notifyInkInteraction(); erase(p); }
    else if (inputTool === 'pen' || inputTool === 'highlighter') {
      g.kind = 'draw'; g.ruler = rulerEnabled;
      pdfRuntimeRef.current?.notifyInkInteraction();
      const cachedRect = containerRectRef.current;
      const downRect = cachedRect.width > 0 && cachedRect.height > 0 ? cachedRect : containerRef.current!.getBoundingClientRect();
      const firstSample = pointerSample(event.nativeEvent, downRect, viewportRef.current);
      if (event.pointerType === 'pen') {
        const rawP = event.pressure;
        const isConstantFallback = rawP === 0 || Math.abs(rawP - 0.5) < 0.005;
        const curved = applyPressureCurve(rawP > 0 ? rawP : 0.5, pressureCurve);
        g.stylus = {
          emaPressure: curved,
          lastTime: event.timeStamp,
          lastClient: client,
          firstRawPressure: rawP,
          hasRealPressure: !isConstantFallback,
          velocityEma: 0,
        };
        firstSample.pressure = curved;
      }
      g.draft = { id: newCanvasId('draw'), type: 'drawing', x: 0, y: 0, ...(stickyLayer ? { parentId: stickyLayer.id } : {}), color: selectedPenColor, strokeWidth: inputTool === 'highlighter' ? highlighterWidth : penWidth, isHighlighter: inputTool === 'highlighter', penKind, pdfPageRef: pdfPageAt(p), pressureEnabled: penPressure, smoothing: strokeSmoothing, points: [firstSample] };
    } else if (['arrow', 'line', 'rect', 'circle'].includes(inputTool)) {
      g.kind = 'shape'; g.draft = { id: newCanvasId('shape'), type: 'shape', ...(stickyLayer ? { parentId: stickyLayer.id } : {}), shapeType: inputTool === 'rect' ? 'rectangle' : inputTool as 'arrow' | 'line' | 'circle', x: p.x, y: p.y, width: 1, height: 1, endX: p.x, endY: p.y, color: selectedPenColor, strokeWidth: penWidth, pdfPageRef: pdfPageAt(p) };
    } else if (inputTool === 'text' || inputTool === 'sticky') {
      const el: CanvasElement = toCanonicalEl({ id: newCanvasId(inputTool), type: inputTool, x: p.x, y: p.y, width: inputTool === 'sticky' ? 200 : 220, height: inputTool === 'sticky' ? 160 : undefined, content: '', color: inputTool === 'sticky' ? selectedStickyColor : selectedPenColor, fontSize: 16, fontFamily: inputTool === 'text' && note.kind === 'notebook' ? resolveNotebookFont(note).family : undefined, pdfPageRef: pdfPageAt(p) });
      updateAndSaveElements([...elementsRef.current, el]); setTool('select'); startEditing(el); releasePointers(); return;
    } else if (inputTool === 'write') { g.start = client; g.last = client; }
    else if (lassoMode) { g.kind = 'lasso'; g.points = [p]; }
    else {
      const hit = [...elementsRef.current].reverse().find(el => hitTestElement(toVisualEl(el), p, 8 / viewportRef.current.zoom));
      if (hit) {
        if (event.shiftKey || multiSelectMode) { setSelectedIds(ids => ids.includes(hit.id) ? ids.filter(id => id !== hit.id) : [...ids, hit.id]); releasePointers(); return; }
        g.kind = 'drag'; g.ids = selectedIds.includes(hit.id) ? selectedIds : [hit.id]; setSelectedIds(g.ids);
      } else if (multiSelectMode || event.shiftKey) { g.kind = 'box'; }
      else { g.start = client; g.last = client; setSelectedIds([]); }
    }
    if (g.kind === 'pan' && viewportLockedRef.current) {
      // Viewport locked: never start a pan gesture (pen/highlighter/eraser/shapes/laser/text/sticky/drag/resize still proceed).
      releasePointers();
      return;
    }
    g.parent = stickyLayer; g.parentLayout = stickyLayer ? textLayout(stickyLayer) : undefined;
    if (g.draft && notebookRegions) {
      const pageNumber = stickyLayer?.notebookPageNumber || owningPage(g.draft, notebookRegions);
      g.draft = { ...g.draft, notebookPageNumber: pageNumber, notebookClip: true };
      pageEditorRef.current?.setDrawingActive(pageNumber, true);
    }
    gestureRef.current = g; requestDraw();
  };

  const pointerMove = (event: PointerEvent) => {
    const press = pdfLongPressRef.current;
    if (press && press.pointerId === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) clearPdfLongPress();
    if (event.pointerType === 'pen') {
      stylusDetectedRef.current = true;
      penActiveAtRef.current = Date.now();
    }
    if (isPalmTouch(event) && !touchesRef.current.has(event.pointerId)) return;
    if (toolRef.current === 'eraser' && !isPdfReadingMode && !editingRef.current) {
      const hoverRect = containerRectRef.current.width > 0 ? containerRectRef.current : containerRef.current!.getBoundingClientRect();
      eraserCursorRef.current = { x: event.clientX - hoverRect.left, y: event.clientY - hoverRect.top };
      if (!gestureRef.current) requestDraw();
    } else if (eraserCursorRef.current) {
      eraserCursorRef.current = null;
      if (!gestureRef.current) requestDraw();
    }
    if (event.pointerType === 'touch' && touchesRef.current.has(event.pointerId)) {
      touchesRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    const g = gestureRef.current;
    if (!g) return;
    if (g.pointerType === 'pen' && event.pointerType !== 'pen') return;
    const rect = containerRectRef.current.width > 0 ? containerRectRef.current : containerRef.current!.getBoundingClientRect();
    if (g.kind === 'pinch') {
      readingSwipeRef.current = null;
      if (viewportLockedRef.current) return;
      pdfRuntimeRef.current?.notifyInteraction();
      if (!touchesRef.current.has(event.pointerId)) return;
      touchesRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const [a, b] = [...touchesRef.current.values()]; if (!a || !b || !g.pinch) return;
      const z = Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, g.viewport.zoom * Math.hypot(b.x - a.x, b.y - a.y) / g.pinch.distance));
      applyViewportTransform({ x: (a.x + b.x) / 2 - rect.left - g.pinch.world.x * z, y: (a.y + b.y) / 2 - rect.top - g.pinch.world.y * z }, z); g.moved = true; return;
    }
    if (event.pointerId !== g.pointerId) return;
    const pointerPoint = screenPoint({ x: event.clientX, y: event.clientY }, rect, viewportRef.current);
    const drawingParent = g.draft?.parentId ? g.parent : undefined;
    const parentLayout = g.parentLayout;
    const p = drawingParent && parentLayout ? { x: Math.max(drawingParent.x + 4, Math.min(drawingParent.x + parentLayout.width - 4, pointerPoint.x)), y: Math.max(drawingParent.y + 4, Math.min(drawingParent.y + parentLayout.height - 4, pointerPoint.y)) } : pointerPoint;
    if (g.kind === 'pan') {
      if (viewportLockedRef.current) return;
      pdfRuntimeRef.current?.notifyInteraction();
      const sw = isPdfReadingMode ? readingSwipeRef.current : null;
      const dx = event.clientX - g.start.x;
      const dy = event.clientY - g.start.y;
      g.last = { x: event.clientX, y: event.clientY };
      if (sw && onReadingSwipePageRef.current) {
        if (sw.axisLocked === 'none' && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
          sw.axisLocked = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
        }
        if (sw.fitsHoriz && sw.axisLocked === 'x') {
          const damped = Math.max(-90, Math.min(90, dx * 0.35));
          sw.edgeOverscroll = dx;
          applyViewportTransform({ x: sw.basePanX + damped, y: g.viewport.panY + dy * 0.15 }, g.viewport.zoom);
          g.moved = true;
          return;
        }
        if (!sw.fitsHoriz) {
          const rawPanX = g.viewport.panX + dx;
          const clampedPanX = Math.max(sw.minPanX, Math.min(sw.maxPanX, rawPanX));
          const overscroll = rawPanX - clampedPanX;
          sw.edgeOverscroll = overscroll;
          applyViewportTransform({ x: clampedPanX + Math.max(-60, Math.min(60, overscroll * 0.3)), y: g.viewport.panY + dy }, g.viewport.zoom);
          g.moved ||= Math.hypot(dx, dy) > 3;
          return;
        }
      }
      applyViewportTransform({ x: g.viewport.panX + dx, y: g.viewport.panY + dy }, g.viewport.zoom);
      g.moved ||= Math.hypot(dx, dy) > 3; return;
    }
    const previous = g.last;
    g.last = p; g.moved ||= Math.hypot(p.x - g.start.x, p.y - g.start.y) > 3 / g.viewport.zoom;
    if (g.kind === 'laser') {
      const now = performance.now();
      const samples = pointerSamples(event);
      const minDist = 1.5 / Math.max(0.08, viewportRef.current.zoom);
      const trail = laserTrailRef.current;
      const count = samples.length;
      const spanMs = count > 1 ? Math.min(16, Math.max(1, samples[count - 1].timeStamp - samples[0].timeStamp)) : 0;
      for (let i = 0; i < count; i++) {
        const sample = samples[i];
        const pt = screenPoint({ x: sample.clientX, y: sample.clientY }, rect, viewportRef.current);
        const prev = trail[trail.length - 1];
        if (prev && prev.strokeId === laserStrokeIdRef.current && Math.hypot(pt.x - prev.x, pt.y - prev.y) < minDist) continue;
        const sampleTime = count > 1 ? now - spanMs * (1 - i / (count - 1)) : now;
        trail.push({ x: pt.x, y: pt.y, t: sampleTime, strokeId: laserStrokeIdRef.current });
      }
      requestDraw();
      return;
    }
    if (g.kind === 'draw') {
      pdfRuntimeRef.current?.notifyInkInteraction();
      const points = g.draft!.points!, r = rect;
      for (const sample of pointerSamples(event)) {
        const sampledPoint = pointerSample(sample, r, viewportRef.current);
        if (g.stylus && sample.pointerType === 'pen') {
          const rawP = sample.pressure;
          if (!g.stylus.hasRealPressure && rawP > 0 && Math.abs(rawP - g.stylus.firstRawPressure) > 0.015) {
            g.stylus.hasRealPressure = true;
          }
          const dt = Math.max(1, sample.timeStamp - g.stylus.lastTime);
          const dist = Math.hypot(sample.clientX - g.stylus.lastClient.x, sample.clientY - g.stylus.lastClient.y);
          const speed = dist / dt;
          g.stylus.velocityEma = g.stylus.velocityEma + 0.3 * (speed - g.stylus.velocityEma);
          g.stylus.lastTime = sample.timeStamp;
          g.stylus.lastClient = { x: sample.clientX, y: sample.clientY };
          let targetPressure: number;
          if (g.stylus.hasRealPressure && rawP > 0) {
            targetPressure = applyPressureCurve(rawP, pressureCurve);
          } else {
            // Velocity-assisted width fallback when Android WebView stylus reports constant 0.5 pressure.
            const speedNorm = Math.max(0, Math.min(1, g.stylus.velocityEma / 1.8));
            targetPressure = applyPressureCurve(0.82 - speedNorm * 0.54, pressureCurve);
          }
          // EMA pressure smoothing (alpha = 0.35)
          g.stylus.emaPressure = g.stylus.emaPressure + 0.35 * (targetPressure - g.stylus.emaPressure);
          sampledPoint.pressure = g.stylus.emaPressure;
        }
        let point = drawingParent && parentLayout ? { ...sampledPoint, x: Math.max(drawingParent.x + 4, Math.min(drawingParent.x + parentLayout.width - 4, sampledPoint.x)), y: Math.max(drawingParent.y + 4, Math.min(drawingParent.y + parentLayout.height - 4, sampledPoint.y)) } : sampledPoint;
        let last = points[points.length - 1];
        if (event.type === 'pointerup') point = { ...point, pressure: last.pressure };
        if (g.ruler && points.length) {
          const start = points[0], length = Math.hypot(point.x - start.x, point.y - start.y);
          const angle = Math.round(Math.atan2(point.y - start.y, point.x - start.x) / (Math.PI / 12)) * (Math.PI / 12);
          point = { ...point, x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
          points.splice(1); last = points[0];
        }
        const minDist = Math.max(0.4, 0.8 / Math.max(0.08, viewportRef.current.zoom));
        if (Math.hypot(point.x - last.x, point.y - last.y) >= minDist) {
          points.push(point);
        } else if (point.pressure !== undefined) {
          last.pressure = point.pressure;
        }
      }
      // Live ink renderer draws incrementally without predicted tail; skip redundant predictedPointerSamples work.
      predictedPointsRef.current = [];
      if (event.type === 'pointermove' && event.pointerType === 'pen' && g.ruler) {
        const predictedEvents = predictedPointerSamples(event);
        if (predictedEvents.length && points.length) {
          let anchor = points[points.length - 1];
          const maxJump = 80 / Math.max(0.25, viewportRef.current.zoom);
          const preview: StrokePoint[] = [];
          for (const pred of predictedEvents.slice(0, 4)) {
            const rawPred = pointerSample(pred, r, viewportRef.current);
            const clampedPred = drawingParent && parentLayout
              ? { ...rawPred, x: Math.max(drawingParent.x + 4, Math.min(drawingParent.x + parentLayout.width - 4, rawPred.x)), y: Math.max(drawingParent.y + 4, Math.min(drawingParent.y + parentLayout.height - 4, rawPred.y)) }
              : rawPred;
            if (Math.hypot(clampedPred.x - anchor.x, clampedPred.y - anchor.y) > maxJump) break;
            if (g.stylus) clampedPred.pressure = g.stylus.emaPressure;
            preview.push(clampedPred);
            anchor = clampedPred;
          }
          predictedPointsRef.current = preview;
        }
      }
    } else if (g.kind === 'shape') g.draft = shapeDraft(g, p, event.shiftKey);
    else if (g.kind === 'erase') {
      pdfRuntimeRef.current?.notifyInkInteraction();
      const stepDist = Math.max(2, (eraserSizeRef.current * 0.45) / Math.max(0.08, viewportRef.current.zoom));
      const steps = Math.max(1, Math.min(24, Math.ceil(Math.hypot(p.x - previous.x, p.y - previous.y) / stepDist)));
      for (let i = 1; i <= steps; i++) erase({ x: previous.x + (p.x - previous.x) * i / steps, y: previous.y + (p.y - previous.y) * i / steps });
    }
    else if (g.kind === 'drag') previewElements(moveCanvasGroup(g.before, g.ids, p.x - g.start.x, p.y - g.start.y));
    else if (g.kind === 'resize' && g.bounds) {
      const width = Math.max(1, g.bounds.right - g.bounds.left), height = Math.max(1, g.bounds.bottom - g.bounds.top);
      let sx = Math.max(16, width + p.x - g.start.x) / width, sy = Math.max(16, height + p.y - g.start.y) / height;
      // Non-uniform world scaling of a rotated box introduces shear. Keep the
      // aspect ratio for rotated selections so rendering and hit geometry agree.
      if (g.before.some(el => g.ids.includes(el.id) && el.rotation)) sx = sy = Math.max(sx, sy);
      previewElements(g.before.map(el => g.ids.includes(el.id) ? scaleElement(el, g.bounds!, sx, sy) : el));
    } else if (g.kind === 'lasso') g.points!.push(p);
    requestDraw();
  };

  const finishGesture = (event: PointerEvent) => {
    const hadTouch = touchesRef.current.has(event.pointerId);
    touchesRef.current.delete(event.pointerId);
    capturedRef.current.delete(event.pointerId);
    const press = pdfLongPressRef.current;
    if (press?.pointerId === event.pointerId) clearPdfLongPress();
    if (event.pointerType === 'pen') penActiveAtRef.current = Date.now();
    const g = gestureRef.current;
    if (!g || (g.kind !== 'pinch' && event.pointerId !== g.pointerId) || (g.kind === 'pinch' && !hadTouch)) return;
    // Include the release position even if the browser did not dispatch its final move.
    if (g.kind !== 'pinch' && g.kind !== 'draw' && g.kind !== 'laser') pointerMove(event);
    if (g.kind === 'draw') {
      // Process release with the same parent clipping and ruler snapping as movement.
      pointerMove(event);
    }
    predictedPointsRef.current = [];
    liveInkRef.current.reset(liveCanvasRef.current);
    resetPinchPreview();
    gestureRef.current = null; releasePointers();
    if (g.kind === 'laser') {
      requestDraw();
      return;
    }
    if (g.kind === 'pan' || g.kind === 'pinch') {
      const sw = isPdfReadingMode && g.kind === 'pan' ? readingSwipeRef.current : null;
      readingSwipeRef.current = null;
      if (sw && onReadingSwipePageRef.current) {
        const dx = event.clientX - sw.startX;
        const dt = performance.now() - sw.startTime;
        const shouldFlip = sw.fitsHoriz
          ? (sw.axisLocked === 'x' && (Math.abs(dx) >= 56 || (Math.abs(dx) >= 28 && dt < 260)))
          : Math.abs(sw.edgeOverscroll) >= 72;
        if (shouldFlip) {
          const dir: -1 | 1 = (sw.fitsHoriz ? dx : sw.edgeOverscroll) < 0 ? 1 : -1;
          applyViewportTransform({ x: sw.basePanX, y: sw.basePanY }, viewportRef.current.zoom);
          onReadingSwipePageRef.current(dir);
          requestDraw();
          return;
        }
        if (sw.fitsHoriz && sw.axisLocked === 'x') {
          applyViewportTransform({ x: sw.basePanX, y: sw.basePanY }, viewportRef.current.zoom);
          publishViewport(false);
          requestDraw();
          return;
        }
      }
      publishViewport(g.moved);
      if (g.kind === 'pan' && !g.moved && g.pointerType === 'touch' && tool === 'select') {
        const p = screenToCanvas(event.clientX, event.clientY), hit = [...elementsRef.current].reverse().find(el => hitTestElement(toVisualEl(el), p, 8 / viewportRef.current.zoom));
        if (hit) setSelectedIds(ids => multiSelectMode ? ids.includes(hit.id) ? ids.filter(id => id !== hit.id) : [...ids, hit.id] : [hit.id]);
        else setSelectedIds([]);
      }
    }
    else if (g.kind === 'draw' || (g.kind === 'shape' && g.moved)) {
      pdfRuntimeRef.current?.notifyInkInteraction();
      let draft = g.draft!;
      if (g.kind === 'draw' && shapeAssistEnabled && !draft.isHighlighter) {
        draft = recognizeFreehandShape(draft, g.viewport.zoom);
      }
      updateAndSaveElements([...elementsRef.current, toCanonicalEl(draft)]);
      if (draft.notebookPageNumber) pageEditorRef.current?.setDrawingActive(draft.notebookPageNumber, false, true);
      if (g.kind === 'shape') setTool('select');
    } else if (g.kind === 'shape' && g.draft?.notebookPageNumber) {
      pageEditorRef.current?.setDrawingActive(g.draft.notebookPageNumber, false, false);
    } else if ((g.kind === 'drag' || g.kind === 'resize') && !g.moved) {
      previewElements(g.before);
    } else if (g.kind === 'erase') {
      const didErase = eraseDirtyRef.current && elementsRef.current !== g.before;
      eraseWorkingRef.current = null;
      eraseDirtyRef.current = false;
      if (didErase) {
        pdfRuntimeRef.current?.notifyInkInteraction();
        const final = elementsRef.current;
        elementsRef.current = g.before;
        updateAndSaveElements(final);
      }
    } else if ((g.kind === 'drag' || g.kind === 'resize') && elementsRef.current !== g.before) {
      pdfRuntimeRef.current?.notifyInkInteraction();
      const final = elementsRef.current; elementsRef.current = g.before; updateAndSaveElements(final);
    } else if (g.kind === 'lasso' || g.kind === 'box') {
      const area = { left: Math.min(g.start.x, g.last.x), top: Math.min(g.start.y, g.last.y), right: Math.max(g.start.x, g.last.x), bottom: Math.max(g.start.y, g.last.y) };
      setSelectedIds(elementsRef.current.filter(el => {
        const b = elementBounds(el);
        if (g.kind === 'box') return b.right >= area.left && b.left <= area.right && b.bottom >= area.top && b.top <= area.bottom;
        const polygon = g.points || []; return polygon.length > 2 && ([{ x: b.left, y: b.top }, { x: b.right, y: b.top }, { x: b.right, y: b.bottom }, { x: b.left, y: b.bottom }, { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 }].some(p => pointInPolygon(p, polygon)) || polygon.some(p => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom));
      }).map(el => el.id));
    }
    requestDraw();
  };

  const draw = () => {
    const canvas = canvasRef.current, liveCanvas = liveCanvasRef.current, backgroundCanvas = backgroundCanvasRef.current, pdfCanvas = pdfCanvasRef.current, root = containerRef.current; if (!canvas || !liveCanvas || !backgroundCanvas || !pdfCanvas || !root) return;
    const width = root.clientWidth, height = root.clientHeight;
    const isCoarsePointer = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    const maxDpr = isCoarsePointer ? 2 : 2.25;
    const pixelBudget = isCoarsePointer ? 2_800_000 : 4_500_000;
    const dpr = Math.min(maxDpr, window.devicePixelRatio || 1, Math.sqrt(pixelBudget / Math.max(1, width * height)));
    const v = viewportRef.current, g = gestureRef.current;
    // Fast-path during active freehand stroke: when canvas dimensions and cached layers are already warm,
    // draw ONLY the incremental live stroke + predicted tail onto liveCanvas without touching DOM or layer keys.
    const targetW = Math.floor(width * dpr), targetH = Math.floor(height * dpr);
    // Keep only pdfCanvas slightly sharper in raw mode without multiplying GPU memory across all 4 layers.
    const pdfMaxDpr = pdfStudyMode && pdfQuality === 'raw' ? (isCoarsePointer ? 2 : 2.5) : maxDpr;
    const pdfPixelBudget = pdfStudyMode && pdfQuality === 'raw' ? (isCoarsePointer ? 3_600_000 : 6_500_000) : pixelBudget;
    const pdfDpr = Math.min(pdfMaxDpr, window.devicePixelRatio || 1, Math.sqrt(pdfPixelBudget / Math.max(1, width * height)));
    const pdfTargetW = Math.floor(width * pdfDpr), pdfTargetH = Math.floor(height * pdfDpr);
    const layersSized = liveCanvas.width === targetW && liveCanvas.height === targetH && canvas.width === targetW && canvas.height === targetH && pdfCanvas.width === pdfTargetW && pdfCanvas.height === pdfTargetH;
    const theme = themeColorsRef.current;
    const isLegacyDefaultCanvas = note.canvasBackgroundColor?.toLowerCase() === '#121212' && (!note.canvasRuleColor || note.canvasRuleColor.toLowerCase() === '#343434');
    const resolvedCanvasBg = isLegacyDefaultCanvas ? theme.bg : (note.canvasBackgroundColor || theme.bg);
    const resolvedCanvasRule = isLegacyDefaultCanvas ? theme.border : (note.canvasRuleColor || theme.border);
    const isDarkBg = note.kind === 'notebook'
      ? isDarkColor(note.notebookPaperColor || '#FFFEFA', false)
      : pdfStudyMode
        ? false
        : isDarkColor(resolvedCanvasBg, false);
    if (g?.kind === 'draw' && g.draft && !g.ruler && layersSized && layerKeysRef.current.background && contentCacheRef.current?.elements === elementsRef.current) {
      const ctx = liveCanvas.getContext('2d', { desynchronized: true }) || liveCanvas.getContext('2d');
      if (ctx) {
        const fastContentOptions = { isDarkBg, viewport: v, dpr, width, height, textColor: theme.text, background: undefined, gridColor: note.canvasRuleColor || theme.border, paper: 'blank' as const, pdfPages: [], notebookPages: undefined, notebookRegions, notebookCoverColor: note.notebookCoverColor, notebookTotalPages: note.notebookPageCount || 2, notebookStart: note.notebookPageNumber, images: imagesRef.current, paperTexture, editingId: editingRef.current?.id, layer: 'content' as const };
        const incremental = liveInkRef.current.draw(ctx, g.draft, fastContentOptions, g.parent);
        if (!incremental) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
          renderScene(ctx, [g.draft], { ...fastContentOptions, stickyParents: g.parent ? [g.parent] : undefined });
          if (predictedPointsRef.current.length) {
            drawPredictedStrokeTail(ctx, g.draft, predictedPointsRef.current, fastContentOptions, g.parent);
          }
        }
        return;
      }
    }
    // Fast-path during active laser trail or eraser hover cursor: repaint ONLY liveCanvas without touching cached layers
    const hasLaserFastPath =
      laserTrailRef.current.length > 0 &&
      !g?.draft &&
      g?.kind !== 'drag' &&
      g?.kind !== 'resize' &&
      g?.kind !== 'lasso' &&
      g?.kind !== 'box' &&
      g?.kind !== 'pan' &&
      g?.kind !== 'pinch' &&
      g?.kind !== 'erase';
    const hasEraserCursorOnly =
      !hasLaserFastPath &&
      !g &&
      toolRef.current === 'eraser' &&
      !isPdfReadingMode &&
      !editingRef.current &&
      !selectedIds.length;
    if ((hasLaserFastPath || hasEraserCursorOnly) && layersSized && layerKeysRef.current.background && contentCacheRef.current?.elements === elementsRef.current) {
      const ctx = liveCanvas.getContext('2d', { desynchronized: true }) || liveCanvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
        if (hasLaserFastPath) {
          const now = performance.now();
          laserTrailRef.current = laserTrailRef.current.filter(pt => now - pt.t < LASER_TTL_MS);
          if (laserTrailRef.current.length) {
            drawLaserTrail(ctx, laserTrailRef.current, now, v, dpr);
            requestDraw();
          }
        }
        if (toolRef.current === 'eraser' && eraserCursorRef.current && !isPdfReadingMode && !editingRef.current) {
          const ec = eraserCursorRef.current;
          const r = eraserSizeRef.current;
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.beginPath();
          ctx.arc(ec.x, ec.y, r, 0, Math.PI * 2);
          ctx.fillStyle = isDarkBg ? 'rgba(255, 255, 255, 0.08)' : 'rgba(28, 26, 34, 0.06)';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = isDarkBg ? 'rgba(242, 238, 231, 0.85)' : 'rgba(28, 26, 34, 0.72)';
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        }
        return;
      }
    }
    for (const layer of [backgroundCanvas, canvas, liveCanvas]) if (layer.width !== targetW || layer.height !== targetH) { layer.width = targetW; layer.height = targetH; layerKeysRef.current = { background: '', pdf: '' }; contentCacheRef.current = null; }
    if (pdfCanvas.width !== pdfTargetW || pdfCanvas.height !== pdfTargetH) { pdfCanvas.width = pdfTargetW; pdfCanvas.height = pdfTargetH; layerKeysRef.current.pdf = ''; }
    const ctx = liveCanvas.getContext('2d', { desynchronized: true }) || liveCanvas.getContext('2d'), contentCtx = canvas.getContext('2d'), backgroundCtx = backgroundCanvas.getContext('2d'), pdfCtx = pdfCanvas.getContext('2d'); if (!ctx || !contentCtx || !backgroundCtx || !pdfCtx) return;
    const isIncrementalLiveDraw = !!(g?.kind === 'draw' && g.draft && !g.ruler);
    if (!isIncrementalLiveDraw) {
      liveInkRef.current.reset(liveCanvas);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
    }
    // GPU-composited pinch preview: avoid clearing/re-rendering all layers on every frame during pinch.
    if (g?.kind === 'pinch' && layersSized && layerKeysRef.current.background && contentCacheRef.current?.elements === elementsRef.current) {
      const base = g.viewport;
      const sx = v.zoom / Math.max(0.0001, base.zoom);
      const tx = v.panX - base.panX * sx;
      const ty = v.panY - base.panY * sx;
      const transform = `translate3d(${tx}px, ${ty}px, 0) scale(${sx})`;
      for (const layer of [backgroundCanvas, pdfCanvas, canvas]) {
        layer.style.transformOrigin = '0 0';
        layer.style.transform = transform;
      }
      syncDomViewport(v);
      return;
    }
    resetPinchPreview();
    // Only mutate binding & text-layer DOM styles when viewport actually changed (prevents 120-240Hz layer re-rasterization).
    syncDomViewport(v);
    const spreadPages = note.kind === 'notebook' ? (note.notebookVisiblePageCount === 1
      ? [{ x: 0, y: 0, width: NOTEBOOK_PAGE_WIDTH, height: NOTEBOOK_PAGE_HEIGHT, paperColor: note.notebookPaperColor || '#FFFEFA', ruleColor: note.notebookRuleColor || '#D6D9E0', paper: note.notebookPaper || 'ruled' }]
      : [{ x: 0, y: 0, width: NOTEBOOK_PAGE_WIDTH, height: NOTEBOOK_PAGE_HEIGHT, paperColor: note.notebookPaperColor || '#FFFEFA', ruleColor: note.notebookRuleColor || '#D6D9E0', paper: note.notebookPaper || 'ruled' }, { x: NOTEBOOK_PAGE_WIDTH + NOTEBOOK_PAGE_GUTTER, y: 0, width: NOTEBOOK_PAGE_WIDTH, height: NOTEBOOK_PAGE_HEIGHT, paperColor: note.notebookPaperColor || '#FFFEFA', ruleColor: note.notebookRuleColor || '#D6D9E0', paper: note.notebookPaper || 'ruled' }]) : undefined;
    const pdfs = (note.localPdfs || []).map(pdf => pdfPositionPreview?.pdfId === pdf.id ? { ...pdf, x: pdfPositionPreview.x, y: pdfPositionPreview.y } : pdf);
    const isSpreadView = pdfStudyMode && pdfPageLayout === 'spread';
    const pdfPages = visiblePdfPages(pdfs, v, width, height, bookMode && activePdf ? { id: activePdf, page: activePdfPage, spread: isSpreadView } : null);
    const options = { isDarkBg, viewport: v, dpr, width, height, textColor: theme.text, background: note.kind === 'notebook' ? theme.bg : resolvedCanvasBg, gridColor: resolvedCanvasRule, gridOpacity: canvasGridOpacity, paper: (note.kind === 'notebook' || pdfStudyMode) ? 'blank' as const : note.canvasPaper || 'dots', pdfPages, notebookPages: spreadPages, notebookRegions, notebookCoverColor: note.notebookCoverColor, notebookTotalPages: note.notebookPageCount || 2, notebookStart: note.notebookPageNumber, images: imagesRef.current, paperTexture, editingId: editingRef.current?.id };
    const vpKey = `${width}|${height}|${dpr}|${v.zoom}|${v.panX}|${v.panY}`;
    const backgroundKey = `${vpKey}|${options.background}|${options.gridColor}|${canvasGridOpacity.toFixed(2)}|${options.paper}|${note.notebookVisiblePageCount || 0}|${note.notebookPaperColor || ''}|${note.notebookRuleColor || ''}|${note.notebookPaper || ''}|${options.notebookStart || 0}|${paperTexture ? 1 : 0}|${options.notebookCoverColor || ''}|${options.notebookTotalPages}`;
    if (layerKeysRef.current.background !== backgroundKey) {
      backgroundCtx.setTransform(1, 0, 0, 1, 0, 0); backgroundCtx.clearRect(0, 0, backgroundCanvas.width, backgroundCanvas.height);
      renderScene(backgroundCtx, [], { ...options, layer: 'background', pdfPages: [] }); layerKeysRef.current.background = backgroundKey;
    }
    const pdfPagesSig = pdfPages.length ? pdfPages.map(p => `${p.id}:${p.x}:${p.y}:${p.width}:${p.height}`).join(',') : '';
    const pdfLayerKey = `${vpKey}|${pdfDpr}|${pdfPagesSig}|${pdfVersionRef.current}`;
    if (layerKeysRef.current.pdf !== pdfLayerKey) {
      pdfCtx.setTransform(1, 0, 0, 1, 0, 0); pdfCtx.clearRect(0, 0, pdfCanvas.width, pdfCanvas.height);
      pdfCtx.imageSmoothingEnabled = true; pdfCtx.imageSmoothingQuality = 'high';
      renderScene(pdfCtx, [], { ...options, dpr: pdfDpr, layer: 'pdf', background: undefined, notebookPages: undefined, pdfStates: pdfRuntimeRef.current?.states, pdfTiles: pdfRuntimeRef.current?.tiles }); layerKeysRef.current.pdf = pdfLayerKey;
    }
    const contentOptions = { ...options, layer: 'content' as const, background: undefined, notebookPages: undefined, pdfPages: [] };
    const contentKey = `${vpKey}|${isDarkBg ? 1 : 0}|${options.textColor}|${options.editingId || ''}|${note.font || ''}|${note.notebookCustomFontId || ''}|${notebookFontVersion || 0}|${pdfStudyMode ? activePdfPage : 0}|${isSpreadView ? 1 : 0}`;
    const cached = contentCacheRef.current;
    if (!cached || cached.elements !== elementsRef.current || cached.key !== contentKey || cached.texture !== paperTexture || cached.imageVersion !== imageVersionRef.current) {
      const currentEls = elementsRef.current;
      const canIncrementalAppend =
        !!cached &&
        cached.key === contentKey &&
        cached.texture === paperTexture &&
        cached.imageVersion === imageVersionRef.current &&
        currentEls.length === cached.elements.length + 1 &&
        cached.elements.every((el, idx) => el === currentEls[idx]) &&
        (currentEls[currentEls.length - 1].type === 'drawing' || currentEls[currentEls.length - 1].type === 'shape');

      const spreadInfo = getActiveSpreadInfo();
      if (canIncrementalAppend) {
        const added = currentEls[currentEls.length - 1];
        const visibleOnPdf =
          !pdfStudyMode ||
          !activePdf ||
          !added.pdfPageRef ||
          added.pdfPageRef.page === activePdfPage ||
          (!!spreadInfo && added.pdfPageRef.page === spreadInfo.rightPage);
        if (visibleOnPdf) {
          const visualAdded = spreadInfo && added.pdfPageRef?.page === spreadInfo.rightPage
            ? moveElement(added, spreadInfo.dx, spreadInfo.dy)
            : added;
          const stickyParents = added.parentId
            ? currentEls.filter(el => el.id === added.parentId).map(el => (spreadInfo && el.pdfPageRef?.page === spreadInfo.rightPage ? moveElement(el, spreadInfo.dx, spreadInfo.dy) : el))
            : undefined;
          renderScene(contentCtx, [visualAdded], { ...contentOptions, stickyParents });
        }
        contentCacheRef.current = { elements: currentEls, key: contentKey, texture: paperTexture, imageVersion: imageVersionRef.current };
      } else {
        contentCtx.setTransform(1, 0, 0, 1, 0, 0); contentCtx.clearRect(0, 0, canvas.width, canvas.height);
        const visibleContentElements = pdfStudyMode && activePdf
          ? getVisiblePdfElements(currentEls, activePdfPage, spreadInfo?.rightPage ?? null)
              .map(el => (spreadInfo && el.pdfPageRef?.page === spreadInfo.rightPage ? moveElement(el, spreadInfo.dx, spreadInfo.dy) : el))
          : currentEls;
        renderScene(contentCtx, visibleContentElements, contentOptions);
        contentCacheRef.current = { elements: currentEls, key: contentKey, texture: paperTexture, imageVersion: imageVersionRef.current };
      }
    }
    if (g?.draft) {
      const incremental = g.kind === 'draw' && !g.ruler && liveInkRef.current.draw(ctx, g.draft, contentOptions, g.parent);
      if (!incremental) {
        liveInkRef.current.reset(liveCanvas);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
        renderScene(ctx, [g.draft], { ...contentOptions, stickyParents: g.parent ? [g.parent] : undefined });
        if (g.kind === 'draw' && !g.ruler && predictedPointsRef.current.length) {
          drawPredictedStrokeTail(ctx, g.draft, predictedPointsRef.current, contentOptions, g.parent);
        }
      }
    } else liveInkRef.current.reset(liveCanvas);
    if (laserTrailRef.current.length) {
      const now = performance.now();
      laserTrailRef.current = laserTrailRef.current.filter(pt => now - pt.t < LASER_TTL_MS);
      if (laserTrailRef.current.length) {
        drawLaserTrail(ctx, laserTrailRef.current, now, v, dpr);
        requestDraw();
      }
    }
    ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY);
    ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 1.5 / v.zoom; ctx.setLineDash([6 / v.zoom, 4 / v.zoom]);
    const bounds = selectedIds.length ? selectionBounds(isSpreadView ? elementsRef.current.map(toVisualEl) : elementsRef.current, selectedIds) : null;
    if (bounds) ctx.strokeRect(bounds.left - 3 / v.zoom, bounds.top - 3 / v.zoom, Math.max(6 / v.zoom, bounds.right - bounds.left + 6 / v.zoom), Math.max(6 / v.zoom, bounds.bottom - bounds.top + 6 / v.zoom));
    if (g?.kind === 'box') ctx.strokeRect(Math.min(g.start.x, g.last.x), Math.min(g.start.y, g.last.y), Math.abs(g.last.x - g.start.x), Math.abs(g.last.y - g.start.y));
    if (g?.kind === 'lasso' && g.points?.length) { ctx.beginPath(); g.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.fillStyle = 'rgba(59,130,246,.12)'; ctx.fill(); ctx.stroke(); }
    ctx.setLineDash([]);
    if (toolRef.current === 'eraser' && eraserCursorRef.current && !isPdfReadingMode && !editingRef.current) {
      const ec = eraserCursorRef.current;
      const r = eraserSizeRef.current;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      ctx.arc(ec.x, ec.y, r, 0, Math.PI * 2);
      ctx.fillStyle = isDarkBg ? 'rgba(255, 255, 255, 0.08)' : 'rgba(28, 26, 34, 0.06)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isDarkBg ? 'rgba(242, 238, 231, 0.85)' : 'rgba(28, 26, 34, 0.72)';
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.restore();
    }
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const getNotebookTextSnapshot = () => {
    if (note.kind !== 'notebook' || !notebookRegions) return undefined;
    const texts = new Map<number, { content?: string; richContent?: string }>();
    for (const r of notebookRegions) {
      const latest = notebookLatestTextsRef?.current?.get(r.pageNumber);
      const pageRecord = notebookPagesMap?.get(r.pageNumber);
      const entry = latest ?? (pageRecord ? { content: pageRecord.content, richContent: pageRecord.notebookRichContent } : undefined);
      if (entry && (entry.content || entry.richContent)) texts.set(r.pageNumber, entry);
    }
    const resolvedFont = resolveNotebookFont(note);
    return {
      notebookPageTexts: texts.size ? texts : undefined,
      notebookTypography: {
        fontFamily: resolvedFont.family,
        fontSize: note.notebookFontSize || DEFAULT_NOTEBOOK_FONT_SIZE,
        fontScale: resolvedFont.scale,
        textColor: note.notebookTextColor,
      },
    };
  };
  const exportCanvas = async () => {
    try {
      const root = containerRef.current; if (!root) return;
      pageEditorRef.current?.flush();
      finishEditing();
      const snapshot = elementsRef.current, v = { ...viewportRef.current }, width = root.clientWidth, height = root.clientHeight, dpr = Math.min(2.5, window.devicePixelRatio || 1, Math.sqrt(4_500_000 / Math.max(1, width * height)));
      const style = getComputedStyle(root);
      const textColor = style.getPropertyValue('--text-primary').trim() || '#272320';
      const background = note.kind === 'notebook' ? style.getPropertyValue('--bg-main').trim() || style.backgroundColor : note.canvasBackgroundColor || style.getPropertyValue('--bg-main').trim() || style.backgroundColor;
      const gridColor = note.canvasRuleColor || style.getPropertyValue('--border-subtle').trim();
      const images = new Map<string, CanvasImageSource>();
      for (const [key, source] of imagesRef.current) {
        if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap && (source.width <= 0 || source.height <= 0)) continue;
        images.set(key, source);
      }
      await Promise.all(snapshot.filter(el => el.type === 'image' && el.imageData).map(async el => { const image = new Image(); image.src = el.imageData!; try { await image.decode(); images.set(el.imageData!, image); } catch { /* Render a missing-image placeholder. */ } }));
      const pdfPages = visiblePdfPages(note.localPdfs || [], v, width, height, bookMode && activePdf ? { id: activePdf, page: activePdfPage } : null);

      for (const page of pdfPages) {
        const pdf = note.localPdfs?.find(item => item.id === page.pdfAssetId);
        const existing = images.get(page.id);
        const hasOpenBitmap = !!existing && typeof (existing as ImageBitmap).width === 'number' && (existing as ImageBitmap).width > 0 && (existing as ImageBitmap).height > 0;
        if (pdf && page.pdfPageNumber && !hasOpenBitmap) await renderPdfPage(pdf, page.pdfPageNumber, Math.min(3.5, (window.devicePixelRatio || 1) * v.zoom));
      }
      const runtime = getPdfRuntime();
      for (const key of images.keys()) if (key.startsWith('pdf:') || key.startsWith('pdf-preview:')) images.delete(key);
      for (const [key, bitmap] of runtime.bitmaps) if (bitmap.width > 0 && bitmap.height > 0) images.set(key, bitmap);
      for (const [key, bitmap] of runtime.previews) if (bitmap.width > 0 && bitmap.height > 0) images.set(`pdf-preview:${key}`, bitmap);
      if (!aliveRef.current) return;
      const output = document.createElement('canvas'); output.width = Math.floor(width * dpr); output.height = Math.floor(height * dpr);
      const ctx = output.getContext('2d'); if (!ctx) return; ctx.fillStyle = background; ctx.fillRect(0, 0, output.width, output.height);
      const notebookPages = note.kind === 'notebook' ? (note.notebookVisiblePageCount === 1 ? [{ x: 0, y: 0, width: NOTEBOOK_PAGE_WIDTH, height: NOTEBOOK_PAGE_HEIGHT, paperColor: note.notebookPaperColor || '#FFFEFA', ruleColor: note.notebookRuleColor || '#D6D9E0', paper: note.notebookPaper || 'ruled' }] : [{ x: 0, y: 0, width: NOTEBOOK_PAGE_WIDTH, height: NOTEBOOK_PAGE_HEIGHT, paperColor: note.notebookPaperColor || '#FFFEFA', ruleColor: note.notebookRuleColor || '#D6D9E0', paper: note.notebookPaper || 'ruled' }, { x: NOTEBOOK_PAGE_WIDTH + NOTEBOOK_PAGE_GUTTER, y: 0, width: NOTEBOOK_PAGE_WIDTH, height: NOTEBOOK_PAGE_HEIGHT, paperColor: note.notebookPaperColor || '#FFFEFA', ruleColor: note.notebookRuleColor || '#D6D9E0', paper: note.notebookPaper || 'ruled' }]) : undefined;
      const nbText = getNotebookTextSnapshot();
      const options = { viewport: v, width, height, dpr, textColor, images, paperTexture, background, gridColor, gridOpacity: canvasGridOpacity, paper: note.kind === 'notebook' ? 'blank' as const : note.canvasPaper || 'dots', notebookRenderZoom: note.kind === 'notebook' ? v.zoom : undefined, notebookPages, notebookRegions, notebookCoverColor: note.kind === 'notebook' ? note.notebookCoverColor : undefined, notebookTotalPages: note.notebookPageCount || 2, notebookStart: note.notebookPageNumber, pdfPages, ...(nbText || {}) };
      renderScene(ctx, [], { ...options, layer: 'background' });
      const foreground = document.createElement('canvas'); foreground.width = output.width; foreground.height = output.height;
      const foregroundContext = foreground.getContext('2d'); if (!foregroundContext) return;
      for (const layer of ['pdf', 'content'] as const) {
        foregroundContext.setTransform(1, 0, 0, 1, 0, 0); foregroundContext.clearRect(0, 0, foreground.width, foreground.height);
        renderScene(foregroundContext, snapshot, { ...options, layer });
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(foreground, 0, 0);
      }
      foreground.width = 0; foreground.height = 0;
      output.toBlob(blob => { if (!blob || !aliveRef.current) return; const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = `${note.title || 'ivory-tuval'}.png`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }, 'image/png');
    } catch (error) { notifyError(error); }
  };

  useLayoutEffect(() => {
    if (!controllerRef) return;
    controllerRef.current = {
      prepareImages: async (elements, signal) => {
        const sources = [...new Set(elements.filter(el => el.type === 'image' && el.imageData).map(el => el.imageData!))];
        for (const data of sources) notebookImageOwnersRef.current.set(data, (notebookImageOwnersRef.current.get(data) || 0) + 1);
        let released = false;
        const release = () => {
          if (released) return;
          released = true;
          for (const data of sources) {
            const owners = (notebookImageOwnersRef.current.get(data) || 1) - 1;
            if (owners) notebookImageOwnersRef.current.set(data, owners); else notebookImageOwnersRef.current.delete(data);
          }
        };
        try {
          for (const data of sources) {
            signal.throwIfAborted();
            if (imagesRef.current.has(data)) continue;
            const image = new Image();
            await new Promise<void>((resolve, reject) => {
              const abort = () => { image.src = ''; reject(signal.reason); };
              signal.addEventListener('abort', abort, { once: true });
              image.src = data;
              image.decode().then(resolve, () => { image.src = ''; resolve(); }).finally(() => signal.removeEventListener('abort', abort));
            });
            signal.throwIfAborted();
            if (aliveRef.current && image.complete && image.naturalWidth) imagesRef.current.set(data, image);
          }
          imageVersionRef.current++; requestDraw();
          return { images: new Map(imagesRef.current), release };
        } catch (error) { release(); throw error; }
      },
      finish: () => {
        pageEditorRef.current?.flush();
        const g = gestureRef.current;
        if (g && ['draw', 'shape', 'drag', 'resize', 'erase'].includes(g.kind)) {
          const rect = containerRef.current!.getBoundingClientRect(), v = viewportRef.current;
          finishGesture(new PointerEvent('pointerup', { pointerId: g.pointerId, pointerType: g.pointerType, clientX: rect.left + g.last.x * v.zoom + v.panX, clientY: rect.top + g.last.y * v.zoom + v.panY }));
        } else cancelGesture();
        finishEditing();
      },
      goToPdfPage: (page, fit) => {
        const pdf = note.localPdfs?.find(item => item.id === activePdf) || note.localPdfs?.[0];
        if (!pdf) return;
        goToPdfPage(pdf.id, page, fit === 'page', fit);
      },
      fitPdfWidth: () => {
        fitPdfWidth();
      },
      fitPdfPage: () => {
        const pdf = note.localPdfs?.find(item => item.id === activePdf) || note.localPdfs?.[0];
        if (!pdf) return;
        goToPdfPage(pdf.id, activePdfViewRef.current.page || 1, true, 'page');
      },
      getViewport: () => ({ ...viewportRef.current }),
      snapshot: (region, width = 298) => {
        const canvas = document.createElement('canvas'); canvas.width = Math.min(PAGE_TURN_MAX_WIDTH, Math.max(1, Math.round(width))); canvas.height = Math.round(canvas.width * region.height / region.width);
        const ctx = canvas.getContext('2d'); if (!ctx) return null;
        const scale = canvas.width / region.width;
        const snapshotImages = new Map<string, CanvasImageSource>();
        const runtime = pdfRuntimeRef.current;
        for (const [key, source] of imagesRef.current) {
          if (runtime && (key.startsWith('pdf:') || key.startsWith('pdf-preview:'))) continue;
          if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap && (source.width <= 0 || source.height <= 0)) continue;
          snapshotImages.set(key, source);
        }
        if (runtime) {
          for (const [key, bitmap] of runtime.bitmaps) if (bitmap.width > 0 && bitmap.height > 0) snapshotImages.set(key, bitmap);
          for (const [key, bitmap] of runtime.previews) if (bitmap.width > 0 && bitmap.height > 0) snapshotImages.set(`pdf-preview:${key}`, bitmap);
        }
        try {
        const nbText = getNotebookTextSnapshot();
        renderScene(ctx, elementsRef.current, { width: canvas.width, height: canvas.height, dpr: 1,
          viewport: { zoom: scale, panX: -region.x * scale, panY: -region.y * scale }, textColor: '#272320', images: snapshotImages, paperTexture: paperTexture || getSharedPaperTexture(), notebookSurfaceOnly: true, notebookTotalPages: note.notebookPageCount || 2,
          notebookRegions: [region], notebookRenderZoom: viewportRef.current.zoom, notebookCoverColor: note.notebookCoverColor, notebookStart: region.pageNumber,
          notebookPageSide: note.notebookVisiblePageCount === 1 ? 'single' : region.x === 0 ? 'left' : 'right',
          notebookPages: [{ ...region, paperColor: note.notebookPaperColor || '#FFFEFA', ruleColor: note.notebookRuleColor || '#D6D9E0', paper: note.notebookPaper || 'ruled' }],
          ...(nbText || {}),
          pdfPages: visiblePdfPages(note.localPdfs || [], { zoom: scale, panX: -region.x * scale, panY: -region.y * scale }, canvas.width, canvas.height, null) });
        return canvas;
        } catch { canvas.width = canvas.height = 0; return null; }
      },
    };
    return () => { controllerRef.current = null; };
  });
  useLayoutEffect(() => { updateCallbacksRef.current = { onUpdateElements, onUpdateViewport, onUpdatePaper, onUpdateCanvasColors, onUpdateLocalPdfs }; actionsRef.current = { draw, cancel: cancelGesture, finishEditing, move: pointerMove, finish: finishGesture }; });
  useLayoutEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false; gestureRef.current = null; resetPinchPreview(); releasePointers(); clearPdfLongPress();
      pdfMoveCleanupRef.current?.();
      liveInkRef.current.reset(liveCanvasRef.current);
      pdfImportClientRef.current?.close(); pdfImportClientRef.current = null;
      pdfRuntimeRef.current?.dispose(); pdfRuntimeRef.current = null;
      if (pdfDimensionTimerRef.current) clearTimeout(pdfDimensionTimerRef.current);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current); frameRef.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    const initialPdfId = note.localPdfs?.[0]?.id || null;
    const initialPage = Math.max(1, controlledPdfPage || note.pdfLastPage || 1);
    setActivePdf(initialPdfId); setActivePdfPage(initialPage); setPdfBusy(false); setPdfMessage('');
    pdfInitialFitDoneRef.current = null;
    lastPdfFittedWidthRef.current = 0;
    laserTrailRef.current = [];
    predictedPointsRef.current = [];
    return () => {
      pdfImportClientRef.current?.close(); pdfImportClientRef.current = null;
      pdfRuntimeRef.current?.dispose(); pdfRuntimeRef.current = null;
      if (pdfDimensionTimerRef.current) clearTimeout(pdfDimensionTimerRef.current);
      for (const key of imagesRef.current.keys()) if (key.startsWith('pdf:') || key.startsWith('pdf-preview:')) imagesRef.current.delete(key);
      layerKeysRef.current = { background: '', pdf: '' };
    };
  }, [note.id]);
  useLayoutEffect(() => {
    if (note.canvasElements === emittedRef.current) return;
    const changedSession = sessionRef.current !== sessionId;
    if (notebookRegions && !changedSession) {
      const incoming = note.canvasElements || [], current = elementsRef.current;
      const byId = new Map(current.map(e => [e.id, e]));
      if (incoming.length === current.length && incoming.every(e => { const old = byId.get(e.id); return old && (e === old || equalElement(e, old)); })) { emittedRef.current = note.canvasElements; return; }
      for (const region of notebookRegions) {
        const a = current.filter(e => e.notebookPageNumber === region.pageNumber), b = incoming.filter(e => e.notebookPageNumber === region.pageNumber);
        if (a.length !== b.length || b.some(e => { const old = byId.get(e.id); return !old || !equalElement(e, old); })) notebookHistoryRef.current.invalidate(region.pageNumber);
      }
    }
    sessionRef.current = sessionId;
    actionsRef.current.cancel(); editingRef.current = null; setEditingId(null);
    const incoming = note.canvasElements || []; elementsRef.current = incoming; emittedRef.current = note.canvasElements; setElements(incoming);
    if (!notebookRegions) historyRef.current = { entries: [incoming], index: 0 };
    if (notebookRegions && !notebookRegions.some(r => r.pageNumber === notebookHistoryRef.current.active)) notebookHistoryRef.current.active = notebookRegions[0].pageNumber;
    publishHistory(); setSelectedIds([]);
    // A notebook frame-gate/session change must paint synchronously so the
    // live spread changes in the same browser frame as the turn overlay.
    if (notebookRegions && changedSession) drawRef.current(); else requestDraw();
  }, [note.canvasElements, sessionId, requestDraw]);
  useLayoutEffect(() => {
    if (note.canvasViewport === savedViewportRef.current) return;
    savedViewportRef.current = note.canvasViewport;
    if (!gestureRef.current) { viewportRef.current = validViewport(note.canvasViewport); setViewport(viewportRef.current); requestDraw(); }
  }, [note.canvasViewport, requestDraw]);
  useLayoutEffect(() => {
    if (note.kind !== 'notebook' || note.canvasViewport) return;
    const root = containerRef.current; if (!root) return;
    const fitNotebook = (force = false) => {
      const w = root.clientWidth;
      const h = root.clientHeight;
      if (w < 80 || h < 160) return;
      const visibleCount = note.notebookVisiblePageCount || 2;
      // Ignore height-only resizes (e.g. Android soft keyboard opening/closing) so user's zoom & page size stay intact.
      if (
        !force &&
        lastNotebookFittedWidthRef.current > 0 &&
        Math.abs(w - lastNotebookFittedWidthRef.current) <= 48 &&
        visibleCount === lastNotebookVisibleCountRef.current
      ) {
        return;
      }
      lastNotebookFittedWidthRef.current = w;
      lastNotebookVisibleCountRef.current = visibleCount;
      const next = validViewport(notebookFitViewport(w, h, visibleCount));
      viewportRef.current = next; savedViewportRef.current = next; setViewport(next); updateCallbacksRef.current.onUpdateViewport(next); requestDraw();
    };
    const handleResize = () => fitNotebook(false);
    const handleOrientation = () => fitNotebook(true);
    fitNotebook(true);
    const observer = new ResizeObserver(handleResize); observer.observe(root);
    window.addEventListener('resize', handleResize); window.addEventListener('orientationchange', handleOrientation);
    return () => { observer.disconnect(); window.removeEventListener('resize', handleResize); window.removeEventListener('orientationchange', handleOrientation); };
  }, [note.kind, note.notebookVisiblePageCount, note.canvasViewport, requestDraw]);
  const lastSavedPrefsRef = useRef<Record<string, string>>({});
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const preferences: Record<string, unknown> = { 'pen-width': penWidth, 'pen-widths': penWidthsByKind, 'highlighter-width': highlighterWidth, 'pen-kind': penKind, 'pen-pressure': penPressure, 'pressure-curve': pressureCurve, 'stylus-only': stylusOnlyDraw, 'stroke-smoothing': strokeSmoothing, 'finger-pan': fingerPanEnabled, 'shape-assist': shapeAssistEnabled, 'grid-opacity': canvasGridOpacity, 'eraser-mode': eraserMode, 'eraser-size': eraserSize };
      try {
        for (const [key, value] of Object.entries(preferences)) {
          const serialized = JSON.stringify(value);
          if (lastSavedPrefsRef.current[key] !== serialized) {
            lastSavedPrefsRef.current[key] = serialized;
            localStorage.setItem(`ivory-canvas-${key}`, serialized);
          }
        }
      } catch { /* Keep preferences in this session. */ }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [penWidth, penWidthsByKind, highlighterWidth, penKind, penPressure, pressureCurve, stylusOnlyDraw, strokeSmoothing, fingerPanEnabled, shapeAssistEnabled, canvasGridOpacity, eraserMode, eraserSize]);
  useEffect(() => {
    if (!pdfStudyMode) return;
    const pdf = note.localPdfs?.find(item => item.id === activePdf) || note.localPdfs?.[0];
    if (!pdf) return;
    if (activePdf !== pdf.id) {
      setActivePdf(pdf.id);
    }
    const targetPage = controlledPdfPage ? Math.max(1, Math.min(pdf.pageCount, controlledPdfPage)) : activePdfPage;
    const layoutChanged = prevPdfLayoutRef.current !== pdfPageLayout;
    if (layoutChanged) {
      prevPdfLayoutRef.current = pdfPageLayout;
      pdfRuntimeRef.current?.notifyInteraction();
    }
    const root = containerRef.current;
    const measuredWidth = root?.clientWidth || canvasWidth;
    const widthChangedOnResize = lastPdfFittedWidthRef.current > 0 && Math.abs(measuredWidth - lastPdfFittedWidthRef.current) > 48;
    if ((pdfInitialFitDoneRef.current !== pdf.id || layoutChanged || widthChangedOnResize) && measuredWidth > 80 && (root?.clientHeight || 0) > 80) {
      pdfInitialFitDoneRef.current = pdf.id;
      lastPdfFittedWidthRef.current = measuredWidth;
      const isDesktopFinePointer = measuredWidth >= 960 && (typeof window === 'undefined' || !window.matchMedia('(pointer: coarse)').matches);
      goToPdfPage(pdf.id, targetPage, false, isDesktopFinePointer ? 'page' : 'width', false);
    } else if (controlledPdfPage && targetPage !== activePdfPage) {
      goToPdfPage(pdf.id, targetPage, false, undefined, false);
    }
  }, [pdfStudyMode, pdfPageLayout, note.localPdfs, activePdf, activePdfPage, controlledPdfPage, canvasWidth, goToPdfPage]);
  useEffect(() => { try { localStorage.setItem('ivory-canvas-pen-color', JSON.stringify(selectedPenColor)); localStorage.setItem('ivory-canvas-sticky-color', JSON.stringify(selectedStickyColor)); } catch { /* Keep selected colors for this session. */ } }, [selectedPenColor, selectedStickyColor]);
  useEffect(() => {
    void loadSharedPaperTexture(() => { if (aliveRef.current) setPaperTexture(getSharedPaperTexture()); }).then(texture => { if (aliveRef.current && texture) setPaperTexture(texture); });
  }, []);
  useEffect(() => { requestDraw(); }, [elements, viewport, selectedIds, tool, selectedPenColor, penWidth, editingId, paperTexture, note.canvasPaper, note.canvasBackgroundColor, note.canvasRuleColor, canvasGridOpacity, note.notebookPaper, note.notebookPaperColor, note.notebookRuleColor, note.notebookCoverColor, note.notebookPageCount, note.notebookPageNumber, note.notebookVisiblePageCount, note.localPdfs, pdfPositionPreview, bookMode, activePdf, activePdfPage, pdfPageLayout, pdfStateTick, requestDraw]);
  useEffect(() => {
    onProvideHeaderControls?.(null);
    return () => onProvideHeaderControls?.(null);
  }, [onProvideHeaderControls]);
  useEffect(() => {
    const wanted = new Set(elements.filter(el => el.type === 'image' && el.imageData).map(el => el.imageData!));
    // PDF page bitmaps share this image map, but their lifetime is managed by
    // the bounded PDF runtime. A canvas ink edit must not evict
    // them: the PDF runtime still considers those pages loaded and won't render
    // them again, which otherwise makes the PDF appear to disappear.
    for (const data of imagesRef.current.keys()) if (!data.startsWith('pdf:') && !data.startsWith('pdf-preview:') && !wanted.has(data) && !notebookImageOwnersRef.current.has(data)) imagesRef.current.delete(data);
    for (const data of wanted) {
      if (imagesRef.current.has(data) || imageLoadsRef.current.has(data)) continue;
      imageLoadsRef.current.add(data); const image = new Image(); image.src = data;
      image.decode().then(() => { if (aliveRef.current && elementsRef.current.some(el => el.imageData === data)) { imagesRef.current.set(data, image); imageVersionRef.current++; requestDraw(); } }).catch(() => undefined).finally(() => imageLoadsRef.current.delete(data));
    }
  }, [elements, requestDraw]);
  useEffect(() => {
    const onVisibility = () => {
      pdfRuntimeRef.current?.setPaused(document.visibilityState === 'hidden');
      if (document.visibilityState !== 'hidden') setVisibilityTick(value => value + 1);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => {
    const root = containerRef.current;
    if (!root || document.visibilityState === 'hidden') return;

    const selected = note.localPdfs?.find(pdf => pdf.id === activePdf);
    const runtime = getPdfRuntime();
    if (selected) {
      const isCompact = typeof navigator !== 'undefined' && /Mobi|Android|iPad/i.test(navigator.userAgent);
      const isSpread = pdfStudyMode && pdfPageLayout === 'spread' && activePdfPage < selected.pageCount;
      const dpr = window.devicePixelRatio || 1;
      const pageIdx = getPageInkIndex(elementsRef.current);
      const activePageInkCount =
        (pageIdx.byPage.get(activePdfPage)?.length || 0) +
        (isSpread ? (pageIdx.byPage.get(activePdfPage + 1)?.length || 0) : 0);
      const plan = computePdfRenderPlan({
        quality: pdfQuality,
        pdfStudyMode,
        pdfMode,
        pageCount: selected.pageCount,
        spread: isSpread,
        isCompact,
        dpr,
        viewportZoom: viewport.zoom,
        pdfWorldScale: selected.scale || PDF_SCALE,
        activePageInkCount,
      });

      const tiles: { page: number; scale: number; crop: { rx: number; ry: number; rw: number; rh: number } }[] = [];
      if (plan.shouldRequestTile && root.clientWidth > 0 && root.clientHeight > 0) {
        const layouts = pdfPageLayouts(selected);
        const leftBox = layouts[activePdfPage - 1];
        if (leftBox) {
          const crop = computeVisiblePageCrop(leftBox, viewport, root.clientWidth, root.clientHeight, plan.tileOverscanRatio);
          if (crop) tiles.push({ page: activePdfPage, scale: plan.tileTargetScale, crop });
        }
        if (isSpread) {
          const rightBox = spreadRightVisualLayout(layouts, activePdfPage);
          if (rightBox) {
            const crop = computeVisiblePageCrop(rightBox, viewport, root.clientWidth, root.clientHeight, plan.tileOverscanRatio);
            if (crop) tiles.push({ page: activePdfPage + 1, scale: plan.tileTargetScale, crop });
          }
        }
      }

      runtime.setView(selected, activePdfPage, plan.activeBaseScale, isSpread, {
        neighborRadius: plan.neighborRadius,
        neighborScale: plan.neighborScale,
        fullCacheBytes: plan.fullCacheBytes,
        settleDelayMs: plan.settleDelayMs,
        inkCooldownMs: plan.inkCooldownMs,
        tiles,
      });
      return;
    }
    if (note.localPdfs?.length) {
      const firstPdf = note.localPdfs[0];
      setActivePdf(firstPdf.id);
      setActivePdfPage(Math.max(1, Math.min(firstPdf.pageCount, controlledPdfPage || note.pdfLastPage || 1)));
    }
  }, [viewport, note.localPdfs, note.pdfLastPage, controlledPdfPage, pdfStudyMode, pdfMode, pdfQuality, pdfPageLayout, canvasWidth, visibilityTick, activePdf, activePdfPage, bookMode, requestDraw, getPdfRuntime]);
  useEffect(() => {
    const root = containerRef.current; if (!root) return;
    let size = { width: root.clientWidth, height: root.clientHeight };
    let orientationTimer: ReturnType<typeof setTimeout> | null = null;
    setCanvasWidth(size.width);
    syncContainerMetrics();
    const resize = () => {
      syncContainerMetrics();
      const next = { width: root.clientWidth, height: root.clientHeight };
      // ResizeObserver sends an initial notification even without a size change.
      // That notification must not cancel a gesture already started by the user.
      if (next.width !== size.width || next.height !== size.height) {
        actionsRef.current.cancel();
        layerKeysRef.current = { background: '', pdf: '' };
        contentCacheRef.current = null;
      }
      size = next; setCanvasWidth(next.width); actionsRef.current.draw();
    };
    let scrollSyncRaf: number | null = null;
    let wheelSyncTimer: ReturnType<typeof setTimeout> | null = null;
    const flushWheelSync = () => {
      if (wheelSyncTimer !== null) {
        clearTimeout(wheelSyncTimer);
        wheelSyncTimer = null;
        if (!aliveRef.current) return;
        const next = viewportRef.current;
        setViewport({ ...next });
        savedViewportRef.current = next;
        updateCallbacksRef.current.onUpdateViewport(next);
      }
    };
    const onScrollSync = (e: Event) => {
      if (!(e.target instanceof Node && e.target.contains(root))) return;
      if (scrollSyncRaf !== null) return;
      scrollSyncRaf = requestAnimationFrame(() => {
        scrollSyncRaf = null;
        syncContainerRect();
      });
    };
    const themeObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => { syncContainerMetrics(); layerKeysRef.current = { background: '', pdf: '' }; contentCacheRef.current = null; requestDraw(); })
      : null;
    themeObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode'] });
    const orientation = () => {
      actionsRef.current.cancel();
      layerKeysRef.current = { background: '', pdf: '' };
      contentCacheRef.current = null;
      resize();
      requestAnimationFrame(resize);
      if (orientationTimer) clearTimeout(orientationTimer);
      orientationTimer = setTimeout(resize, 140);
    };
    const observer = new ResizeObserver(resize); observer.observe(root);
    window.addEventListener('resize', resize); window.addEventListener('orientationchange', orientation); window.addEventListener('scroll', onScrollSync, true);
    const blur = () => { flushWheelSync(); actionsRef.current.cancel(); actionsRef.current.finishEditing(); };
    const hidden = () => { if (document.hidden) blur(); };
    window.addEventListener('blur', blur); window.addEventListener('pagehide', blur); window.addEventListener('ivory:before-sync-pull', blur); document.addEventListener('visibilitychange', hidden);
    const outsideMove = (e: PointerEvent) => { if (!root.contains(e.target as Node)) actionsRef.current.move(e); };
    const outsideUp = (e: PointerEvent) => { if (!root.contains(e.target as Node)) actionsRef.current.finish(e); };
    const outsideCancel = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!root.contains(e.target as Node)) {
        if (g && (g.pointerId === e.pointerId || (g.kind === 'pinch' && touchesRef.current.has(e.pointerId)))) {
          actionsRef.current.cancel();
        } else if (e.pointerType === 'touch') {
          touchesRef.current.delete(e.pointerId);
          if (touchesRef.current.size === 0 && pageTextLayerRef.current) delete pageTextLayerRef.current.dataset.pinchActive;
        }
      }
    };
    const clearStaleTouch = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const id = e.pointerId;
      if (!gestureRef.current) {
        if (touchesRef.current.delete(id) && touchesRef.current.size === 0 && pageTextLayerRef.current) {
          delete pageTextLayerRef.current.dataset.pinchActive;
        }
        return;
      }
      queueMicrotask(() => {
        if (capturedRef.current.has(id)) return;
        if (touchesRef.current.delete(id) && touchesRef.current.size === 0 && pageTextLayerRef.current) {
          delete pageTextLayerRef.current.dataset.pinchActive;
        }
      });
    };
    window.addEventListener('pointerup', clearStaleTouch, true);
    window.addEventListener('pointercancel', clearStaleTouch, true);
    window.addEventListener('pointermove', outsideMove); window.addEventListener('pointerup', outsideUp); window.addEventListener('pointercancel', outsideCancel);
    const wheel = (e: WheelEvent) => {
      const targetEl = e.target as HTMLElement;
      if (targetEl.closest('[data-canvas-ui]') || (editable(targetEl) && !targetEl.closest('[data-notebook-page-editor]'))) return;
      e.preventDefault();
      if (viewportLockedRef.current) return;
      pdfRuntimeRef.current?.notifyInteraction();
      actionsRef.current.cancel();
      const v = viewportRef.current, r = root.getBoundingClientRect(), unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? root.clientHeight : 1;
      const isHorizontalOnly = !e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.15;
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        viewportRef.current = { ...v, panX: v.panX - (e.deltaY || e.deltaX) * unit, panY: v.panY };
      } else if (isHorizontalOnly) {
        viewportRef.current = { ...v, panX: v.panX - e.deltaX * unit };
      } else {
        const x = e.clientX - r.left, y = e.clientY - r.top, z = Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, v.zoom * Math.exp(-e.deltaY * unit * 0.002)));
        viewportRef.current = { zoom: z, panX: x - (x - v.panX) / v.zoom * z, panY: y - (y - v.panY) / v.zoom * z };
      }
      requestDraw();
      if (wheelSyncTimer !== null) clearTimeout(wheelSyncTimer);
      wheelSyncTimer = setTimeout(() => {
        wheelSyncTimer = null;
        if (!aliveRef.current) return;
        const next = viewportRef.current;
        setViewport({ ...next });
        savedViewportRef.current = next;
        updateCallbacksRef.current.onUpdateViewport(next);
      }, 140);
    };
    root.addEventListener('wheel', wheel, { passive: false });
    return () => { if (orientationTimer) clearTimeout(orientationTimer); if (scrollSyncRaf !== null) cancelAnimationFrame(scrollSyncRaf); if (wheelSyncTimer !== null) { clearTimeout(wheelSyncTimer); wheelSyncTimer = null; } observer.disconnect(); themeObserver?.disconnect(); window.removeEventListener('resize', resize); window.removeEventListener('orientationchange', orientation); window.removeEventListener('scroll', onScrollSync, true); window.removeEventListener('blur', blur); window.removeEventListener('pagehide', blur); window.removeEventListener('ivory:before-sync-pull', blur); document.removeEventListener('visibilitychange', hidden); root.removeEventListener('wheel', wheel); window.removeEventListener('pointerup', clearStaleTouch, true); window.removeEventListener('pointercancel', clearStaleTouch, true); window.removeEventListener('pointermove', outsideMove); window.removeEventListener('pointerup', outsideUp); window.removeEventListener('pointercancel', outsideCancel); };
  }, [requestDraw, syncContainerMetrics, syncContainerRect]);
  useEffect(() => { publishHistory(); }, [tool]);
  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts?.addEventListener) return;
    const onDone = () => { contentCacheRef.current = null; requestDraw(); };
    fonts.addEventListener('loadingdone', onDone);
    return () => fonts.removeEventListener('loadingdone', onDone);
  }, [requestDraw]);
  useEffect(() => {
    if (!editingId) return;
    const field = editingFieldRef.current; field?.focus({ preventScroll: true });
    const vv = window.visualViewport; if (!vv) return;
    const visible = () => {
      if (!field) return;
      if (vv.height >= window.innerHeight * 0.85) { if (keyboardRestoreRef.current) { viewportRef.current = keyboardRestoreRef.current; keyboardRestoreRef.current = null; setViewport(viewportRef.current); requestDraw(); } return; }
      keyboardRestoreRef.current ||= { ...viewportRef.current };
      const r = field.getBoundingClientRect(), bottom = vv.offsetTop + vv.height - 16, top = vv.offsetTop + 12;
      const dy = r.bottom > bottom ? bottom - r.bottom : r.top < top ? top - r.top : 0;
      if (dy) { viewportRef.current = { ...viewportRef.current, panY: viewportRef.current.panY + dy }; setViewport(viewportRef.current); requestDraw(); }
    };
    vv.addEventListener('resize', visible); vv.addEventListener('scroll', visible); visible();
    return () => { vv.removeEventListener('resize', visible); vv.removeEventListener('scroll', visible); };
  }, [editingId, requestDraw]);
  const fastToolbarActionsRef = useRef({ handleUndo, chooseColor });
  fastToolbarActionsRef.current = { handleUndo, chooseColor };
  const onUpdateNotebookTextColorRef = useRef(onUpdateNotebookTextColor);
  onUpdateNotebookTextColorRef.current = onUpdateNotebookTextColor;
  const publishHistoryRef = useRef(publishHistory);
  publishHistoryRef.current = publishHistory;
  const handleNbActivePageChange = useCallback(() => { publishHistoryRef.current(); }, []);
  const handleNbHistoryChange = useCallback(() => { publishHistoryRef.current(); }, []);
  const handleNbInkColor = useCallback((color: string) => { onUpdateNotebookTextColorRef.current?.(color); }, []);
  const handleNbExitWriteMode = useCallback(() => { containerRef.current?.focus({ preventScroll: true }); }, []);
  const handleFastSelectTool = useCallback((nextTool: CanvasTool) => {
    selectToolWithToggle(nextTool);
    setShowColorPicker(false);
  }, [selectToolWithToggle]);
  const handleFastChooseColor = useCallback((color: string, remember = true) => {
    fastToolbarActionsRef.current.chooseColor(color, toolRef.current === 'sticky', remember);
  }, []);
  const handleFastChangeWidth = useCallback((width: number) => {
    if (toolRef.current === 'highlighter') setHighlighterWidth(width);
    else handleChangePenWidth(width);
  }, [handleChangePenWidth]);
  const handleFastUndo = useCallback(() => {
    fastToolbarActionsRef.current.handleUndo();
  }, []);
  const handleFastOpenFullColorPicker = useCallback(() => {
    setShowColorPicker(open => !open);
    setOpenDockMenu(null);
  }, []);
  useLayoutEffect(() => {
    if (!showColorPicker) return;
    const position = () => {
      const root = containerRef.current?.getBoundingClientRect(), trigger = stickyPaletteId ? stickyPaletteButtonRef.current : colorPickerButtonRef.current, button = trigger?.getBoundingClientRect();
      const anchor = button?.width ? button : root;
      const vv = window.visualViewport, width = vv?.width || window.innerWidth, height = vv?.height || window.innerHeight, offsetX = vv?.offsetLeft || 0, offsetY = vv?.offsetTop || 0;
      const panel = document.getElementById('canvas-color-picker-panel');
      const panelWidth = panel?.offsetWidth || Math.min(288, width - 24), panelHeight = panel?.offsetHeight || Math.min(400, height - 24);
      const preferredTop = button?.height ? (button.bottom + panelHeight + 20 <= offsetY + height ? button.bottom + 8 : button.top - panelHeight - 8) : (root?.top || 0) + 56;
      setColorPickerPosition({ left: offsetX + Math.max(12, Math.min((anchor?.right || width) - panelWidth - offsetX, width - panelWidth - 12)), top: offsetY + Math.max(12, Math.min(preferredTop - offsetY, height - panelHeight - 12)) });
    };
    const outside = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('#canvas-color-picker-panel') && !colorPickerButtonRef.current?.contains(e.target as Node) && !stickyPaletteButtonRef.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-canvas-color-trigger]')) { setShowColorPicker(false); setStickyPaletteId(null); setEditingPresetSlotIndex(null); } };
    const panel = document.getElementById('canvas-color-picker-panel');
    const observer = new ResizeObserver(position);
    if (panel) observer.observe(panel);
    position(); window.addEventListener('resize', position); window.visualViewport?.addEventListener('resize', position); window.visualViewport?.addEventListener('scroll', position); window.addEventListener('pointerdown', outside);
    return () => { observer.disconnect(); window.removeEventListener('resize', position); window.visualViewport?.removeEventListener('resize', position); window.visualViewport?.removeEventListener('scroll', position); window.removeEventListener('pointerdown', outside); };
  }, [showColorPicker, stickyPaletteId, canvasWidth]);
  useEffect(() => {
    if (stickyPaletteId && selectedSticky?.id !== stickyPaletteId) { setStickyPaletteId(null); setShowColorPicker(false); }
  }, [selectedSticky?.id, stickyPaletteId]);

  const editor = editingId ? visualElements.find(el => el.id === editingId) : null;
  const activePdfKey = activePdf ? pdfKey(activePdf, activePdfPage) : null;
  activePdfKeyRef.current = activePdfKey;
  const activePdfStatus = activePdfKey ? (pdfRuntimeRef.current?.bitmaps.has(activePdfKey) ? 'ready' : pdfRuntimeRef.current?.previews.has(activePdfKey) ? 'refining' : pdfRuntimeRef.current?.states.get(activePdfKey) || 'opening') : null;
  lastActivePdfStatusRef.current = activePdfStatus;
  const activePdfStatusText = activePdfStatus === 'missing' ? 'PDF bu cihazda bulunamadı. Dosyayı yeniden içe aktarın.' : activePdfStatus === 'error' ? pdfRuntimeRef.current?.errors.get(activePdfKey!) || 'PDF sayfası çizilemedi.' : activePdfStatus === 'opening' ? 'PDF açılıyor…' : activePdfStatus === 'refining' ? 'Sayfa netleştiriliyor…' : 'Sayfa hazırlanıyor…';
  const editorLayout = editor ? textLayout(editor, note.kind === 'notebook' ? resolveNotebookFont(note).family : 'sans-serif') : null;
  const arrangingPdf = pdfArrange ? note.localPdfs?.find(pdf => pdf.id === pdfArrange.pdfId) : null;
  const arrangingPage = arrangingPdf && pdfArrange ? pageDescriptor(pdfPositionPreview?.pdfId === arrangingPdf.id ? { ...arrangingPdf, x: pdfPositionPreview.x, y: pdfPositionPreview.y } : arrangingPdf, pdfArrange.page) : null;
  const arrangingRect = arrangingPage ? { left: arrangingPage.x * zoom + pan.x, top: arrangingPage.y * zoom + pan.y, width: (arrangingPage.width || 0) * zoom, height: (arrangingPage.height || 0) * zoom } : null;
  const selectionForCopy = () => {
    const ids = new Set(selectedIds);
    let changed = true;
    while (changed) { changed = false; for (const el of elementsRef.current) if (el.parentId && ids.has(el.parentId) && !ids.has(el.id)) { ids.add(el.id); changed = true; } }
    return elementsRef.current.filter(el => ids.has(el.id));
  };
  const pasteCanvasElements = (source: CanvasElement[], centered = false) => {
    if (!source.length) return;
    cancelGesture(); finishEditing();
    const ids = new Map(source.map(el => [el.id, newCanvasId(el.type)]));
    const bounds = selectionBounds(source, source.map(el => el.id)), root = containerRef.current;
    const center = root ? screenToCanvas(root.getBoundingClientRect().left + root.clientWidth / 2, root.getBoundingClientRect().top + root.clientHeight / 2) : null;
    const dx = centered && bounds && center ? center.x - (bounds.left + bounds.right) / 2 : 24;
    const dy = centered && bounds && center ? center.y - (bounds.top + bounds.bottom) / 2 : 24;
    const clones = source.map(el => { const clone = moveElement(structuredClone(el), dx, dy); return { ...clone, id: ids.get(el.id)!, parentId: el.parentId ? ids.get(el.parentId) : undefined }; });
    updateAndSaveElements([...elementsRef.current, ...clones]);
    setTool('select'); setSelectedIds(clones.filter(el => !el.parentId).map(el => el.id));
  };
  const duplicateSelection = () => pasteCanvasElements(selectionForCopy());
  const deleteSelection = () => {
    const ids = new Set(selectionForCopy().map(el => el.id));
    updateAndSaveElements(elementsRef.current.filter(el => !ids.has(el.id)));
    setSelectedIds([]);
  };
  const windowKeyHandlerRef = useRef<{ onKeyDown: (event: KeyboardEvent) => void; onKeyUp: (event: KeyboardEvent) => void }>({
    onKeyDown: () => {},
    onKeyUp: () => {},
  });
  windowKeyHandlerRef.current = {
    onKeyDown: event => {
      if (interactionDisabled) return;
      if (editable(event.target)) return;
      if (event.key === 'Escape') {
        cancelGesture();
        finishEditing();
        setShowColorPicker(false);
        setStickyPaletteId(null);
        setEditingPresetSlotIndex(null);
        setShowPenSettings(false);
        setShowCanvasAppearance(false);
        setOpenDockMenu(null);
        return;
      }
      if (event.code === 'Space') {
        const target = event.target as HTMLElement | null;
        if (target?.closest('button, a, select, [data-canvas-ui]')) return;
        event.preventDefault();
        spaceRef.current = true;
        setSpaceHeld(true);
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        const lower = event.key.toLowerCase();
        if (lower === 'd' && selectedIds.length) { event.preventDefault(); duplicateSelection(); return; }
        if (lower === 'z') { event.preventDefault(); if (event.shiftKey) handleRedo(); else handleUndo(); return; }
        if (lower === 'y') { event.preventDefault(); handleRedo(); return; }
        if (event.key === '=' || event.key === '+') { event.preventDefault(); zoomAroundCenter(Math.min(CANVAS_MAX_ZOOM, viewportRef.current.zoom * 1.2)); return; }
        if (event.key === '-' || event.key === '_') { event.preventDefault(); zoomAroundCenter(Math.max(CANVAS_MIN_ZOOM, viewportRef.current.zoom * 0.83)); return; }
        if (event.key === '0') { event.preventDefault(); zoomAroundCenter(1); return; }
        if (event.key === '1') { event.preventDefault(); fitToView(); return; }
        return;
      }
      if (event.altKey) return;
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedIds.length) { event.preventDefault(); deleteSelection(); return; }
      const lowerKey = event.key.toLowerCase();
      if (lowerKey === 'w' && note.kind === 'notebook') { event.preventDefault(); cancelGesture(); selectToolWithToggle('write'); return; }
      const next = (Object.entries(toolShortcuts) as [CanvasTool, string][]).find(([, key]) => key === lowerKey)?.[0];
      if (next) {
        event.preventDefault();
        cancelGesture();
        if (next === 'sticky' || next === 'text') addTextAtCenter(next === 'sticky');
        else selectToolWithToggle(next);
      }
    },
    onKeyUp: event => {
      if (event.code === 'Space') { spaceRef.current = false; setSpaceHeld(false); }
    },
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => windowKeyHandlerRef.current.onKeyDown(event);
    const onKeyUp = (event: KeyboardEvent) => windowKeyHandlerRef.current.onKeyUp(event);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);
  const pickColorAt = (event: React.PointerEvent<HTMLDivElement>, remember = false) => {
    const rect = event.currentTarget.getBoundingClientRect(), hsv = hexToHsv(pickerColor);
    const saturation = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const value = 1 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    choosePickerColor(hsvToHex(hsv.hue, saturation, value), remember);
  };
    const resolvedPdfFilter = pdfReadingFilter === 'sepia'
      ? 'sepia(0.34) brightness(0.95) contrast(0.96)'
      : pdfReadingFilter === 'dark'
        ? 'invert(0.88) hue-rotate(180deg) contrast(0.92) brightness(0.96)'
        : 'none';
    return <div ref={containerRef} role="application" aria-label={`${note.title || 'Not'} tuval çalışma alanı`} tabIndex={0}
    className="canvas-workspace relative w-full h-full overflow-hidden select-none touch-none"
    style={{ backgroundColor: 'var(--bg-main)', cursor: spaceHeld ? 'grab' : undefined }}
    onPointerDown={pointerDown} onPointerMove={event => pointerMove(event.nativeEvent)} onPointerUp={event => finishGesture(event.nativeEvent)}
    onPointerLeave={() => {
      if (eraserCursorRef.current) {
        eraserCursorRef.current = null;
        requestDraw();
      }
    }}
     onPointerCancel={event => {
      const hadTouch = touchesRef.current.has(event.pointerId);
      touchesRef.current.delete(event.pointerId);
      capturedRef.current.delete(event.pointerId);
      if (pdfLongPressRef.current?.pointerId === event.pointerId) clearPdfLongPress();
      const g = gestureRef.current;
      if (g && (g.pointerId === event.pointerId || (g.kind === 'pinch' && hadTouch))) cancelGesture();
    }} onLostPointerCapture={event => {
      const hadCapture = capturedRef.current.has(event.pointerId);
      const g = gestureRef.current;
      capturedRef.current.delete(event.pointerId);
      if (g?.kind !== 'pinch') touchesRef.current.delete(event.pointerId);
      if (g && g.kind !== 'pinch' && hadCapture) cancelGesture();
    }}
    onDoubleClick={event => { if (interactionDisabled) return; if ((event.target as HTMLElement).closest('[data-canvas-ui]')) return; const p = screenToCanvas(event.clientX, event.clientY); const hit = [...elementsRef.current].reverse().find(el => hitTestElement(toVisualEl(el), p, 2)); if (hit) startEditing(hit); }}
    onCopy={event => { if (interactionDisabled || editable(event.target)) return; const source = selectionForCopy(); if (!source.length) return; event.preventDefault(); const data = JSON.stringify({ kind: 'ivory-canvas-elements', version: 1, elements: source }); event.clipboardData.setData('application/x-ivory-canvas', data); event.clipboardData.setData('text/plain', data); }}
    onPaste={event => { if (interactionDisabled) { event.preventDefault(); return; } if (editable(event.target)) return; const data = event.clipboardData.getData('application/x-ivory-canvas') || event.clipboardData.getData('text/plain'); if (data && data.length <= 2000000) { try { const parsed = JSON.parse(data); if (parsed.kind === 'ivory-canvas-elements' && parsed.version === 1 && Array.isArray(parsed.elements) && parsed.elements.length <= 1000 && parsed.elements.every((el: CanvasElement) => el && typeof el.id === 'string' && ['drawing','shape','text','sticky','image','sticker'].includes(el.type) && Number.isFinite(el.x) && Number.isFinite(el.y) && (!el.points || el.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))))) { event.preventDefault(); pasteCanvasElements(parsed.elements, true); return; } } catch { /* Other clipboard text is not a canvas scene. */ } } const files = Array.from(event.clipboardData.items).map(item => item.getAsFile()).filter((file): file is File => !!file && file.type.startsWith('image/')); if (files.length) { event.preventDefault(); void insertImageFiles(files); } }}
    onDragOver={event => { if (Array.from(event.dataTransfer.items).some(item => item.type.startsWith('image/'))) event.preventDefault(); }}
    onDrop={event => { if (interactionDisabled) { event.preventDefault(); return; } const files = Array.from(event.dataTransfer.files).filter(file => file.type.startsWith('image/')); if (files.length) { event.preventDefault(); void insertImageFiles(files, event.clientX, event.clientY); } }}>
    <input data-canvas-ui ref={imageInputRef} type="file" accept="image/*" multiple className="hidden" aria-label="Tuvale görsel seç" onChange={event => { if (event.currentTarget.files) void insertImageFiles(event.currentTarget.files, undefined, undefined, true); event.currentTarget.value = ''; }} />
    <input data-canvas-ui ref={pdfInputRef} type="file" accept="application/pdf,.pdf" className="hidden" aria-label="Tuvale PDF seç" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void insertPdfFile(file); event.currentTarget.value = ''; }} />
    {pdfMessage && <div data-canvas-ui data-pdf-message role="status" className="absolute left-3 top-3 z-40 max-w-[calc(100%-1.5rem)] rounded-xl border px-3 py-2 text-xs shadow-sm" style={{ background: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }}>{pdfMessage}</div>}
    <canvas ref={backgroundCanvasRef} aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none z-0" />
    <canvas
      ref={pdfCanvasRef}
      data-pdf-layer
      data-reading-filter={pdfReadingFilter || 'none'}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none z-10"
      style={resolvedPdfFilter !== 'none' ? { filter: resolvedPdfFilter, transition: 'filter 180ms ease' } : undefined}
    />
    {note.kind === 'notebook' && notebookRegions && (
      <NotebookPageEditor
        ref={pageEditorRef}
        layerRef={pageTextLayerRef}
        notebook={note}
        regions={notebookRegions}
        pages={notebookPagesMap || EMPTY_PAGE_MAP}
        drawnPages={notebookDrawnPages}
        zoom={zoom}
        interactive={tool === 'write' && !interactionDisabled}
        sessionId={sessionId || ''}
        fontVersion={notebookFontVersion || 0}
        pendingFocusPage={notebookPendingFocus}
        onClearPendingFocus={onClearNotebookPendingFocus}
        onPageTextChange={onNotebookPageTextChange || NOOP}
        onOverflowToNextPage={onNotebookOverflowToNextPage || NOOP}
        onNavigatePage={onNotebookNavigatePage || NOOP}
        onActiveFormatChange={setActiveTextFormat}
        onActivePageChange={handleNbActivePageChange}
        onHistoryChange={handleNbHistoryChange}
        onUpdateNotebookInkColor={handleNbInkColor}
        onExitWriteMode={handleNbExitWriteMode}
      />
    )}
    <canvas ref={canvasRef} aria-label="Tuval çizim yüzeyi" className={`absolute inset-0 w-full h-full z-20 ${note.kind === 'notebook' && tool === 'write' ? 'pointer-events-none' : ''} ${tool === 'select' ? 'cursor-default' : tool === 'eraser' ? 'cursor-eraser' : 'cursor-crosshair'}`} />
    <canvas ref={liveCanvasRef} data-live-ink aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none z-20" />
    {note.kind === 'notebook' && note.notebookVisiblePageCount === 1 && <NotebookBinding color={note.notebookCoverColor || '#315C50'} paperColor={note.notebookPaperColor || '#FFFEFA'} rearRef={setBindingRear} frontRef={setBindingFront} />}
    {notebookOverlay}
    {activePdfStatus && activePdfStatus !== 'ready' && <div data-canvas-ui data-pdf-status={activePdfStatus} role="status" className="absolute top-16 left-1/2 -translate-x-1/2 z-30 rounded-lg px-3 py-2 text-sm bg-[var(--bg-card)] shadow-sm">{activePdfStatusText}</div>}
    {pdfArrange && arrangingPdf && arrangingRect && <div data-canvas-ui className="absolute inset-0 z-[60]" role="dialog" aria-label="PDF konumunu ve boyutunu ayarla">
      <button aria-label="PDF düzenleme katmanını kapat" className="absolute inset-0 w-full h-full" onClick={() => { setPdfArrange(null); setPdfPositionPreview(null); }} />
      <div aria-hidden="true" className="absolute border-2 pointer-events-none" style={{ left: arrangingRect.left, top: arrangingRect.top, width: arrangingRect.width, height: arrangingRect.height, borderColor: 'var(--accent-primary)', boxShadow: '0 0 0 9999px rgba(0,0,0,.45)' }} />
      <div className="absolute flex items-center gap-1 border p-1.5 bg-[var(--bg-card)]" style={{ left: Math.max(8, Math.min(arrangingRect.left, canvasWidth - 240)), top: Math.max(68, Math.min(arrangingRect.top - 54, (containerRef.current?.clientHeight || 720) - 54)), borderColor: 'var(--border-strong)', borderTop: '2px solid var(--accent-primary)', boxShadow: 'var(--shadow-elevated)' }}>
        <button aria-label="PDF taşı" title="PDF’yi taşı" className="canvas-pdf-drag rounded-lg p-2 touch-none cursor-grab" onPointerDown={event => startPdfMove(event, arrangingPdf)}><GripVertical className="w-4 h-4" /></button>
        <span className="px-1 text-xs font-medium">PDF’yi düzenle</span>
        <button aria-label="PDF’yi küçült" title="Küçült" className="rounded-lg p-2" onClick={() => resizePdf(arrangingPdf.id, 0.9)}><ZoomOut className="w-4 h-4" /></button>
        <button aria-label="PDF’yi büyüt" title="Büyüt" className="rounded-lg p-2" onClick={() => resizePdf(arrangingPdf.id, 1.1)}><ZoomIn className="w-4 h-4" /></button>
        <button aria-label="PDF düzenlemesini bitir" className="rounded-lg p-2" onClick={() => { setPdfArrange(null); setPdfPositionPreview(null); }}><X className="w-4 h-4" /></button>
      </div>
    </div>}
    {editor && editorLayout && <div data-canvas-ui className="canvas-text-editor absolute z-20 pointer-events-auto" style={{ left: (editor.x + editorLayout.width / 2) * zoom + pan.x, top: (editor.y + editorLayout.height / 2) * zoom + pan.y, width: editorLayout.width, height: editorLayout.height, transform: `translate(-50%, -50%) scale(${zoom}) rotate(${editor.rotation || 0}deg)`, transformOrigin: 'center center', background: editor.type === 'sticky' ? editor.color || '#FEF08A' : 'var(--bg-main)', color: editor.type === 'sticky' ? stickyTextColor(editor.color || '#FEF08A') : editor.color || 'var(--text-primary)', borderRadius: editor.type === 'sticky' ? 10 : undefined, border: editor.type === 'sticky' ? '1px solid rgba(0,0,0,.12)' : undefined, boxShadow: editor.type === 'sticky' ? '0 12px 30px rgba(0,0,0,.2)' : undefined }}>
      {editor.type === 'sticky' && <span className="absolute rounded-full px-2 py-0.5 text-[9px] font-bold tracking-widest" style={{ top: 8, left: 10, color: stickyTextColor(editor.color || '#FEF08A'), background: 'rgba(0,0,0,.08)' }}>NOT</span>}
      <textarea ref={editingFieldRef} aria-label={editor.type === 'sticky' ? 'Yapışkan Not Metni' : 'Serbest Tuval Metni'} value={editor.content || ''}
        style={{ position: 'absolute', left: editorLayout.padding, top: editorLayout.textTop, width: editorLayout.width - editorLayout.padding * 2, height: editorLayout.height - editorLayout.textTop - editorLayout.padding, fontFamily: editor.fontFamily || (note.kind === 'notebook' ? resolveNotebookFont(note).family : 'sans-serif'), fontSize: editorLayout.size, lineHeight: `${editorLayout.lineHeight}px`, fontWeight: 500, color: 'inherit', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-all' }}
        className="bg-transparent resize-none outline-none p-0 border-0" onChange={event => updateAndSaveElements(elementsRef.current.map(el => el.id === editor.id ? { ...el, content: event.target.value } : el), false)} onBlur={finishEditing} />
    </div>}
    {selectedBounds && !selectedSticky && tool === 'select' && !editingId && <button data-canvas-resize className="canvas-resize-handle absolute z-20 border-2 border-[var(--border-strong)] bg-[var(--accent-primary)] touch-none" style={{ left: selectedBounds.right * zoom + pan.x - 22, top: selectedBounds.bottom * zoom + pan.y - 22, width: 44, height: 44 }} aria-label="Seçimi yeniden boyutlandır" title="Seçimi yeniden boyutlandır" />}
    {selectedBounds && !selectedSticky && tool === 'select' && !editingId && <button data-canvas-move className="absolute z-20 rounded-lg border shadow-sm touch-none" style={{ left: selectedBounds.right * zoom + pan.x - 22, top: selectedBounds.top * zoom + pan.y - 48, width: 44, height: 44, background: 'var(--bg-card)' }} aria-label="Seçimi taşı" title="Seçimi taşı"><MousePointer2 className="w-4 h-4 mx-auto" /></button>}
    {selectedIds.length === 1 && !selectedSticky && !editingId && elements.some(el => selectedIds.includes(el.id) && el.type === 'text') && <button data-canvas-ui className="canvas-edit-button absolute z-30 rounded-lg px-3 py-2 border shadow-sm" style={{ left: Math.max(4, Math.min((selectedBounds?.left || 0) * zoom + pan.x, canvasWidth - 110)), top: Math.max(60, (selectedBounds?.top || 0) * zoom + pan.y - 48), background: 'var(--bg-card)', minHeight: 44 }} onClick={() => { const el = elementsRef.current.find(el => el.id === selectedIds[0]); if (el) startEditing(el); }}>Metni düzenle</button>}
    <div data-canvas-ui className="canvas-controls absolute inset-0 pointer-events-none z-30">
      {selectedSticky && !editingId && <div className="canvas-sticky-controls" role="toolbar" aria-label="Not kağıdı kontrolleri" style={{ left: stickyUiLeft, top: stickyUiTop }}>
        <div className="canvas-sticky-control-pill">
          <button aria-label="Not kağıdını taşı" title="Not kağıdını taşı" className="canvas-sticky-drag" onPointerDown={event => startStickyMove(event, selectedSticky)} onPointerMove={moveStickyFromHandle} onPointerUp={finishStickyMove} onPointerCancel={finishStickyMove}><GripVertical /></button>
          <button ref={stickyPaletteButtonRef} data-canvas-color-trigger aria-label="Not kağıdı rengini değiştir" title="Renk paleti" aria-expanded={stickyPaletteId === selectedSticky.id && showColorPicker} onClick={() => { if (stickyPaletteId === selectedSticky.id && showColorPicker) { setStickyPaletteId(null); setShowColorPicker(false); } else { setStickyPaletteId(selectedSticky.id); setShowColorPicker(true); } }}><Palette /></button>
          <button aria-label="Not metnini düzenle" title="Metni düzenle" onClick={() => startEditing(selectedSticky)}><Type /></button>
          <button aria-label="Not kağıdını sil" title="Kağıdı sil" className="canvas-sticky-delete" onClick={() => { updateAndSaveElements(elementsRef.current.filter(el => el.id !== selectedSticky.id && el.parentId !== selectedSticky.id)); setSelectedIds([]); setStickyPaletteId(null); }}><Trash2 /></button>
        </div>
      </div>}
      {selectedSticky && !editingId && <button className="canvas-sticky-resize-handle" aria-label="Not kağıdını büyüt veya küçült" title="Basılı tutup sürükleyerek boyutlandır" onPointerDown={event => startStickyResize(event, selectedSticky)} onPointerMove={moveStickyResize} onPointerUp={finishStickyResize} onPointerCancel={finishStickyResize} style={{ left: stickyResizeLeft, top: stickyResizeTop }}><GripVertical /></button>}

      {!isPdfReadingMode && (
        <CanvasToolbar
          tool={tool}
          penKind={penKind}
          penWidth={penWidth}
          highlighterWidth={highlighterWidth}
          penPressure={penPressure}
          pressureCurve={pressureCurve}
          stylusOnlyDraw={stylusOnlyDraw}
          strokeSmoothing={strokeSmoothing}
          shapeAssistEnabled={shapeAssistEnabled}
          eraserMode={eraserMode}
          eraserSize={eraserSize}
          selectedPenColor={selectedPenColor}
          selectedStickyColor={selectedStickyColor}
          rulerEnabled={rulerEnabled}
          multiSelectMode={multiSelectMode}
          lassoMode={lassoMode}
          selectedIds={selectedIds}
          isSingleStickySelected={selectedIds.length === 1 && !!selectedSticky}
          hasSelectedText={elements.some(el => selectedIds.includes(el.id) && el.type === 'text')}
          hasSelectedDrawing={elements.some(el => selectedIds.includes(el.id) && el.type === 'drawing')}
          hasElements={elements.length > 0}
          canUndo={historyIndex > 0}
          canRedo={historyIndex < history.length - 1}
          isNotebookMode={note.kind === 'notebook'}
          notebookNav={notebookToolbarNav}
          isPdfStudyMode={pdfStudyMode}
          activeFormat={activeTextFormat}
          notebookFontSize={note.notebookFontSize || DEFAULT_NOTEBOOK_FONT_SIZE}
          notebookTextColor={note.notebookTextColor}
          zoom={zoom}
          pdfBusy={pdfBusy}
          localPdfs={note.localPdfs || []}
          activePdf={activePdf}
          activePdfPage={activePdfPage}
          showColorPicker={showColorPicker}
          showCanvasAppearance={showCanvasAppearance}
          openMenu={openDockMenu}
          colorPickerButtonRef={colorPickerButtonRef}
          onBack={onBack}
          onToggleNav={onToggleNav}
          title={title}
          onChangeTitle={onChangeTitle}
          railHidden={railHidden}
          onToggleRailHidden={!pdfStudyMode && note.kind !== 'notebook' ? () => setRailHidden(v => !v) : undefined}
          onSetOpenMenu={setOpenDockMenu}
        onSelectTool={nextTool => {
          if (note.kind === 'notebook' && tool === 'write' && nextTool !== 'write') {
            pageEditorRef.current?.flush();
          }
          selectToolWithToggle(nextTool);
          setShowColorPicker(false);
          if (note.kind === 'notebook' && nextTool === 'write') {
            requestAnimationFrame(() => pageEditorRef.current?.focusPage(notebookRegions?.[0]?.pageNumber || 1, 'end'));
          }
        }}
        onFormatText={(cmd, value) => pageEditorRef.current?.applyFormat(cmd, value)}
        onChangeNotebookFontSize={onUpdateNotebookFontSize}
        onSelectPenKind={handleSelectPenKind}
        onChangePenWidth={handleChangePenWidth}
        onChangeHighlighterWidth={setHighlighterWidth}
        onTogglePenPressure={setPenPressure}
        onChangePressureCurve={setPressureCurve}
        onToggleStylusOnlyDraw={enabled => { stylusOnlyManualRef.current = !enabled; setStylusOnlyDraw(enabled); }}
        onChangeStrokeSmoothing={setStrokeSmoothing}
        onToggleShapeAssist={setShapeAssistEnabled}
        onChangeEraserMode={setEraserMode}
        onChangeEraserSize={setEraserSize}
        onChooseQuickColor={color => chooseColor(color, tool === 'sticky')}
        onOpenColorPicker={() => {
          if (presetPickerOpenedInTickRef.current) return;
          setEditingPresetSlotIndex(null);
          setShowColorPicker(open => !open);
          setOpenDockMenu(null);
        }}
        presetSlots={presetSlots}
        editingPresetSlotIndex={editingPresetSlotIndex}
        onSelectPresetSlot={handleSelectPresetSlot}
        onAddPresetSlot={handleAddPresetSlot}
        onEditPresetSlotColor={handleEditPresetSlotColor}
        onRemovePresetSlot={handleRemovePresetSlot}
        onToggleRuler={() => setRulerEnabled(value => !value)}
        onSetSelectionMode={mode => {
          setTool('select');
          setMultiSelectMode(mode === 'multi');
          setLassoMode(mode === 'lasso');
        }}
        onAddNoteEmbed={() => addNoteEmbedAtCenter()}
        onChooseImage={chooseImageFiles}
        onChoosePdf={() => { setPdfMessage('PDF boyutu en fazla 60 MB. Dosya bu cihazda kalır.'); pdfInputRef.current?.click(); }}
        onAddSticker={handleAddSticker}
        onGoToPdfPage={goToPdfPage}
        onRemovePdf={pdfId => void removePdf(pdfId)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleAppearance={() => { setShowCanvasAppearance(open => !open); setShowColorPicker(false); setShowPenSettings(false); }}
        onExportCanvas={() => void exportCanvas()}
        onOpenPenSettings={() => { setShowPenSettings(open => !open); setShowColorPicker(false); setShowCanvasAppearance(false); }}
        onClearCanvas={() => {
          if (window.confirm('Tuvaldeki tüm çizim ve notlar silinsin mi? Geri al ile kurtarılabilir.')) {
            updateAndSaveElements([], true);
            setSelectedIds([]);
          }
        }}
        onDuplicateSelection={duplicateSelection}
        onDeleteSelection={deleteSelection}
        onReorderSelection={reorderSelection}
        onRotateSelection={rotateSelection}
        onAlignSelection={alignSelection}
        onResizeSelectedText={resizeSelectedText}
        onConvertInkToText={handleConvertInkToText}
        onZoomOut={() => zoomAroundCenter(Math.max(CANVAS_MIN_ZOOM, zoom * 0.83))}
        onZoomReset={() => zoomAroundCenter(1)}
          onZoomIn={() => zoomAroundCenter(Math.min(CANVAS_MAX_ZOOM, zoom * 1.2))}
          onFitToView={fitToView}
        />
      )}

      {!isPdfReadingMode && !(note.kind === 'notebook' && tool === 'write') && (
        <FloatingFastToolbar
          tool={tool}
          activeColor={pickerColor}
          penWidth={penWidth}
          highlighterWidth={highlighterWidth}
          shapeAssistEnabled={shapeAssistEnabled}
          canUndo={historyIndex > 0}
          savedColors={savedColors}
          recentColors={recentColors}
          presetSlots={presetSlots}
          onSelectTool={handleFastSelectTool}
          onChooseColor={handleFastChooseColor}
          onChangeWidth={handleFastChangeWidth}
          onToggleShapeAssist={setShapeAssistEnabled}
          onUndo={handleFastUndo}
          onOpenFullColorPicker={handleFastOpenFullColorPicker}
        />
      )}

      <CanvasPopovers
        showColorPicker={showColorPicker}
        colorPickerPosition={colorPickerPosition}
        pickerColor={pickerColor}
        pickerHsv={hexToHsv(pickerColor)}
        activeStickyPicker={!!activeStickyPicker}
        tool={tool}
        recentColors={recentColors}
        savedColors={savedColors}
        onCloseColorPicker={() => { setShowColorPicker(false); setStickyPaletteId(null); setEditingPresetSlotIndex(null); }}
        editingSlotIndex={editingPresetSlotIndex}
        onEditSlotColor={editingPresetSlotIndex !== null ? color => handleEditPresetSlotColor(editingPresetSlotIndex, color) : undefined}
        onRemoveSlot={editingPresetSlotIndex !== null && presetSlots.length > 1 ? () => handleRemovePresetSlot(editingPresetSlotIndex) : undefined}
        onPickColorAt={pickColorAt}
        onKeyboardPickColor={(saturation, value) => choosePickerColor(hsvToHex(hexToHsv(pickerColor).hue, saturation, value), true)}
        onHueChange={(hue, remember) => {
          const hsv = hexToHsv(pickerColor);
          choosePickerColor(hsvToHex(hue, hsv.saturation || 0.85, hsv.value || 0.85), remember);
        }}
        onChoosePickerColor={color => choosePickerColor(color)}
        onRemoveRecentColor={removeRecentColor}
        onSaveFavoriteColor={() => activeStickyPicker ? toggleFavoriteColor(pickerColor) : saveCurrentColor()}
        onRemoveSavedColor={removeSavedColor}
        showCanvasAppearance={showCanvasAppearance}
        canvasPaper={note.canvasPaper || 'dots'}
        canvasBackgroundColor={note.canvasBackgroundColor || null}
        canvasRuleColor={note.canvasRuleColor || null}
        canvasGridOpacity={canvasGridOpacity}
        onChangeCanvasGridOpacity={opacity => setCanvasGridOpacity(Math.min(1, Math.max(0.08, opacity)))}
        onCloseAppearance={() => setShowCanvasAppearance(false)}
        onUpdatePaper={onUpdatePaper}
        onUpdateCanvasColors={onUpdateCanvasColors}
        showPenSettings={showPenSettings}
        penKind={penKind}
        penWidth={penWidth}
        penPressure={penPressure}
        pressureCurve={pressureCurve}
        strokeSmoothing={strokeSmoothing}
        fingerPanEnabled={fingerPanEnabled}
        stylusOnlyDraw={stylusOnlyDraw}
        shapeAssistEnabled={shapeAssistEnabled}
        toolShortcuts={toolShortcuts}
        stylusButtons={stylusButtons}
        onClosePenSettings={() => setShowPenSettings(false)}
        onSelectPenKind={handleSelectPenKind}
        onChangePenWidth={handleChangePenWidth}
        onTogglePenPressure={setPenPressure}
        onChangePressureCurve={setPressureCurve}
        onChangeStrokeSmoothing={setStrokeSmoothing}
        onToggleFingerPan={setFingerPanEnabled}
        onToggleStylusOnlyDraw={enabled => { stylusOnlyManualRef.current = !enabled; setStylusOnlyDraw(enabled); }}
        onToggleShapeAssist={setShapeAssistEnabled}
        onUpdateToolShortcut={updateToolShortcut}
        onUpdateStylusButton={updateStylusButton}
      />

      </div>
  </div>;
};
