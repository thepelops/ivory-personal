import type { Note } from '../../types/note';
import { PdfRenderClient, type PdfDimensions } from './pdfClient';
import { readLocalPdf, readLocalPdfPreview, saveLocalPdfPreview } from './pdfStore';

type Pdf = NonNullable<Note['localPdfs']>[number];
export type PdfPageState = 'opening' | 'rendering' | 'ready' | 'missing' | 'error';
type Quality = 'full' | 'preview';
type Job = { id: string; key: string; pdf: Pdf; page: number; scale: number; priority: number; quality: Quality; requestId?: string; client?: PdfRenderClient; cancelled: boolean; resolve: (bitmap: ImageBitmap | null) => void; promise: Promise<ImageBitmap | null> };
const keyOf = (id: string, page: number) => `pdf:${id}:${page}`;
const FULL_RADIUS = 2;
const FULL_CACHE_PAGES = FULL_RADIUS * 2 + 1;
const IS_COMPACT_DEVICE = typeof navigator !== 'undefined' && /Mobi|Android|iPad/i.test(navigator.userAgent);
const FULL_CACHE_BYTES = IS_COMPACT_DEVICE ? 64 * 1024 * 1024 : 192 * 1024 * 1024;
const PREVIEW_SCALE = 0.35;
const PREVIEW_MEMORY_PAGES = 9;
const INTERACTION_COOLDOWN_MS = 400;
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

/** One render at a time. Full-size pages surround the active page; compressed previews are persisted for the rest. */
export class PdfWorkspaceRuntime {
  readonly bitmaps = new Map<string, ImageBitmap>();
  readonly previews = new Map<string, ImageBitmap>();
  readonly states = new Map<string, PdfPageState>();
  readonly errors = new Map<string, string>();
  private scales = new Map<string, number>();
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
  private view: { pdf: Pdf; page: number; scale: number; spread: boolean } | null = null;
  private wanted = new Set<string>();
  private revision = 0;
  private paused = false;
  private disposed = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private previewPersistTimer: ReturnType<typeof setTimeout> | null = null;
  private lastInteractionAt = 0;
  readonly diagnostics = { maxConcurrentRenders: 0, renderStarts: 0, previewStarts: 0, previewWriteFailures: 0, cacheHits: 0, dimensionsRead: 0 };
  constructor(private changed: () => void, private dimensionsReady: (id: string, sizes: PdfDimensions[]) => void, private isInteracting: () => boolean = () => false) {}
  get cacheBytes() { return [...this.bitmaps.values()].reduce((sum, bitmap) => sum + bitmap.width * bitmap.height * 4, 0); }
  get activeRenders() { return this.running ? 1 : 0; }
  notifyInteraction() { this.lastInteractionAt = Date.now(); }
  private isBusyInteracting() { return this.isInteracting() || (this.lastInteractionAt > 0 && Date.now() - this.lastInteractionAt < INTERACTION_COOLDOWN_MS); }

  attach(id: string, client: PdfRenderClient) {
    for (const job of this.jobs.values()) if (job.pdf.id === id) this.cancelJob(job);
    const opening = this.openingClients.get(id); if (opening && opening !== client) opening.close();
    const existing = this.clients.get(id); if (existing && existing !== client) existing.close();
    this.clients.set(id, client);
  }
  setView(pdf: Pdf, page: number, scale: number, spread = false) {
    if (this.disposed) return;
    const moved = this.view?.pdf.id !== pdf.id || this.view.page !== page;
    if (moved) this.revision++;
    this.view = { pdf, page, scale, spread };
    this.wanted = new Set(Array.from({ length: FULL_CACHE_PAGES }, (_, index) => page - FULL_RADIUS + index).filter(p => p > 0 && p <= pdf.pageCount).map(p => keyOf(pdf.id, p)));
    if (moved) for (const [key, bitmap] of this.bitmaps) if (!this.wanted.has(key)) {
      bitmap.close(); this.bitmaps.delete(key); this.scales.delete(key); this.states.delete(key);
    }
    for (const [id, client] of this.clients) if (id !== pdf.id) { client.close(); this.clients.delete(id); this.scanning.delete(id); }
    for (const [id, client] of this.openingClients) if (id !== pdf.id) client.close();
    for (const job of this.jobs.values()) {
      if (job.pdf.id !== pdf.id || (job.quality === 'full' && !this.wanted.has(job.key))) this.cancelJob(job);
      else if (moved && job === this.running && job.quality === 'preview') this.cancelJob(job);
      else if (moved && job === this.running && job.page !== page && !this.bitmaps.has(keyOf(pdf.id, page))) this.cancelJob(job);
    }
    const rank = (job: Job) => {
      if (job.quality === 'preview') return 1000;
      const p = Number(job.key.slice(job.key.lastIndexOf(':') + 1));
      const offset = p - page;
      return offset === 0 ? 0 : offset === 1 ? 1 : offset === -1 ? 2 : 10 + Math.abs(offset) * 2 + (offset < 0 ? 1 : 0);
    };
    for (const job of this.queue) job.priority = rank(job);
    const revision = this.revision;
    this.loadPreview(pdf, page, revision);
    void this.request(pdf, page, scale, 0).then(bitmap => {
      if (!bitmap || this.disposed || revision !== this.revision || this.paused) return;
      this.startScan(pdf);
      const currentScale = this.view?.scale ?? scale;
      if ((this.scales.get(keyOf(pdf.id, page)) || 0) < currentScale * 0.9) {
        this.setView(pdf, page, currentScale, this.view?.spread ?? spread);
        return;
      }
      this.scheduleWindow(pdf, page, currentScale);
    });
  }
  request(pdf: Pdf, page: number, scale: number, priority = 0): Promise<ImageBitmap | null> {
    if (this.disposed || this.paused) return Promise.resolve(null);
    const key = keyOf(pdf.id, page), bitmap = this.bitmaps.get(key);
    if (bitmap && (bitmap.width <= 0 || bitmap.height <= 0)) {
      this.bitmaps.delete(key); this.scales.delete(key); this.states.delete(key);
    } else if (bitmap && (this.scales.get(key) || 0) >= scale * 0.9) {
      this.bitmaps.delete(key); this.bitmaps.set(key, bitmap); this.diagnostics.cacheHits++; return Promise.resolve(bitmap);
    }
    const id = `full:${key}`, pending = this.jobs.get(id);
    if (pending && !pending.cancelled) { pending.priority = Math.min(priority, pending.priority); return pending.promise; }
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
    if (job.quality === 'full') { this.states.set(job.key, this.clients.has(job.pdf.id) ? 'rendering' : 'opening'); this.errors.delete(job.key); }
    if (job.quality === 'full') this.changed();
    void this.pump(); return promise;
  }
  private scheduleWindow(pdf: Pdf, page: number, scale: number) {
    const order = [page + 1, page - 1];
    for (let distance = 2; distance <= FULL_RADIUS; distance++) order.push(page + distance, page - distance);
    for (const next of order) if (next > 0 && next <= pdf.pageCount && this.wanted.has(keyOf(pdf.id, next))) {
      if (Math.abs(next - page) <= 2) void this.loadPreview(pdf, next, this.revision);
      const offset = next - page, priority = offset === 1 ? 1 : offset === -1 ? 2 : 10 + Math.abs(offset) * 2 + (offset < 0 ? 1 : 0);
      void this.request(pdf, next, scale, priority);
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
  private persistPreview(job: Job, bitmap: ImageBitmap) {
    // Only lazily persist preview for the active page after idle so prefetch never saturates the UI thread.
    if (this.view?.pdf.id !== job.pdf.id || this.view.page !== job.page) return;
    const scanKey = `${job.pdf.id}:${job.pdf.contentHash || job.pdf.id}`;
    if (bitmap.width <= 0 || bitmap.height <= 0 || this.previewWrites.has(job.key) || this.previewFailed.has(job.key) || this.previewPages.get(scanKey)?.has(job.page)) return;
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
    }, LAZY_PREVIEW_IDLE_MS);
  }
  private async pump() {
    if (this.running || this.paused || this.disposed) return;
    this.queue.sort((a, b) => a.priority - b.priority);
    const job = this.queue.shift(); if (!job) return;
    if (job.cancelled) { this.finish(job, null); void this.pump(); return; }
    if (job.priority > 0 && (document.visibilityState === 'hidden' || this.isBusyInteracting())) {
      this.queue.unshift(job); if (!this.idleTimer) this.idleTimer = setTimeout(() => { this.idleTimer = null; void this.pump(); }, INTERACTION_COOLDOWN_MS); return;
    }
    this.running = job; this.diagnostics.maxConcurrentRenders = Math.max(1, this.diagnostics.maxConcurrentRenders);
    try {
      const client = await this.getClient(job.pdf);
      if (job.cancelled || this.disposed) return;
      if (!client) { if (job.quality === 'full') this.states.set(job.key, 'missing'); return; }
      job.client = client; job.requestId = client.nextRequestId(job.page);
      if (job.quality === 'full') { this.states.set(job.key, 'rendering'); this.changed(); this.diagnostics.renderStarts++; }
      else this.diagnostics.previewStarts++;
      const bitmap = await client.render(job.page, job.quality === 'preview' ? PREVIEW_SCALE : job.scale, job.requestId, job.priority > 0);
      if (bitmap.width <= 0 || bitmap.height <= 0 || job.cancelled || this.disposed || (job.quality === 'preview' && this.wanted.has(job.key))) { bitmap.close(); return; }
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
        this.persistPreview(job, bitmap);
        this.bitmaps.get(job.key)?.close(); this.bitmaps.delete(job.key); this.bitmaps.set(job.key, bitmap); this.scales.set(job.key, job.scale);
        this.previews.get(job.key)?.close(); this.previews.delete(job.key);
        this.states.set(job.key, 'ready'); this.evict();
        this.finish(job, bitmap);
      }
    } catch (error) {
      if (!job.cancelled && !isAbort(error) && job.quality === 'preview') this.previewPages.get(`${job.pdf.id}:${job.pdf.contentHash || job.pdf.id}`)?.add(job.page);
      if (!job.cancelled && !this.disposed && !isAbort(error) && job.quality === 'full') { this.states.set(job.key, 'error'); this.errors.set(job.key, error instanceof Error ? error.message : 'PDF sayfasÄ± Ã§izilemedi.'); }
    } finally {
      if (job.cancelled && this.jobs.get(job.id) === job) this.states.delete(job.key);
      if (job.quality === 'preview') this.finish(job, null);
      else this.finish(job, null);
      this.running = null;
      if (job.quality === 'full') {
        this.changed();
        const nextPriority = this.queue.length ? Math.min(...this.queue.map(item => item.priority)) : Infinity;
        if (nextPriority === 0) {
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
    if (job !== this.running) { this.queue = this.queue.filter(item => item !== job); this.finish(job, null); if (job.quality === 'full') this.states.delete(job.key); }
  }
  private evict() {
    while (this.bitmaps.size > FULL_CACHE_PAGES || this.cacheBytes > FULL_CACHE_BYTES) {
      const current = this.view ? keyOf(this.view.pdf.id, this.view.page) : null;
      const spreadRight = this.view?.spread && this.view.page < this.view.pdf.pageCount
        ? keyOf(this.view.pdf.id, this.view.page + 1)
        : null;
      const isProtected = (key: string) => key === current || key === spreadRight;
      const outside = [...this.bitmaps.keys()].find(key => !isProtected(key) && !this.wanted.has(key));
      const key = outside || [...this.bitmaps.keys()].find(item => !isProtected(item));
      if (!key) break;
      this.bitmaps.get(key)?.close(); this.bitmaps.delete(key); this.scales.delete(key); this.states.delete(key);
    }
  }
  private startScan(pdf: Pdf) {
    if (pdf.pageDimensions?.length === pdf.pageCount || this.scanning.has(pdf.id)) return;
    const client = this.clients.get(pdf.id); if (!client) return;
    this.scanning.add(pdf.id);
    void client.scanDimensions(() => !!this.running || this.queue.some(job => job.quality === 'full') || this.isBusyInteracting(), done => { this.diagnostics.dimensionsRead = done; }).then(sizes => {
      if (!this.disposed && this.clients.get(pdf.id) === client) this.dimensionsReady(pdf.id, sizes);
    }).catch(() => { this.scanning.delete(pdf.id); });
  }
  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      if (this.idleTimer) clearTimeout(this.idleTimer);
      this.idleTimer = null;
      for (const job of this.jobs.values()) this.cancelJob(job);
    } else if (this.view) this.setView(this.view.pdf, this.view.page, this.view.scale, this.view.spread);
  }
  remove(id: string) {
    this.openingClients.get(id)?.close();
    for (const job of this.jobs.values()) if (job.pdf.id === id) this.cancelJob(job);
    this.clients.get(id)?.close(); this.clients.delete(id); this.scanning.delete(id);
    for (const map of [this.bitmaps, this.previews]) for (const [key, bitmap] of map) if (key.startsWith(`pdf:${id}:`)) { bitmap.close(); map.delete(key); this.states.delete(key); this.scales.delete(key); }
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
    this.openingClients.forEach(client => client.close()); this.openingClients.clear();
    this.states.clear(); this.scales.clear(); this.errors.clear(); this.opening.clear(); this.scanning.clear(); this.previewPages.clear(); this.previewFailed.clear();
  }
}
