import { PAGE_HEIGHT, PAGE_WIDTH } from './notebookModel';

export const PAGE_TURN_DURATION = 620;
export const VERTICAL_PAGE_TURN_DURATION = 860;
export const PAGE_TURN_MAX_WIDTH = 1280;
export const PAGE_TURN_MAX_TEXTURES = 3;

export interface PageTurnTexture {
  /** Direct GPU-uploadable canvas snapshot (zero PNG encode/decode overhead). */
  source: HTMLCanvasElement;
  /** Backwards-compatible image reference (same canvas source). */
  image: CanvasImageSource;
  /** Backwards-compatible empty URL; WebGL2 uploads directly from `source`. */
  url: string;
  width: number;
  height: number;
  dispose: () => void;
}

/** Animation resolution follows its on-screen size, never the document or zoom limit. */
export function pageTurnSize(displayWidth: number, dpr = 1, vertical = false) {
  // Thin paper rules need slight oversampling before WebGL2 projects the curved 3D mesh.
  const density = vertical ? Math.min(2.25, Math.max(1.75, dpr)) : Math.min(1.75, Math.max(1.25, dpr));
  const width = Math.min(vertical ? PAGE_TURN_MAX_WIDTH : 960, Math.max(298, Math.ceil(displayWidth * density)));
  return { width, height: Math.round(width * PAGE_HEIGHT / PAGE_WIDTH) };
}

/**
 * Wraps a rendered canvas snapshot for immediate WebGL2 `texImage2D` upload.
 * Zero PNG encoding, zero object URLs, zero async image decode latency.
 */
export async function pageTurnTexture(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<PageTurnTexture> {
  if (signal.aborted) {
    canvas.width = canvas.height = 0;
    signal.throwIfAborted();
  }
  const { width, height } = canvas;
  let disposed = false;
  return {
    source: canvas,
    image: canvas,
    url: '',
    width,
    height,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
