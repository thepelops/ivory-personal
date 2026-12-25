import { getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist/build/pdf.mjs';

GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url).toString();
export type PdfDimensions = { width: number; height: number };
export type OpenedPdf = { pageCount: number; dimensions: PdfDimensions[] };
const aborted = () => new DOMException('PDF işlemi iptal edildi.', 'AbortError');
const yieldToBrowser = (ms = 16) => new Promise<void>(resolve => setTimeout(resolve, ms));

export class PdfRenderClient {
  private task: PDFDocumentLoadingTask | null = null;
  private document: PDFDocumentProxy | null = null;
  private ready: Promise<OpenedPdf> | null = null;
  private closed = false;
  private dimensions = new Map<number, PdfDimensions>();
  private activeRenders = new Map<string, { task?: RenderTask; cancelled: boolean; page: number }>();
  private sequence = 0;
  constructor(readonly id: string) {}
  nextRequestId(page: number) { return 'page-' + page + '-' + (++this.sequence); }

  open(source: Blob | ArrayBuffer): Promise<OpenedPdf> {
    if (this.ready) return this.ready;
    this.ready = this.load(source);
    return this.ready;
  }
  private async load(source: Blob | ArrayBuffer): Promise<OpenedPdf> {
    const bytes = source instanceof Blob ? await source.arrayBuffer() : source;
    if (this.closed) throw aborted();
    const assetBase = new URL('/pdfjs/', location.origin).href;
    this.task = getDocument({ data: new Uint8Array(bytes), cMapUrl: `${assetBase}cmaps/`, cMapPacked: true,
      standardFontDataUrl: `${assetBase}standard_fonts/`, wasmUrl: `${assetBase}wasm/`, isOffscreenCanvasSupported: true });
    this.document = await this.task.promise;
    if (this.closed) throw aborted();
    return { pageCount: this.document.numPages, dimensions: [await this.getPageDimensions(1)] };
  }
  async getPageDimensions(pageNumber: number): Promise<PdfDimensions> {
    const cached = this.dimensions.get(pageNumber); if (cached) return cached;
    const pdf = this.document; if (!pdf || this.closed) throw aborted();
    const page = await pdf.getPage(pageNumber);
    if (this.closed) throw aborted();
    const viewport = page.getViewport({ scale: 1 }), size = { width: viewport.width, height: viewport.height };
    this.dimensions.set(pageNumber, size);
    if (![...this.activeRenders.values()].some(render => render.page === pageNumber)) page.cleanup();
    return size;
  }
  async scanDimensions(shouldPause: () => boolean, progress: (done: number, total: number) => void): Promise<PdfDimensions[]> {
    const opened = await this.ready; if (!opened || this.closed) throw aborted();
    const sizes = [opened.dimensions[0]];
    for (let start = 2; start <= opened.pageCount; start += 4) {
      await yieldToBrowser(32);
      while (!this.closed && (document.visibilityState === 'hidden' || shouldPause())) await yieldToBrowser(64);
      if (this.closed) throw aborted();
      for (let page = start; page < Math.min(start + 4, opened.pageCount + 1); page++) sizes.push(await this.getPageDimensions(page));
      progress(sizes.length, opened.pageCount);
    }
    return sizes;
  }
  async render(pageNumber: number, scale: number, requestId = this.nextRequestId(pageNumber), isBackground = false): Promise<ImageBitmap> {
    // Register cancellation before getPage: navigation can cancel while it is awaiting parsing.
    const render = { cancelled: false, page: pageNumber, task: undefined as RenderTask | undefined };
    this.activeRenders.set(requestId, render);
    let canvas: HTMLCanvasElement | undefined;
    let page: Awaited<ReturnType<PDFDocumentProxy['getPage']>> | undefined;
    try {
      await this.ready;
      const pdf = this.document; if (!pdf || this.closed || render.cancelled) throw aborted();
      page = await pdf.getPage(pageNumber);
      if (this.closed || render.cancelled) throw aborted();
      const base = page.getViewport({ scale: 1 });
      // Render at native/high quality capped only by safe GPU/canvas backing store limits.
      const isCompact = typeof navigator !== 'undefined' && /Mobi|Android|iPad/i.test(navigator.userAgent);
      const maxSide = isCompact ? 4096 : 8192;
      const maxPixels = isCompact ? 10_000_000 : 24_000_000;
      const targetScale = Math.max(0.25, scale || 1);
      const desired = Math.min(
        targetScale,
        maxSide / Math.max(1, base.width),
        maxSide / Math.max(1, base.height),
        Math.sqrt(maxPixels / Math.max(1, base.width * base.height)),
      );
      const viewport = page.getViewport({ scale: desired });
      canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.ceil(viewport.width)); canvas.height = Math.max(1, Math.ceil(viewport.height));
      const context = canvas.getContext('2d', { alpha: false }); if (!context) throw new Error('PDF sayfa çizimi başlatılamadı.');
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      render.task = page.render({ canvas, canvasContext: context, viewport, background: '#ffffff', intent: 'display' });
      const sliceYieldMs = isBackground ? 16 : 4;
      render.task.onContinue = (continueRender: () => void) => {
        setTimeout(() => {
          if (this.closed || render.cancelled) render.task?.cancel();
          else continueRender();
        }, sliceYieldMs);
      };
      await render.task.promise;
      if (this.closed || render.cancelled) throw aborted();
      const bitmap = await createImageBitmap(canvas);
      if (this.closed || render.cancelled) { bitmap.close(); throw aborted(); }
      return bitmap;
    } catch (error) {
      if (this.closed || render.cancelled || (error instanceof Error && error.name === 'RenderingCancelledException')) throw aborted();
      throw error;
    } finally { this.activeRenders.delete(requestId); page?.cleanup(); if (canvas) { canvas.width = 0; canvas.height = 0; } }
  }
  cancel(requestId: string) { const render = this.activeRenders.get(requestId); if (render) { render.cancelled = true; render.task?.cancel(); } }
  close() {
    this.closed = true; this.activeRenders.forEach(render => { render.cancelled = true; render.task?.cancel(); });
    this.dimensions.clear(); const task = this.task; this.task = null; this.document = null;
    void task?.destroy().catch(() => undefined);
  }
}
