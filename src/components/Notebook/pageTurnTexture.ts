import { PAGE_HEIGHT, PAGE_WIDTH } from './notebookModel';

export const PAGE_TURN_DURATION = 780;
export const VERTICAL_PAGE_TURN_DURATION = 860;
export const PAGE_TURN_MAX_WIDTH = 1280;
export const PAGE_TURN_MAX_TEXTURES = 3;

export interface PageTurnTexture {
  url: string;
  image: HTMLImageElement;
  width: number;
  height: number;
  dispose: () => void;
}

/** Animation resolution follows its on-screen size, never the document or zoom limit. */
export function pageTurnSize(displayWidth: number, dpr = 1, vertical = false) {
  // Thin paper rules need oversampling before the browser projects the sliced mesh.
  const density = vertical ? Math.min(2.5, Math.max(2, dpr)) : Math.min(1.5, dpr);
  const width = Math.min(vertical ? PAGE_TURN_MAX_WIDTH : 640, Math.max(298, Math.ceil(displayWidth * density)));
  return { width, height: Math.round(width * PAGE_HEIGHT / PAGE_WIDTH) };
}

/** One decoded snapshot per face. The caller owns its image and URL together. */
export async function pageTurnTexture(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<PageTurnTexture> {
  const { width, height } = canvas;
  let url = '';
  try {
    signal.throwIfAborted();
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('Page snapshot unavailable')), 'image/png'));
    signal.throwIfAborted();
    url = URL.createObjectURL(blob);
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      const abort = () => { image.src = ''; reject(signal.reason); };
      signal.addEventListener('abort', abort, { once: true });
      image.src = url;
      image.decode().then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
    signal.throwIfAborted();
    const ownedUrl = url;
    let disposed = false;
    return { url, image, width, height, dispose: () => { if (!disposed) { disposed = true; image.src = ''; URL.revokeObjectURL(ownedUrl); } } };
  } catch (error) {
    if (url) URL.revokeObjectURL(url);
    throw error;
  } finally {
    // Release the temporary RGBA backing store as soon as encoding is complete.
    canvas.width = canvas.height = 0;
  }
}
