import type { Note } from '../../types/note';
import { PdfRenderClient, type PdfDimensions } from './pdfClient';
import type { NormalizedCropRect } from './pdfQuality';
import { readLocalPdf, readLocalPdfPreview, saveLocalPdfPreview } from './pdfStore';

type Pdf = NonNullable<Note['localPdfs']>[number];
export type PdfPageState = 'opening' | 'rendering' | 'ready' | 'missing' | 'error';
export type PdfTileEntry = {
  bitmap: ImageBitmap;
  crop: NormalizedCropRect;
  actualScale: number;
  requestedScale: number;
  capped: boolean;
  fullWidth: number;
  fullHeight: number;
};
type ScaleMeta = { actualScale: number; requestedScale: number; capped: boolean };
type Quality = 'full' | 'preview' | 'tile';
type Job = {
  id: string;
  key: string;
  pdf: Pdf;
  page: number;
  scale: number;
  priority: number;
  quality: Quality;
  crop?: NormalizedCropRect;
  requestId?: string;
  client?: PdfRenderClient;
  cancelled: boolean;
  resolve: (bitmap: ImageBitmap | null) => void;
  promise: Promise<ImageBitmap | null>;
};

export interface PdfViewOptions {
  neighborRadius?: 0 | 1 | 2;
  neighborScale?: number;
  fullCacheBytes?: number;
  settleDelayMs?: number;
  inkCooldownMs?: number;
  /** Optional raw viewport tile requests for the active page(s). */
  tiles?: { page: number; scale: number; crop: NormalizedCropRect }[];
}

const keyOf = (id: string, page: number) => `pdf:${id}:${page}`;
const DEFAULT_FULL_RADIUS = 2;
const IS_COMPACT_DEVICE = typeof navigator !== 'undefined' && /Mobi|Android|iPad/i.test(navigator.userAgent);
const DEFAULT_FULL_CACHE_BYTES = IS_COMPACT_DEVICE ? 64 * 1024 * 1024 : 192 * 1024 * 1024;
const PREVIEW_SCALE = 0.35;
const PREVIEW_MEMORY_PAGES = 9;
const DEFAULT_VIEWPORT_COOLDOWN_MS = 220;
const DEFAULT_INK_COOLDOWN_MS = 1000;
const PREFETCH_YIELD_MS = 60;
const LAZY_PREVIEW_IDLE_MS = 800;
const isAbort = (error: unknown) => error instanceof Error && (error.name === 'AbortError' || error.name === 'RenderingCancelledException');

function scheduleIdle(fn: () => void, delayMs = PREFETCH_YIELD_MS): ReturnType<typeof setTimeout> {
  return setTimeout(() => {
    if (typeof window !== 'undefined' && typeof (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback === 'function') {
      (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(fn, { timeout: 120 });
    } else {
      fn();
    }
  }, delayMs);
}

function cropContains(outer: NormalizedCropRect, inner: NormalizedCropRect, epsilon = 0.004): boolean {
  return (
    inner.rx >= outer.rx - epsilon &&
    inner.ry >= outer.ry - epsilon &&
    inner.rx + inner.rw <= outer.rx + outer.rw + epsilon &&
    inner.ry + inner.rh <= outer.ry + outer.rh + epsilon
  );
}

/**
 * Single-render-at-a-time PDF workspace runtime.
 * - Keeps active page(s) sharp at true screen resolution.
 * - Optionally renders a single viewport-cropped vector tile per active page when zoomed in.
 * - Neighbor pages stay at a lighter balanced scale (never raw) to keep RAM bounded on 300+ page books.
 * - Strictly yields to pen/eraser strokes (Pen-First Guard) so drawing never stalls.
 */
export class PdfWorkspaceRuntime {
  readonly bitmaps = new Map<string, ImageBitmap>();
  readonly tiles = new Map<string, PdfTileEntry>();
  readonly previews = new Map<string, ImageBitmap>();
  readonly states = new Map<string, PdfPageState>();
  readonly errors = new Map<string, string>();
  private scales = new Map<string, ScaleMeta>();
  private clients = new Map<string, PdfRenderClient>();
  private opening = new Map<string, Promise<PdfRenderClient | null>>();
  private openingClients = new Map<string, PdfRenderClient>();
  private previewPages = new Map<string, Set<number>>();
  private previewLoads = new Set<string>();
  private previewWrites = new Set<string>();
  private previewFailed = new Set<string>();
  private scanning = new Set<string>();
  private jobs = new Map<string, Job>();
  private queue: Job[] = [];
  private running: Job | null = null;
  private view: { pdf: Pdf; page: number; scale: number; spread: boolean; options: PdfViewOptions } | null = null;
  private wanted = new Set<string>();
  private activeKeys = new Set<string>();
  private revision = 0;
  private paused = false;
  private disposed = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private previewPersistTimer: ReturnType<typeof setTimeout> | null = null;
  private lastViewportInteractionAt = 0;
  private lastInkInteractionAt = 0;
  private rawFallbackActive = false;
  readonly diagnostics = {
    maxConcurrentRenders: 0,
    renderStarts: 0,
    tileStarts: 0,
    tileFailures: 0,
    previewStarts: 0,
    previewWriteFailures: 0,
    cacheHits: 0,
    dimensionsRead: 0,
    inkCancellations: 0,
  };
  constructor(
    private changed: () => void,
    private dimensionsReady: (id: string, sizes: PdfDimensions[]) => void,
    private isInteracting: () => boolean = () => false,
  ) {}

  get bitmapCacheBytes() {
    let sum = 0;
    for (const bitmap of this.bitmaps.values()) sum += bitmap.width * bitmap.height * 4;
    return sum;
  }
  get tileCacheBytes() {
    let sum = 0;
    for (const entry of this.tiles.values()) sum += entry.bitmap.width * entry.bitmap.height * 4;
    return sum;
  }
  get cacheBytes() { return this.bitmapCacheBytes + this.tileCacheBytes; }
  get activeRenders() { return this.running ? 1 : 0; }
  get isRawFallbackActive() { return this.rawFallbackActive; }

  private get cacheLimitBytes() {
    return this.view?.options.fullCacheBytes ?? DEFAULT_FULL_CACHE_BYTES;
  }
  private get neighborRadius() {
    return this.view?.options.neighborRadius ?? DEFAULT_FULL_RADIUS;
  }
  private get maxCachePages() {
    return this.neighborRadius * 2 + (this.view?.spread ? 2 : 1);
  }
  private get viewportCooldownMs() {
    return this.view?.options.settleDelayMs ?? DEFAULT_VIEWPORT_COOLDOWN_MS;
  }
  private get inkCooldownMs() {
    return this.view?.options.inkCooldownMs ?? DEFAULT_INK_COOLDOWN_MS;
  }

  /** Called on pan/pinch/wheel gestures (shorter cooldown so zooming sharpens quickly). */
  notifyInteraction() {
    this.lastViewportInteractionAt = Date.now();
  }

  /**
   * Pen-First Guard: called on pen/highlighter/eraser down, move, and lift.
   * Immediately cancels any non-essential refinement/tile/prefetch job so ink never lags.
   */
  notifyInkInteraction() {
    this.lastInkInteractionAt = Date.now();
    if (this.previewPersistTimer) {
      clearTimeout(this.previewPersistTimer);
      this.previewPersistTimer = null;
    }
    for (const job of [...this.jobs.values()]) {
      const isInitialActiveBase =
        job.quality === 'full' &&
        this.activeKeys.has(job.key) &&
        !this.bitmaps.has(job.key);
      if (!isInitialActiveBase) {
        this.cancelJob(job);
        this.diagnostics.inkCancellations++;
      }
    }
  }

  private getRemainingCooldownMs(): number {
    if (this.isInteracting()) return Math.max(120, this.viewportCooldownMs);
    const now = Date.now();
    const vpRemain = this.lastViewportInteractionAt > 0
      ? Math.max(0, this.viewportCooldownMs - (now - this.lastViewportInteractionAt))
      : 0;
    const inkRemain = this.lastInkInteractionAt > 0
      ? Math.max(0, this.inkCooldownMs - (now - this.lastInkInteractionAt))
      : 0;
    return Math.max(vpRemain, inkRemain);
  }
  private isBusyInteracting() {
    return this.getRemainingCooldownMs() > 0;
  }

  attach(id: string, client: PdfRenderClient) {
    for (const job of this.jobs.values()) if (job.pdf.id === id) this.cancelJob(job);
    const opening = this.openingClients.get(id); if (opening && opening !== client) opening.close();
    const existing = this.clients.get(id); if (existing && existing !== client) existing.close();
    this.clients.set(id, client);
  }

  setView(pdf: Pdf, page: number, scale: number, spread = false, options: PdfViewOptions = {}) {
    if (this.disposed) return;
    const moved = this.view?.pdf.id !== pdf.id || this.view.page !== page || this.view.spread !== spread;
    if (moved) {
      this.revision++;
      if (this.view?.pdf.id !== pdf.id) this.rawFallbackActive = false;
    }
    this.view = { pdf, page, scale, spread, options };

    const activePages = [page];
    if (spread && page < pdf.pageCount) activePages.push(page + 1);
    this.activeKeys = new Set(activePages.map(p => keyOf(pdf.id, p)));

    const radius = options.neighborRadius ?? DEFAULT_FULL_RADIUS;
    const wantedPages = new Set<number>(activePages);
    for (let d = 1; d <= radius; d++) {
      if (page - d >= 1) wantedPages.add(page - d);
      if (page + d <= pdf.pageCount) wantedPages.add(page + d);
      if (spread && page + 1 + d <= pdf.pageCount) wantedPages.add(page + 1 + d);
    }
    this.wanted = new Set([...wantedPages].map(p => keyOf(pdf.id, p)));

    if (moved) {
      for (const [key, bitmap] of this.bitmaps) {
        if (!this.wanted.has(key)) {
          bitmap.close(); this.bitmaps.delete(key); this.scales.delete(key); this.states.delete(key);
        }
      }
      for (const [key, tile] of this.tiles) {
        if (!this.activeKeys.has(key)) {
          tile.bitmap.close(); this.tiles.delete(key);
        }
      }
    }

    // Drop any tiles if the caller no longer wants tiled raw refinement.
    const requestedTiles = this.rawFallbackActive ? [] : (options.tiles || []);
    if (!requestedTiles.length && this.tiles.size > 0) {
      for (const [key, tile] of this.tiles) {
        tile.bitmap.close(); this.tiles.delete(key);
      }
      this.changed();
    }

    for (const [id, client] of this.clients) if (id !== pdf.id) { client.close(); this.clients.delete(id); this.scanning.delete(id); }
    for (const [id, client] of this.openingClients) if (id !== pdf.id) client.close();

    for (const job of [...this.jobs.values()]) {
      if (job.pdf.id !== pdf.id) this.cancelJob(job);
      else if (job.quality === 'full' && !this.wanted.has(job.key)) this.cancelJob(job);
      else if (job.quality === 'tile' && (!this.activeKeys.has(job.key) || !requestedTiles.length)) this.cancelJob(job);
      else if (moved && job === this.running && job.quality === 'preview') this.cancelJob(job);
      else if (moved && job === this.running && !this.activeKeys.has(job.key) && !this.bitmaps.has(keyOf(pdf.id, page))) this.cancelJob(job);
    }

    const rank = (job: Job) => {
      if (job.quality === 'preview') return 1000;
      if (job.quality === 'tile') return this.activeKeys.has(job.key) ? 2 : 900;
      const p = Number(job.key.slice(job.key.lastIndexOf(':') + 1));
      if (p === page) return 0;
      if (spread && p === page + 1) return 1;
      const offset = p - page;
      return 10 + Math.abs(offset) * 2 + (offset < 0 ? 1 : 0);
    };
    for (const job of this.queue) job.priority = rank(job);

    const revision = this.revision;
    for (const activePage of activePages) {
      this.loadPreview(pdf, activePage, revision);
    }

    const primaryPriority = 0;
    const secondaryPage = spread && page < pdf.pageCount ? page + 1 : null;
    void this.request(pdf, page, scale, primaryPriority).then(bitmap => {
      if (!bitmap || this.disposed || revision !== this.revision || this.paused) return;
      this.startScan(pdf);
      if (secondaryPage) {
        void this.request(pdf, secondaryPage, this.view?.scale ?? scale, 1);
      }
      const currentScale = this.view?.scale ?? scale;
      if (!this.isScaleSatisfied(keyOf(pdf.id, page), currentScale)) {
        this.setView(pdf, page, currentScale, this.view?.spread ?? spread, this.view?.options ?? options);
        return;
      }
      this.scheduleTiles(pdf, this.view?.options.tiles || []);
      this.scheduleWindow(pdf, page, spread, currentScale, this.view?.options ?? options);
    });
    if (secondaryPage && this.bitmaps.has(keyOf(pdf.id, page))) {
      void this.request(pdf, secondaryPage, scale, 1);
    }
    if (this.bitmaps.has(keyOf(pdf.id, page)) && requestedTiles.length) {
      this.scheduleTiles(pdf, requestedTiles);
    }
  }

  private isScaleSatisfied(key: string, requestedScale: number): boolean {
    const bitmap = this.bitmaps.get(key);
    if (!bitmap || bitmap.width <= 0 || bitmap.height <= 0) return false;
    const meta = this.scales.get(key);
    if (!meta) return false;
    if (meta.actualScale >= requestedScale * 0.9) return true;
    // Prevent infinite re-render loop when a giant page hit GPU/canvas limits (`capped: true`).
    if (meta.capped && requestedScale <= meta.requestedScale * 1.05) return true;
    return false;
  }

  private scheduleTiles(pdf: Pdf, tiles: { page: number; scale: number; crop: NormalizedCropRect }[]) {
    if (this.rawFallbackActive || !tiles.length || this.disposed || this.paused) return;
    for (const req of tiles) {
      const key = keyOf(pdf.id, req.page);
      if (!this.activeKeys.has(key)) continue;
      // Only tile over an already-rendered base bitmap so the page never flashes white.
      if (!this.bitmaps.has(key)) continue;
      const baseMeta = this.scales.get(key);
      if (baseMeta && !baseMeta.capped && req.scale <= baseMeta.actualScale * 1.08) {
        // Base bitmap is already as sharp as the requested tile.
        const old = this.tiles.get(key);
        if (old) { old.bitmap.close(); this.tiles.delete(key); this.changed(); }
        continue;
      }
      const existing = this.tiles.get(key);
      if (existing && existing.bitmap.width > 0 && existing.bitmap.height > 0) {
        const scaleOk = existing.actualScale >= req.scale * 0.88 || (existing.capped && req.scale <= existing.requestedScale * 1.05);
        if (scaleOk && cropContains(existing.crop, req.crop)) {
          this.diagnostics.cacheHits++;
          continue;
        }
      }
      const id = `tile:${key}`;
      const pending = this.jobs.get(id);
      if (pending && !pending.cancelled) {
        if (pending.crop && cropContains(pending.crop, req.crop) && pending.scale >= req.scale * 0.9) continue;
        this.cancelJob(pending);
      }
      void this.enqueue({ id, key, pdf, page: req.page, scale: req.scale, priority: 2, quality: 'tile', crop: req.crop });
    }
  }

  request(pdf: Pdf, page: number, scale: number, priority = 0): Promise<ImageBitmap | null> {
    if (this.disposed || this.paused) return Promise.resolve(null);
    const key = keyOf(pdf.id, page), bitmap = this.bitmaps.get(key);
    if (bitmap && (bitmap.width <= 0 || bitmap.height <= 0)) {
      this.bitmaps.delete(key); this.scales.delete(key); this.states.delete(key);
    } else if (this.isScaleSatisfied(key, scale)) {
      this.bitmaps.delete(key); this.bitmaps.set(key, bitmap!); this.diagnostics.cacheHits++; return Promise.resolve(bitmap!);
    }
    const id = `full:${key}`, pending = this.jobs.get(id);
    if (pending && !pending.cancelled) {
      // Upgrade pending job if caller asks for a significantly higher scale.
      if (scale > pending.scale * 1.15 && pending !== this.running) {
        pending.scale = scale;
      }
      pending.priority = Math.min(priority, pending.priority);
      return pending.promise;
    }
    for (const job of this.jobs.values()) if (job.key === key && job.quality === 'preview') this.cancelJob(job);
    return this.enqueue({ id, key, pdf, page, scale, priority, quality: 'full' });
  }

  private enqueue(input: Omit<Job, 'cancelled' | 'resolve' | 'promise'>): Promise<ImageBitmap | null> {
    const existing = this.jobs.get(input.id);
    if (existing && !existing.cancelled) return existing.promise;
    let resolve!: Job['resolve'];
    const promise = new Promise<ImageBitmap | null>(done => { resolve = done; });
    const job: Job = { ...input, cancelled: false, resolve, promise };
    this.jobs.set(job.id, job); this.queue.push(job);
    if (job.quality === 'full') {
      this.states.set(job.key, this.clients.has(job.pdf.id) ? 'rendering' : 'opening');
      this.errors.delete(job.key);
      this.changed();
    }
    void this.pump();
    return promise;
  }

  private scheduleWindow(pdf: Pdf, page: number, spread: boolean, activeScale: number, options: PdfViewOptions) {
    const radius = options.neighborRadius ?? DEFAULT_FULL_RADIUS;
    if (radius <= 0) return;
    // Neighbors always render at a lighter balanced scale (never raw) to keep memory and CPU calm.
    const neighborScale = Math.min(activeScale, options.neighborScale ?? 1.5);
    const order: number[] = [];
    const forwardStart = spread && page < pdf.pageCount ? page + 2 : page + 1;
    for (let distance = 0; distance < radius; distance++) {
      order.push(forwardStart + distance, page - 1 - distance);
    }
    for (const next of order) {
      if (next > 0 && next <= pdf.pageCount && this.wanted.has(keyOf(pdf.id, next)) && !this.activeKeys.has(keyOf(pdf.id, next))) {
        if (Math.abs(next - page) <= 2) void this.loadPreview(pdf, next, this.revision);
        const offset = next - page;
        const priority = 10 + Math.abs(offset) * 2 + (offset < 0 ? 1 : 0);
        void this.request(pdf, next, neighborScale, priority);
      }
    }
  }

  private async loadPreview(pdf: Pdf, page: number, revision: number) {
    const key = keyOf(pdf.id, page);
    if (this.bitmaps.has(key) || this.previews.has(key) || this.previewLoads.has(key)) return;
    this.previewLoads.add(key);
    try {
      const blob = await readLocalPdfPreview(pdf.id, pdf.contentHash || pdf.id, page);
      if (!blob || this.disposed || this.view?.pdf.id !== pdf.id || !this.wanted.has(key) || revision !== this.revision || this.bitmaps.has(key)) return;
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width <= 0 || bitmap.height <= 0 || this.disposed || this.view?.pdf.id !== pdf.id || !this.wanted.has(key) || revision !== this.revision || this.bitmaps.has(key)) { bitmap.close(); return; }
      this.previews.get(key)?.close(); this.previews.delete(key); this.previews.set(key, bitmap); this.trimPreviews(); this.changed();
    } catch { /* A preview is an optimization; full rendering remains available. */ }
    finally { this.previewLoads.delete(key); }
  }

  private trimPreviews() {
    while (this.previews.size > PREVIEW_MEMORY_PAGES) {
      const [key, bitmap] = this.previews.entries().next().value as [string, ImageBitmap];
      bitmap.close(); this.previews.delete(key);
    }
  }

  /** On-demand thumbnail preview generation for a specific page (never sweeps all 300 pages eagerly). */
  requestPreview(pdf: Pdf, page: number) {
    if (this.disposed || this.paused || page < 1 || page > pdf.pageCount) return;
    const scanKey = `${pdf.id}:${pdf.contentHash || pdf.id}`;
    if (this.previewPages.get(scanKey)?.has(page)) return;
    const key = keyOf(pdf.id, page), id = `preview:${key}`;
    if (this.jobs.has(id) || this.bitmaps.has(key) || this.previewFailed.has(key)) return;
    void this.enqueue({ id, key, pdf, page, scale: PREVIEW_SCALE, priority: 1000, quality: 'preview' });
  }

  private async getClient(pdf: Pdf): Promise<PdfRenderClient | null> {
    const cached = this.clients.get(pdf.id); if (cached) return cached;
    const pending = this.opening.get(pdf.id); if (pending) return pending;
    const operation = (async () => {
      const local = await readLocalPdf(pdf.id, undefined, pdf.sourcePath);
      if (this.disposed || this.view?.pdf.id !== pdf.id) return null;
      if (!local) return null;
      const client = new PdfRenderClient(pdf.id);
      this.openingClients.set(pdf.id, client);
      try { await client.open(local.bytes); } catch (error) { client.close(); throw error; }
      finally { if (this.openingClients.get(pdf.id) === client) this.openingClients.delete(pdf.id); }
      if (this.disposed || this.view?.pdf.id !== pdf.id) { client.close(); return null; }
      this.clients.set(pdf.id, client); return client;
    })();
    this.opening.set(pdf.id, operation);
    try { return await operation; } finally { if (this.opening.get(pdf.id) === operation) this.opening.delete(pdf.id); }
  }

  private async bitmapBlob(bitmap: ImageBitmap, maxSide = 480): Promise<Blob> {
    if (bitmap.width <= 0 || bitmap.height <= 0) throw new Error('PDF önizlemesi oluşturulamadı.');
    const ratio = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    if (typeof OffscreenCanvas !== 'undefined') {
      const offscreen = new OffscreenCanvas(width, height);
      const context = offscreen.getContext('2d');
      if (context && typeof offscreen.convertToBlob === 'function') {
        context.drawImage(bitmap, 0, 0, width, height);
        try {
          return await offscreen.convertToBlob({ type: 'image/webp', quality: 0.58 });
        } catch {
          return await offscreen.convertToBlob({ type: 'image/jpeg', quality: 0.65 });
        }
      }
    }
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d'); if (!context) throw new Error('PDF önizlemesi oluşturulamadı.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    try {
      return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PDF önizlemesi sıkıştırılamadı.')), 'image/webp', 0.58));
    } finally { canvas.width = 0; canvas.height = 0; }
  }

  private persistPreview(job: Job) {
    if (this.view?.pdf.id !== job.pdf.id || this.view.page !== job.page) return;
    const scanKey = `${job.pdf.id}:${job.pdf.contentHash || job.pdf.id}`;
    if (this.previewWrites.has(job.key) || this.previewFailed.has(job.key) || this.previewPages.get(scanKey)?.has(job.page)) return;
    if (this.previewPersistTimer) clearTimeout(this.previewPersistTimer);
    this.previewPersistTimer = setTimeout(() => {
      this.previewPersistTimer = null;
      if (this.disposed || this.isBusyInteracting() || !this.clients.has(job.pdf.id)) return;
      const liveBitmap = this.bitmaps.get(job.key);
      if (!liveBitmap || liveBitmap.width <= 0 || liveBitmap.height <= 0) return;
      this.previewWrites.add(job.key);
      void this.bitmapBlob(liveBitmap, 480).then(async blob => {
        if (this.disposed || !this.clients.has(job.pdf.id)) return;
        await saveLocalPdfPreview(job.pdf.id, job.pdf.contentHash || job.pdf.id, job.page, blob);
        const set = this.previewPages.get(scanKey) || new Set<number>();
        set.add(job.page);
        this.previewPages.set(scanKey, set);
      }).catch(() => { this.diagnostics.previewWriteFailures++; this.previewFailed.add(job.key); })
        .finally(() => this.previewWrites.delete(job.key));
    }, Math.max(LAZY_PREVIEW_IDLE_MS, this.inkCooldownMs));
  }

  private async pump() {
    if (this.running || this.paused || this.disposed) return;
    this.queue.sort((a, b) => a.priority - b.priority);
    const job = this.queue.shift(); if (!job) return;
    if (job.cancelled) { this.finish(job, null); void this.pump(); return; }

    // Initial active-page render (no bitmap yet) starts immediately; all refinements, tiles,
    // and neighbor prefetches strictly wait until viewport and ink cooldowns expire.
    const isInitialActiveBase =
      job.quality === 'full' &&
      this.activeKeys.has(job.key) &&
      !this.bitmaps.has(job.key);
    if (!isInitialActiveBase) {
      const remain = this.getRemainingCooldownMs();
      if (document.visibilityState === 'hidden' || remain > 0) {
        this.queue.unshift(job);
        if (!this.idleTimer) {
          this.idleTimer = setTimeout(() => { this.idleTimer = null; void this.pump(); }, Math.max(80, remain || 180));
        }
        return;
      }
    }

    this.running = job; this.diagnostics.maxConcurrentRenders = Math.max(1, this.diagnostics.maxConcurrentRenders);
    try {
      const client = await this.getClient(job.pdf);
      if (job.cancelled || this.disposed) return;
      if (!client) { if (job.quality === 'full') this.states.set(job.key, 'missing'); return; }
      job.client = client; job.requestId = client.nextRequestId(job.page);

      if (job.quality === 'tile' && job.crop) {
        this.diagnostics.tileStarts++;
        const rendered = await client.renderRegion(job.page, job.scale, job.crop, job.requestId);
        if (rendered.bitmap.width <= 0 || rendered.bitmap.height <= 0 || job.cancelled || this.disposed || !this.activeKeys.has(job.key)) {
          rendered.bitmap.close();
          return;
        }
        this.tiles.get(job.key)?.bitmap.close();
        this.tiles.set(job.key, {
          bitmap: rendered.bitmap,
          crop: rendered.crop,
          actualScale: rendered.actualScale,
          requestedScale: rendered.requestedScale,
          capped: rendered.capped,
          fullWidth: rendered.fullWidth,
          fullHeight: rendered.fullHeight,
        });
        this.evict();
        this.finish(job, rendered.bitmap);
        return;
      }

      if (job.quality === 'full') { this.states.set(job.key, 'rendering'); this.changed(); this.diagnostics.renderStarts++; }
      else this.diagnostics.previewStarts++;

      const rendered = await client.render(job.page, job.quality === 'preview' ? PREVIEW_SCALE : job.scale, job.requestId, job.priority > 1);
      const { bitmap } = rendered;
      if (bitmap.width <= 0 || bitmap.height <= 0 || job.cancelled || this.disposed || (job.quality === 'preview' && this.wanted.has(job.key))) {
        bitmap.close();
        return;
      }
      if (job.quality === 'preview') {
        try {
          const blob = await this.bitmapBlob(bitmap);
          if (!job.cancelled && !this.disposed) {
            await saveLocalPdfPreview(job.pdf.id, job.pdf.contentHash || job.pdf.id, job.page, blob);
            const scanKey = `${job.pdf.id}:${job.pdf.contentHash || job.pdf.id}`;
            this.previewPages.get(scanKey)?.add(job.page);
          }
        } catch {
          this.previewPages.get(`${job.pdf.id}:${job.pdf.contentHash || job.pdf.id}`)?.add(job.page);
        }
        bitmap.close();
      } else {
        this.bitmaps.get(job.key)?.close();
        this.bitmaps.delete(job.key);
        this.bitmaps.set(job.key, bitmap);
        // Save the REAL rendered scale (not the pre-clamped request) so zoom upgrades stay accurate.
        this.scales.set(job.key, {
          actualScale: rendered.actualScale,
          requestedScale: rendered.requestedScale,
          capped: rendered.capped,
        });
        this.previews.get(job.key)?.close(); this.previews.delete(job.key);
        this.states.set(job.key, 'ready');
        this.evict();
        this.persistPreview(job);
        this.finish(job, bitmap);
      }
    } catch (error) {
      if (!job.cancelled && !isAbort(error)) {
        if (job.quality === 'preview') {
          this.previewPages.get(`${job.pdf.id}:${job.pdf.contentHash || job.pdf.id}`)?.add(job.page);
        } else if (job.quality === 'tile') {
          // Graceful fallback: keep the crisp base bitmap and stop retrying tiles for this document.
          this.diagnostics.tileFailures++;
          this.rawFallbackActive = true;
        } else if (!this.disposed) {
          this.states.set(job.key, 'error');
          this.errors.set(job.key, error instanceof Error ? error.message : 'PDF sayfası çizilemedi.');
        }
      }
    } finally {
      if (job.cancelled && this.jobs.get(job.id) === job && job.quality === 'full' && !this.bitmaps.has(job.key)) {
        this.states.delete(job.key);
      }
      this.finish(job, null);
      this.running = null;
      if (job.quality === 'full' || job.quality === 'tile') {
        this.changed();
        const nextPriority = this.queue.length ? Math.min(...this.queue.map(item => item.priority)) : Infinity;
        if (nextPriority <= 1) {
          void this.pump();
        } else if (this.queue.length && !this.idleTimer) {
          this.idleTimer = scheduleIdle(() => { this.idleTimer = null; void this.pump(); }, PREFETCH_YIELD_MS);
        }
      } else {
        if (this.queue.length && !this.idleTimer) this.idleTimer = scheduleIdle(() => { this.idleTimer = null; void this.pump(); }, 100);
      }
    }
  }

  private finish(job: Job, bitmap: ImageBitmap | null) { if (this.jobs.get(job.id) === job) this.jobs.delete(job.id); job.resolve(bitmap); }

  private cancelJob(job: Job) {
    job.cancelled = true; if (job.requestId) job.client?.cancel(job.requestId);
    if (job !== this.running) {
      this.queue = this.queue.filter(item => item !== job);
      this.finish(job, null);
      if (job.quality === 'full' && !this.bitmaps.has(job.key)) this.states.delete(job.key);
    }
  }

  private evict() {
    const limit = this.cacheLimitBytes;
    const maxPages = this.maxCachePages;
    const isProtected = (key: string) => this.activeKeys.has(key);
    while (this.bitmaps.size > maxPages || this.cacheBytes > limit) {
      const outside = [...this.bitmaps.keys()].find(key => !isProtected(key) && !this.wanted.has(key));
      const neighbor = outside || [...this.bitmaps.keys()].find(key => !isProtected(key));
      if (neighbor) {
        this.bitmaps.get(neighbor)?.close(); this.bitmaps.delete(neighbor); this.scales.delete(neighbor); this.states.delete(neighbor);
        continue;
      }
      // If active pages alone still exceed memory, release tiles first before dropping base bitmaps.
      const tileKey = [...this.tiles.keys()][0];
      if (tileKey) {
        this.tiles.get(tileKey)?.bitmap.close(); this.tiles.delete(tileKey);
        continue;
      }
      break;
    }
  }

  private startScan(pdf: Pdf) {
    if (pdf.pageDimensions?.length === pdf.pageCount || this.scanning.has(pdf.id)) return;
    const client = this.clients.get(pdf.id); if (!client) return;
    this.scanning.add(pdf.id);
    void client.scanDimensions(
      () => !!this.running || this.queue.some(job => job.quality === 'full' || job.quality === 'tile') || this.isBusyInteracting(),
      done => { this.diagnostics.dimensionsRead = done; },
    ).then(sizes => {
      if (!this.disposed && this.clients.get(pdf.id) === client) this.dimensionsReady(pdf.id, sizes);
    }).catch(() => { this.scanning.delete(pdf.id); });
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      if (this.idleTimer) clearTimeout(this.idleTimer);
      this.idleTimer = null;
      for (const job of this.jobs.values()) this.cancelJob(job);
    } else if (this.view) {
      this.setView(this.view.pdf, this.view.page, this.view.scale, this.view.spread, this.view.options);
    }
  }

  remove(id: string) {
    this.openingClients.get(id)?.close();
    for (const job of this.jobs.values()) if (job.pdf.id === id) this.cancelJob(job);
    this.clients.get(id)?.close(); this.clients.delete(id); this.scanning.delete(id);
    for (const map of [this.bitmaps, this.previews]) for (const [key, bitmap] of map) if (key.startsWith(`pdf:${id}:`)) { bitmap.close(); map.delete(key); this.states.delete(key); this.scales.delete(key); }
    for (const [key, tile] of this.tiles) if (key.startsWith(`pdf:${id}:`)) { tile.bitmap.close(); this.tiles.delete(key); }
    for (const key of this.previewPages.keys()) if (key.startsWith(`${id}:`)) this.previewPages.delete(key);
    for (const key of this.previewFailed) if (key.startsWith(`pdf:${id}:`)) this.previewFailed.delete(key);
    this.changed();
  }

  dispose() {
    this.disposed = true;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.previewPersistTimer) clearTimeout(this.previewPersistTimer);
    this.previewPersistTimer = null;
    for (const job of this.jobs.values()) this.cancelJob(job);
    this.clients.forEach(client => client.close()); this.clients.clear();
    for (const map of [this.bitmaps, this.previews]) { map.forEach(bitmap => bitmap.close()); map.clear(); }
    this.tiles.forEach(tile => tile.bitmap.close()); this.tiles.clear();
    this.openingClients.forEach(client => client.close()); this.openingClients.clear();
    this.states.clear(); this.scales.clear(); this.errors.clear(); this.opening.clear(); this.scanning.clear(); this.previewPages.clear(); this.previewFailed.clear();
  }
}
