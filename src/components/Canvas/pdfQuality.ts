export type PdfQualityMode = 'balanced' | 'high' | 'raw';

export const PDF_QUALITY_STORAGE_KEY = 'ivory-pdf-quality';
export const PDF_QUALITY_CHANGED_EVENT = 'ivory:pdf-quality-changed';

export const PDF_LARGE_DOC_PAGES = 150;
export const PDF_HEAVY_INK_ELEMENTS = 150;

export const PDF_QUALITY_OPTIONS: readonly {
  id: PdfQualityMode;
  label: string;
  shortDesc: string;
}[] = [
  { id: 'balanced', label: 'Dengeli', shortDesc: 'Hızlı ve düşük bellek kullanımı' },
  { id: 'high', label: 'Yüksek', shortDesc: 'Net tam sayfa, zoom bölgesi kapalı' },
  { id: 'raw', label: 'Akıllı Ham', shortDesc: 'Aktif sayfa ve zoom bölgesi 1:1 ham' },
];

export function isPdfQualityMode(value: unknown): value is PdfQualityMode {
  return value === 'balanced' || value === 'high' || value === 'raw';
}

export function readPdfQualityPreference(): PdfQualityMode {
  try {
    const raw = localStorage.getItem(PDF_QUALITY_STORAGE_KEY);
    return isPdfQualityMode(raw) ? raw : 'raw';
  } catch {
    return 'raw';
  }
}

export function writePdfQualityPreference(mode: PdfQualityMode): void {
  try {
    localStorage.setItem(PDF_QUALITY_STORAGE_KEY, mode);
  } catch {
    /* Keep session state if storage is unavailable. */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PDF_QUALITY_CHANGED_EVENT, { detail: { mode } }));
  }
}

export interface PdfRenderPlanInput {
  quality: PdfQualityMode;
  pdfStudyMode: boolean;
  pdfMode: 'reading' | 'study';
  pageCount: number;
  spread: boolean;
  isCompact: boolean;
  dpr: number;
  /** CSS display zoom applied to the canvas viewport. */
  viewportZoom: number;
  /** Base PDF world scale (PDF points -> canvas world units). */
  pdfWorldScale: number;
  /** Number of drawing/annotation elements on the active page(s). */
  activePageInkCount?: number;
}

export interface PdfRenderPlan {
  quality: PdfQualityMode;
  /** Scale for the active page's base full-page bitmap. */
  activeBaseScale: number;
  /** Scale for prefetching neighbor pages (always lighter than raw). */
  neighborScale: number;
  /** How many pages ahead/behind to prefetch. */
  neighborRadius: 0 | 1 | 2;
  /** Target native scale for the visible viewport tile when zoomed in. */
  tileTargetScale: number;
  /** Whether a zoomed viewport tile should be requested after settling. */
  shouldRequestTile: boolean;
  /** Delay before starting raw/tile refinement after pan/zoom stops. */
  settleDelayMs: number;
  /** Delay before starting raw/tile refinement after ink/eraser interaction stops. */
  inkCooldownMs: number;
  /** Maximum RGBA byte budget for full-page bitmaps in memory. */
  fullCacheBytes: number;
  /** True when large-document optimization rules are active. */
  largeDocGuard: boolean;
  /** True when heavy-ink page optimization rules are active. */
  heavyInkGuard: boolean;
  /** Extra normalized margin around the visible tile crop rect. */
  tileOverscanRatio: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * Pure policy engine balancing crisp native/raw PDF rendering against CPU, GPU,
 * and RAM budgets on multi-hundred-page test books with heavy ink annotations.
 */
export function computePdfRenderPlan(input: PdfRenderPlanInput): PdfRenderPlan {
  const safeDpr = Number.isFinite(input.dpr) && input.dpr > 0 ? input.dpr : 1;
  const safeZoom = Number.isFinite(input.viewportZoom) && input.viewportZoom > 0 ? input.viewportZoom : 1;
  const safeWorldScale = Number.isFinite(input.pdfWorldScale) && input.pdfWorldScale > 0 ? input.pdfWorldScale : 1.2;
  const effectiveScale = safeDpr * safeZoom * safeWorldScale;

  const largeDocGuard = input.pageCount >= PDF_LARGE_DOC_PAGES;
  const heavyInkGuard = (input.activePageInkCount || 0) >= PDF_HEAVY_INK_ELEMENTS;
  const isStudy = input.pdfStudyMode && input.pdfMode === 'study';

  // Keep memory strictly bounded regardless of how many pages the PDF contains.
  const fullCacheBytes = input.isCompact ? 64 * 1024 * 1024 : 192 * 1024 * 1024;

  // Always shrink neighbor prefetching on large books, spread views, or compact devices.
  let neighborRadius: 0 | 1 | 2;
  if (input.isCompact && (largeDocGuard || input.spread)) {
    neighborRadius = 0;
  } else if (largeDocGuard || input.isCompact || input.spread || input.quality === 'balanced') {
    neighborRadius = 1;
  } else {
    neighborRadius = 2;
  }

  const neighborScale = input.isCompact ? 1.15 : input.quality === 'balanced' ? 1.25 : 1.5;

  const inkCooldownMs = isStudy ? (heavyInkGuard ? 1300 : 1000) : 450;
  const settleDelayMs = input.quality === 'raw' ? (isStudy ? 240 : 150) : 120;
  const tileOverscanRatio = largeDocGuard || heavyInkGuard || input.isCompact ? 0.08 : 0.14;

  if (input.quality === 'balanced') {
    const cap = input.isCompact ? 1.6 : 2.0;
    const base = clamp(effectiveScale, 1.0, cap);
    return {
      quality: input.quality,
      activeBaseScale: base,
      neighborScale: Math.min(neighborScale, base),
      neighborRadius,
      tileTargetScale: base,
      shouldRequestTile: false,
      settleDelayMs,
      inkCooldownMs,
      fullCacheBytes,
      largeDocGuard,
      heavyInkGuard,
      tileOverscanRatio,
    };
  }

  if (input.quality === 'high') {
    const cap = input.isCompact ? 2.4 : 3.2;
    const base = clamp(effectiveScale, input.isCompact ? 1.3 : 1.6, cap);
    return {
      quality: input.quality,
      activeBaseScale: base,
      neighborScale: Math.min(neighborScale, base),
      neighborRadius,
      tileTargetScale: base,
      shouldRequestTile: false,
      settleDelayMs,
      inkCooldownMs,
      fullCacheBytes,
      largeDocGuard,
      heavyInkGuard,
      tileOverscanRatio,
    };
  }

  // 'raw' (Akıllı Ham):
  // - Base full-page bitmap stays reasonable (fits cleanly in cache even with spread/neighbors).
  // - Zoomed-in detail is rendered via a single viewport-cropped vector tile at true 1:1 device pixels.
  const baseMin = input.isCompact ? 1.35 : 1.6;
  const baseCap = input.isCompact ? (input.spread ? 2.0 : 2.6) : (input.spread ? 2.8 : 3.4);
  const activeBaseScale = clamp(effectiveScale, baseMin, baseCap);

  const tileMax = input.isCompact ? 5.5 : 8.0;
  const tileTargetScale = clamp(effectiveScale, activeBaseScale, tileMax);
  // Request a raw viewport tile whenever the screen needs noticeably more resolution than the base bitmap.
  const shouldRequestTile = tileTargetScale > activeBaseScale * 1.12;

  return {
    quality: input.quality,
    activeBaseScale,
    neighborScale: Math.min(neighborScale, activeBaseScale),
    neighborRadius,
    tileTargetScale,
    shouldRequestTile,
    settleDelayMs,
    inkCooldownMs,
    fullCacheBytes,
    largeDocGuard,
    heavyInkGuard,
    tileOverscanRatio,
  };
}

export interface NormalizedCropRect {
  rx: number;
  ry: number;
  rw: number;
  rh: number;
}

/**
 * Computes the normalized visible sub-rect of a PDF page within the current canvas viewport,
 * expanded by `overscanRatio` and clamped to `[0, 1]`. Returns `null` if the page is offscreen.
 */
export function computeVisiblePageCrop(
  pageBox: { x: number; y: number; width: number; height: number },
  viewport: { panX: number; panY: number; zoom: number },
  screenWidth: number,
  screenHeight: number,
  overscanRatio = 0.14,
): NormalizedCropRect | null {
  if (pageBox.width <= 0 || pageBox.height <= 0 || viewport.zoom <= 0 || screenWidth <= 0 || screenHeight <= 0) {
    return null;
  }
  const visLeft = -viewport.panX / viewport.zoom;
  const visTop = -viewport.panY / viewport.zoom;
  const visRight = (screenWidth - viewport.panX) / viewport.zoom;
  const visBottom = (screenHeight - viewport.panY) / viewport.zoom;

  const interLeft = Math.max(pageBox.x, visLeft);
  const interTop = Math.max(pageBox.y, visTop);
  const interRight = Math.min(pageBox.x + pageBox.width, visRight);
  const interBottom = Math.min(pageBox.y + pageBox.height, visBottom);

  if (interRight <= interLeft || interBottom <= interTop) return null;

  const padX = (interRight - interLeft) * Math.max(0, overscanRatio);
  const padY = (interBottom - interTop) * Math.max(0, overscanRatio);

  const left = Math.max(pageBox.x, interLeft - padX);
  const top = Math.max(pageBox.y, interTop - padY);
  const right = Math.min(pageBox.x + pageBox.width, interRight + padX);
  const bottom = Math.min(pageBox.y + pageBox.height, interBottom + padY);

  const rx = clamp((left - pageBox.x) / pageBox.width, 0, 1);
  const ry = clamp((top - pageBox.y) / pageBox.height, 0, 1);
  const rw = clamp((right - left) / pageBox.width, 0, 1 - rx);
  const rh = clamp((bottom - top) / pageBox.height, 0, 1 - ry);
  if (rw <= 0.005 || rh <= 0.005) return null;
  return { rx, ry, rw, rh };
}
